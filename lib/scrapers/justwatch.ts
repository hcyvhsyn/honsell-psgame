import { SCRAPER_CONFIG, type Platform } from "@/lib/scrapers/config";
import { fetchWithRetry } from "@/lib/scrapers/fetchWithRetry";
import { normalizeLanguageList } from "@/lib/scrapers/languageNormalize";
import type { ScrapedTitle, ScraperResult } from "@/lib/scrapers/types";

/**
 * JustWatch gizli GraphQL API — `apis.justwatch.com/graphql`.
 *
 * Auth/key tələb etmir, lakin rate-limit-i aqressivdir; 200ms pacing kifayət edir.
 * Sorğu strukturu son public reverse-engineering-ə əsaslanır — JustWatch təxminən
 * ildə bir field rename edir, ona görə cavab parse-ı defensiv yazılıb (?.). Əgər
 * cavab forması dəyişərsə `mapNode` funksiyasını yenilə.
 *
 * Provider shortNames (AZ kataloqunda olan):
 *   - HBO Max:           "max"  (köhnə adı "hbm")
 *   - Amazon Prime Video: "amp"
 *
 * Bir başlıqdakı dil informasiyası `offers` siyahısında gəlir — hər offer
 * (subscription/rent/buy) öz `audioLanguages` və `subtitleLanguages` siyahısını
 * verir. Bizə yalnız `MONETIZATION_TYPE: FLATRATE` (abunəlik) maraqlıdır.
 */

const JW_ENDPOINT = "https://apis.justwatch.com/graphql";

const POPULAR_TITLES_QUERY = `
query GetPopularTitles(
  $country: Country!
  $packages: [String!]!
  $objectTypes: [ObjectType!]!
  $releaseYear: IntFilter
  $first: Int!
  $after: String
) {
  popularTitles(
    country: $country
    first: $first
    after: $after
    filter: { packages: $packages, objectTypes: $objectTypes, releaseYear: $releaseYear }
  ) {
    totalCount
    pageInfo { hasNextPage endCursor }
    edges {
      cursor
      node {
        id
        objectType
        objectId
        content(country: $country, language: "en") {
          title
          originalReleaseYear
          shortDescription
          fullPath
          genres { translation(language: "en") }
          externalIds { imdbId }
          posterUrl
        }
        offers(country: $country, platform: WEB) {
          monetizationType
          package { shortName clearName }
          audioLanguages
          subtitleLanguages
          standardWebURL
          deeplinkURL: standardWebURL
        }
      }
    }
  }
}`;

interface JwOffer {
  monetizationType?: string;
  package?: { shortName?: string; clearName?: string };
  audioLanguages?: string[];
  subtitleLanguages?: string[];
  standardWebURL?: string;
}

export interface JwNode {
  id?: string;
  objectType?: string;
  objectId?: number | string;
  content?: {
    title?: string;
    originalReleaseYear?: number;
    shortDescription?: string;
    fullPath?: string;
    genres?: Array<{ translation?: string }>;
    externalIds?: { imdbId?: string };
    posterUrl?: string;
  };
  offers?: JwOffer[];
}

interface JwResponse {
  data?: {
    popularTitles?: {
      totalCount?: number;
      pageInfo?: { hasNextPage?: boolean; endCursor?: string };
      edges?: Array<{ cursor: string; node: JwNode }>;
    };
  };
  errors?: Array<{ message: string }>;
}

function mapNode(node: JwNode, providerShortName: string): ScrapedTitle | null {
  if (!node.id || !node.content?.title) return null;
  const flatrateOffers = (node.offers ?? []).filter(
    (o) =>
      (o.monetizationType ?? "").toUpperCase() === "FLATRATE" &&
      o.package?.shortName === providerShortName
  );
  if (flatrateOffers.length === 0) return null;

  const audio = normalizeLanguageList(flatrateOffers.flatMap((o) => o.audioLanguages ?? []));
  const subtitle = normalizeLanguageList(
    flatrateOffers.flatMap((o) => o.subtitleLanguages ?? [])
  );
  const deepLink = flatrateOffers[0]?.standardWebURL;
  const kind: "MOVIE" | "SERIES" =
    (node.objectType ?? "").toUpperCase() === "SHOW" ? "SERIES" : "MOVIE";

  return {
    platformExternalId: node.id,
    deepLinkUrl: deepLink ?? undefined,
    title: node.content.title,
    kind,
    year: node.content.originalReleaseYear,
    genres: (node.content.genres ?? [])
      .map((g) => g.translation)
      .filter((g): g is string => !!g),
    imdbId: node.content.externalIds?.imdbId,
    posterUrl: node.content.posterUrl
      ? // `{format}` doldurulmasa JustWatch JPEG verir (~170 KB); webp ~2× yüngüldür.
        `https://images.justwatch.com${node.content.posterUrl.replace("{profile}", "s592").replace("{format}", "webp")}`
      : undefined,
    description: node.content.shortDescription,
    audioLanguages: audio,
    subtitleLanguages: subtitle,
  };
}

const PACKAGES_QUERY = `
query GetPackages($country: Country!) {
  packages(country: $country, platform: WEB) {
    clearName
    shortName
  }
}`;

interface JwPackagesResponse {
  data?: { packages?: Array<{ clearName?: string; shortName?: string }> };
  errors?: Array<{ message: string }>;
}

/**
 * Verilmiş ölkədə bir provider-in (clearName üzrə, məs. "Amazon Prime Video")
 * JustWatch package shortName-ini tapır. ShortName-lər region-spesifikdir:
 * DE/GB-də Prime "amp", FR-də "prv". Tapılmazsa `fallback` qaytarılır.
 */
export async function resolvePackageShortName(
  country: string,
  clearName: string,
  fallback: string
): Promise<string> {
  try {
    const res = await fetchWithRetry(JW_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": "Mozilla/5.0 (compatible; honsell-streaming-sync/1.0; +https://honsell.site)",
      },
      body: JSON.stringify({ query: PACKAGES_QUERY, variables: { country } }),
      pacingMs: SCRAPER_CONFIG.rateLimitMs.PRIME,
    });
    const data = (await res.json()) as JwPackagesResponse;
    const target = clearName.trim().toLowerCase();
    const match = (data.data?.packages ?? []).find(
      (p) => (p.clearName ?? "").trim().toLowerCase() === target
    );
    return match?.shortName ?? fallback;
  } catch {
    return fallback;
  }
}

// ─── Kataloq yığımı: kova (bucket) + il bölgüsü ─────────────────────────────
//
// ⚠️ JustWatch `popularTitles` səhifələməsi ~2000 nəticədə KƏSİLİR: `totalCount`
// düzgün rəqəmi deyir, amma `hasNextPage` 2000-dən sonra `false` qaytarır. AZ Prime
// kataloqunda (2026-12) bu, 2175 başlığın ən az populyar 215-ni sakitcə itirirdi.
// Həll: film və serial ayrı kovalarda çəkilir; kova yenə kəsilirsə (alınan <
// `totalCount`) il aralığı ikiyə bölünür və hər yarı ayrıca çəkilir. Bölünməmiş
// sorğunun nəticəsi də saxlanılır — ili olmayan başlıqlar yalnız orada görünür.

export type JwObjectType = "MOVIE" | "SHOW";

export interface JwYearRange {
  min: number;
  max: number;
}

export interface JwBucket {
  objectType: JwObjectType;
  years?: JwYearRange;
}

export interface JwPage {
  nodes: JwNode[];
  totalCount: number | null;
  hasNextPage: boolean;
  endCursor?: string;
  errors?: string[];
}

export type JwPageFetcher = (
  bucket: JwBucket,
  after: string | undefined,
  first: number
) => Promise<JwPage>;

export interface CollectOptions {
  pageSize: number;
  /** Hər kova üçün səhifə tavanı (təhlükəsizlik). */
  maxPagesPerBucket: number;
  /** İl bölgüsünün başlanğıc aralığı. */
  minYear: number;
  maxYear: number;
}

export interface CollectResult {
  nodes: JwNode[];
  /** Hər hansı səhifə xəta ilə yarımçıq qaldısa `false` — persist bu halda
   *  "yoxa çıxan" başlıqları silməməlidir (çatışmayan səhifə ≠ kataloqdan çıxıb). */
  complete: boolean;
  warnings: string[];
  requestCount: number;
  /** Növ üzrə JustWatch-ın dediyi ümumi say (bölünməmiş sorğudan). */
  totals: Partial<Record<JwObjectType, number>>;
}

function bucketLabel(b: JwBucket): string {
  return b.years ? `${b.objectType} ${b.years.min}–${b.years.max}` : b.objectType;
}

/**
 * Bütün kovaları çəkib unikal node-ları (JustWatch `id` üzrə) qaytarır. Şəbəkə
 * işi `fetchPage`-dədir — bu funksiya saf məntiqdir, test edilə bilir.
 */
export async function collectJustWatchCatalog(
  fetchPage: JwPageFetcher,
  opts: CollectOptions,
  objectTypes: readonly JwObjectType[] = ["MOVIE", "SHOW"]
): Promise<CollectResult> {
  const byId = new Map<string, JwNode>();
  const warnings: string[] = [];
  const totals: CollectResult["totals"] = {};
  let complete = true;
  let requestCount = 0;

  /** Tavandan (~1900–2000) bir az aşağı: il aralığı kovası ilk səhifədə bundan böyük görünsə
   *  səhifələnmədən dərhal bölünür — yoxsa hər səviyyədə 19 səhifə boşuna çəkilir (Netflix AZ:
   *  287 → ~170 sorğu). Bölünməmiş (ilsiz) kova isə həmişə tam çəkilir: ili olmayan başlıqlar yalnız orada var. */
  const SPLIT_EARLY_ABOVE = 1800;

  async function fetchBucket(
    bucket: JwBucket
  ): Promise<{ fetched: number; totalCount: number | null; failed: boolean; splitEarly?: boolean }> {
    let after: string | undefined;
    let fetched = 0;
    let totalCount: number | null = null;
    for (let page = 1; page <= opts.maxPagesPerBucket; page++) {
      let res: JwPage;
      try {
        res = await fetchPage(bucket, after, opts.pageSize);
        requestCount++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`JustWatch ${bucketLabel(bucket)} səhifə ${page} uğursuz: ${msg}`);
        return { fetched, totalCount, failed: true };
      }
      if (res.errors?.length) {
        warnings.push(`JustWatch ${bucketLabel(bucket)} səhifə ${page}: ${res.errors.join("; ")}`);
      }
      // ⚠️ Tavana çatanda JustWatch son səhifədə `totalCount: 0` qaytarır (Netflix AZ, 2026-12) —
      // ən böyük dəyəri saxla, yoxsa kəsilmiş kova "tam" sayılır və il bölgüsü işə düşmür
      // (Netflix 7916 başlığın 3800-ü gəlirdi).
      if (res.totalCount != null && (totalCount == null || res.totalCount > totalCount)) totalCount = res.totalCount;
      if (
        page === 1 &&
        bucket.years &&
        bucket.years.min < bucket.years.max &&
        totalCount != null &&
        totalCount > SPLIT_EARLY_ABOVE
      ) {
        // Bu səhifənin node-ları da saxlanılır (aşağıda), qalanı alt kovalardan gələcək.
        for (const node of res.nodes) if (node.id && !byId.has(node.id)) byId.set(node.id, node);
        return { fetched: res.nodes.length, totalCount, failed: false, splitEarly: true };
      }
      for (const node of res.nodes) {
        fetched++;
        if (node.id && !byId.has(node.id)) byId.set(node.id, node);
      }
      if (!res.hasNextPage || !res.endCursor) return { fetched, totalCount, failed: false };
      after = res.endCursor;
    }
    warnings.push(`JustWatch ${bucketLabel(bucket)}: ${opts.maxPagesPerBucket} səhifə tavanına çatdı`);
    return { fetched, totalCount, failed: false };
  }

  async function collect(bucket: JwBucket): Promise<void> {
    const r = await fetchBucket(bucket);
    if (!bucket.years && r.totalCount != null) totals[bucket.objectType] = r.totalCount;
    if (r.failed) {
      complete = false;
      return;
    }
    if (r.totalCount == null || r.fetched >= r.totalCount) return;

    // Kova kəsilib — il aralığını ikiyə böl.
    const years = bucket.years ?? { min: opts.minYear, max: opts.maxYear };
    if (years.min >= years.max) {
      warnings.push(
        `JustWatch ${bucketLabel(bucket)}: ${r.totalCount} başlığın yalnız ${r.fetched}-i alındı (daha bölmək olmur)`
      );
      return;
    }
    const mid = Math.floor((years.min + years.max) / 2);
    await collect({ objectType: bucket.objectType, years: { min: years.min, max: mid } });
    await collect({ objectType: bucket.objectType, years: { min: mid + 1, max: years.max } });
  }

  for (const objectType of objectTypes) await collect({ objectType });

  return { nodes: [...byId.values()], complete, warnings, requestCount, totals };
}

/**
 * Bir JustWatch provider üçün verilmiş ölkənin TAM kataloqunu çəkir (bax
 * `collectJustWatchCatalog` — 2000 tavanı film/serial kovaları və il bölgüsü
 * ilə keçilir). Yalnız bu provider-in FLATRATE (abunəlik) təklifi olan
 * başlıqlar qaytarılır.
 *
 * @param country  ISO 3166-1 alpha-2 ölkə kodu. Default `SCRAPER_CONFIG.country`
 *                 (AZ) — HBO Max kimi tək-region platformalar üçün.
 * @param maxPages Hər kova üçün səhifə tavanı (təhlükəsizlik). Default
 *                 `SCRAPER_CONFIG.maxPagesPerPlatform`; Prime `primeMaxPages` ötürür.
 */
export async function scrapeJustWatchProvider(
  platform: Platform,
  providerShortName: string,
  country: string = SCRAPER_CONFIG.country,
  maxPages: number = SCRAPER_CONFIG.maxPagesPerPlatform
): Promise<ScraperResult> {
  const startedAt = Date.now();

  const fetchPage: JwPageFetcher = async (bucket, after, first) => {
    const res = await fetchWithRetry(JW_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": "Mozilla/5.0 (compatible; honsell-streaming-sync/1.0; +https://honsell.site)",
      },
      body: JSON.stringify({
        query: POPULAR_TITLES_QUERY,
        variables: {
          country,
          packages: [providerShortName],
          objectTypes: [bucket.objectType],
          releaseYear: bucket.years ?? null,
          first,
          after: after ?? null,
        },
      }),
      pacingMs: SCRAPER_CONFIG.rateLimitMs[platform],
    });
    const data = (await res.json()) as JwResponse;
    const pt = data.data?.popularTitles;
    // `data` tamamilə boşdursa (sxem dəyişib) — bunu xəta say ki, run "tam" sayılıb
    // bütün kataloqu silməsin.
    if (!pt) {
      throw new Error(
        data.errors?.map((e) => e.message).join("; ") || "cavabda popularTitles yoxdur"
      );
    }
    return {
      nodes: (pt.edges ?? []).map((e) => e.node),
      totalCount: typeof pt.totalCount === "number" ? pt.totalCount : null,
      hasNextPage: !!pt.pageInfo?.hasNextPage,
      endCursor: pt.pageInfo?.endCursor ?? undefined,
      errors: data.errors?.map((e) => e.message),
    };
  };

  const collected = await collectJustWatchCatalog(fetchPage, {
    pageSize: SCRAPER_CONFIG.justWatchPageSize,
    maxPagesPerBucket: maxPages,
    minYear: 1900,
    maxYear: new Date().getUTCFullYear() + 2,
  });

  const titles: ScrapedTitle[] = [];
  for (const node of collected.nodes) {
    const mapped = mapNode(node, providerShortName);
    if (mapped) titles.push(mapped);
  }

  const stats = { requestCount: collected.requestCount, durationMs: Date.now() - startedAt };
  if (titles.length === 0 && !collected.complete) {
    return {
      platform,
      country,
      titles: [],
      warnings: collected.warnings,
      fatalError: `JustWatch (${providerShortName}, ${country}) əlçatan deyil: ${collected.warnings.at(-1) ?? "naməlum xəta"}`,
      stats,
    };
  }

  return {
    platform,
    country,
    titles,
    warnings: collected.warnings,
    incomplete: !collected.complete,
    stats,
  };
}
