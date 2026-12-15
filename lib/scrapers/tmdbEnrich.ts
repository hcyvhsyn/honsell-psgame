import { SCRAPER_CONFIG } from "@/lib/scrapers/config";
import { fetchWithRetry } from "@/lib/scrapers/fetchWithRetry";
import type { ScrapedTitle } from "@/lib/scrapers/types";

/**
 * TMDB enrichment — scrape edilmiş başlıqların poster/backdrop/təsvirini
 * TMDB-dən doldurur.
 *
 * Niyə TMDB? — JustWatch poster URL-ləri `images.justwatch.com`-dadır
 * (next.config remotePatterns-də yoxdur + aşağı keyfiyyət). TMDB şəkilləri
 * artıq allowlist-dədir (`image.tmdb.org`) və yüksək keyfiyyətlidir.
 *
 * Match strategiyası: IMDb ID üzərindən `/find/{imdbId}?external_source=imdb_id`
 * — bu, ad+il axtarışından qat-qat dəqiqdir (yanlış film riski yoxdur). IMDb ID
 * olmayan başlıqlar enrichment-siz keçir (JustWatch posteri saxlanılır).
 *
 * Fallback siyasəti: TMDB-də poster tapılsa onu işlət; tapılmasa mövcud
 * (JustWatch) posteri saxla. Yəni "həmişə TMDB, fallback JustWatch".
 *
 * Cache: eyni IMDb ID bir neçə ölkədə (DE+GB+FR) görünə bilər — `TmdbCache`
 * istəyi ölkələr arası paylaşır ki, eyni film üçün təkrar sorğu atılmasın.
 */

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_POSTER = "https://image.tmdb.org/t/p/w500";
const TMDB_BACKDROP = "https://image.tmdb.org/t/p/w1280";

interface TmdbHit {
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string | null;
  vote_average?: number | null;
  vote_count?: number | null;
  popularity?: number | null;
  original_language?: string | null;
}

interface TmdbFindResponse {
  movie_results?: TmdbHit[];
  tv_results?: TmdbHit[];
}

/** Bir IMDb ID üçün TMDB-dən çıxarılan zənginləşdirmə sahələri. */
interface TmdbEnrichment {
  posterUrl?: string;
  backdropUrl?: string;
  description?: string;
  rating?: number;
  voteCount?: number;
  popularity?: number;
  /** ISO 639-1 orijinal dil kodu. IMDb ad idxalı (`importImdbData`) orijinal
   *  adı məhz bu kodla etiketləyir — bu sahə boş qalsa ad DB-yə "und"
   *  (undetermined) kimi düşür, çünki IMDb datasetlərində dil kodu yoxdur. */
  originalLanguage?: string;
}

/** IMDb ID → enrichment nəticəsi (null = TMDB-də tapılmadı). Ölkələr arası
 *  paylaşıla bilən cache; eyni run-da bir IMDb ID yalnız bir dəfə sorğulanır. */
export type TmdbCache = Map<string, TmdbEnrichment | null>;

export function createTmdbCache(): TmdbCache {
  return new Map();
}

function token(): string | null {
  return process.env.TMDB_ACCESS_TOKEN ?? null;
}

async function lookupByImdb(
  imdbId: string,
  kind: "MOVIE" | "SERIES",
  bearer: string
): Promise<TmdbEnrichment | null> {
  const params = new URLSearchParams({ external_source: "imdb_id" });
  const res = await fetchWithRetry(`${TMDB_BASE}/find/${imdbId}?${params}`, {
    headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json" },
    pacingMs: SCRAPER_CONFIG.tmdbPacingMs,
    // 404 = tapılmadı; retry mənasızdır, FetchError atılacaq və caller null edir.
    retryStatuses: [408, 425, 429, 500, 502, 503, 504],
  });
  const data = (await res.json()) as TmdbFindResponse;

  // Əvvəlcə başlığın növünə uyğun nəticəni seç, yoxdursa digərinə bax.
  const primary = kind === "SERIES" ? data.tv_results : data.movie_results;
  const secondary = kind === "SERIES" ? data.movie_results : data.tv_results;
  const hit = primary?.[0] ?? secondary?.[0];
  if (!hit) return null;

  const enrichment: TmdbEnrichment = {};
  if (hit.poster_path) enrichment.posterUrl = `${TMDB_POSTER}${hit.poster_path}`;
  if (hit.backdrop_path) enrichment.backdropUrl = `${TMDB_BACKDROP}${hit.backdrop_path}`;
  if (hit.overview && hit.overview.trim().length > 0) enrichment.description = hit.overview;
  if (typeof hit.vote_average === "number" && hit.vote_average > 0)
    enrichment.rating = hit.vote_average;
  if (typeof hit.vote_count === "number") enrichment.voteCount = hit.vote_count;
  if (typeof hit.popularity === "number") enrichment.popularity = hit.popularity;
  if (hit.original_language && hit.original_language.trim().length > 0)
    enrichment.originalLanguage = hit.original_language.toLowerCase();
  return enrichment;
}

/** `items` üzərində ən çox `limit` paralel işçi ilə `fn` icra edir. */
async function runPool<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}

export interface EnrichOptions {
  /** Bu IMDb ID-lər üçün TMDB sorğusu ATILMIR — DB-də artıq tam zənginləşdirilmiş
   *  başlıqlar (gündəlik sinxronda yalnız yeni başlıqlar sorğulanır). Atılan
   *  başlıqlar dəyişmədən keçir; persist mövcud title dəyərlərini saxlayır. */
  skipImdbIds?: ReadonlySet<string>;
  /** Paralel TMDB sorğu sayı. Default `SCRAPER_CONFIG.tmdbConcurrency`. */
  concurrency?: number;
}

/**
 * Başlıqları TMDB ilə zənginləşdirir (in-place yox — yeni massiv qaytarır).
 *
 * IMDb ID olmayan, `skipImdbIds`-də olan və ya TMDB-də tapılmayan başlıqlar
 * dəyişmədən keçir. Tapılanlarda poster/backdrop/təsvir TMDB-dən yenilənir
 * (poster üçün TMDB üstün, yoxsa mövcud JustWatch posteri qalır).
 *
 * Sorğular unikal IMDb ID üzrə və paralel atılır (`concurrency`); nəticə sırası
 * giriş sırası ilə eynidir.
 *
 * @returns `{ titles, matched, missed, skipped, reused }` — zənginləşmiş başlıqlar + telemetriya.
 */
export async function enrichTitlesWithTmdb(
  titles: ScrapedTitle[],
  cache: TmdbCache = createTmdbCache(),
  warnings: string[] = [],
  opts: EnrichOptions = {}
): Promise<{ titles: ScrapedTitle[]; matched: number; missed: number; skipped: number; reused: number }> {
  const bearer = token();
  if (!bearer) {
    warnings.push("TMDB_ACCESS_TOKEN yoxdur — enrichment atıldı, JustWatch posterləri saxlanıldı.");
    return { titles, matched: 0, missed: 0, skipped: titles.length, reused: 0 };
  }
  const skip = opts.skipImdbIds;

  // Sorğulanmalı unikal IMDb ID-lər (ilk rast gəlinən növ ilə).
  const pending = new Map<string, "MOVIE" | "SERIES">();
  for (const t of titles) {
    if (!t.imdbId || skip?.has(t.imdbId) || cache.has(t.imdbId) || pending.has(t.imdbId)) continue;
    pending.set(t.imdbId, t.kind);
  }

  await runPool([...pending], opts.concurrency ?? SCRAPER_CONFIG.tmdbConcurrency, async ([imdbId, kind]) => {
    let enrichment: TmdbEnrichment | null;
    try {
      enrichment = await lookupByImdb(imdbId, kind, bearer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`TMDB find ${imdbId} uğursuz: ${msg}`);
      enrichment = null;
    }
    cache.set(imdbId, enrichment);
  });

  let matched = 0;
  let missed = 0;
  let skipped = 0;
  let reused = 0;

  const out: ScrapedTitle[] = [];
  for (const t of titles) {
    if (!t.imdbId) {
      skipped++;
      out.push(t);
      continue;
    }
    if (skip?.has(t.imdbId)) {
      reused++;
      out.push(t);
      continue;
    }

    const enrichment = cache.get(t.imdbId);
    if (!enrichment) {
      missed++;
      out.push(t);
      continue;
    }

    matched++;
    out.push({
      ...t,
      // "Həmişə TMDB, fallback JustWatch": TMDB posteri varsa onu işlət.
      posterUrl: enrichment.posterUrl ?? t.posterUrl,
      backdropUrl: enrichment.backdropUrl ?? t.backdropUrl,
      description: t.description ?? enrichment.description,
      rating: enrichment.rating ?? t.rating,
      voteCount: enrichment.voteCount ?? t.voteCount,
      popularity: enrichment.popularity ?? t.popularity,
      originalLanguage: enrichment.originalLanguage ?? t.originalLanguage,
    });
  }

  return { titles: out, matched, missed, skipped, reused };
}
