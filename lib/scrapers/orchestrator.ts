import { prisma } from "@/lib/prisma";
import type { Platform } from "@/lib/scrapers/config";
import { netflixJustWatchScraper } from "@/lib/scrapers/netflixJustWatch";
import { primeScraper } from "@/lib/scrapers/prime";
import { gainScraper } from "@/lib/scrapers/gain";
import { persistPlatformScrape, type PersistDiff } from "@/lib/scrapers/persist";
import { enrichTitlesWithTmdb, createTmdbCache } from "@/lib/scrapers/tmdbEnrich";
import type { Scraper, ScraperResult } from "@/lib/scrapers/types";
import { invalidateStreamingCatalog } from "@/lib/streamingCatalogCache";

interface PlatformSummary {
  status: "SUCCESS" | "FAILED";
  added: number;
  removed: number;
  updated: number;
  unchanged: number;
  scrapedCount: number;
  durationMs?: number;
  requestCount?: number;
  /** TMDB: neçə başlıq sorğulandı (matched+missed) / DB-dən hazır götürüldü. */
  tmdb?: { queried: number; reused: number };
  warnings: string[];
  error?: string;
}

export interface OrchestratorResult {
  scrapeRunId: string;
  status: "SUCCESS" | "PARTIAL" | "FAILED";
  totals: { added: number; removed: number; updated: number };
  perPlatform: Record<Platform, PlatformSummary>;
}

/**
 * ⚠️ HBOMAX burada YOXDUR: HBO Max AZ kataloqunu artıq `lib/scrapers/hbomaxCollector`
 * (AZ sessiyası + player validasiyası) idarə edir və `npm run hbomax:project` ilə
 * ContentAvailability(platform=HBOMAX)-ə yazır. JustWatch HBO scraper-i işləsəydi,
 * persist.ts öz siyahısında olmayan bütün HBOMAX sətirlərini `isAvailable=false` edərdi.
 * `lib/scrapers/hbomax.ts` faylı saxlanılır (geri qaytarmaq import + bu siyahı), amma çağırılmır.
 */
// Netflix: JustWatch (uNoGS `netflixScraper` saxlanılıb, çağırılmır — bax netflixJustWatch.ts).
const ALL_SCRAPERS: Scraper[] = [netflixJustWatchScraper, primeScraper, gainScraper];

/**
 * Progress event — SSE route bunu UI-yə yayır. Tip-ə görə UI fərqli rəftar
 * göstərir (məs. `platformStart` zamanı spinner, `platformDone`-da yaşıl tik).
 */
export type ProgressEvent =
  | { type: "start"; platforms: Platform[]; scrapeRunId: string }
  | { type: "platformStart"; platform: Platform }
  | { type: "platformDone"; platform: Platform; summary: PlatformSummary }
  | { type: "done"; result: OrchestratorResult }
  | { type: "error"; error: string };

/**
 * Bütün streaming scraper-ləri sıra ilə işə salır. Hər platform digərindən
 * izolyasiya olunub — birinin throw etməsi qalanları dayandırmır.
 *
 *  - Hər platform üçün diff hesablanır və ScrapeChange-lərə yazılır.
 *  - ScrapeRun.summary-də platform breakdown saxlanır.
 *  - Yekun status: hamısı SUCCESS → SUCCESS, biri uğursuz → PARTIAL,
 *    hamısı uğursuz → FAILED.
 *  - `onEvent` verilibsə hər addımda progress yayır (SSE route üçün).
 */
/**
 * TMDB yeniləmə rejimi:
 *  - `missing` (default) — yalnız DB-də hələ tam zənginləşdirilməmiş (yeni və ya
 *    posteri/reytinqi/orijinal dili boş) başlıqlar sorğulanır. Gündəlik sinxron
 *    bununla ~2000 sorğu yerinə onlarla sorğu atır.
 *  - `all` — hamısı yenidən sorğulanır (TMDB reytinq/populyarlıq təzələnməsi;
 *    həftəlik cron `?full=1`).
 */
export type TmdbRefreshMode = "missing" | "all";

export async function runStreamingScrape(opts?: {
  platforms?: Platform[];
  onEvent?: (event: ProgressEvent) => void;
  tmdbRefresh?: TmdbRefreshMode;
}): Promise<OrchestratorResult> {
  const emit = opts?.onEvent ?? (() => {});
  const targets = opts?.platforms
    ? ALL_SCRAPERS.filter((s) => opts.platforms!.includes(s.platform))
    : ALL_SCRAPERS;

  const run = await prisma.scrapeRun.create({
    data: { kind: "STREAMING", status: "RUNNING" },
    select: { id: true },
  });

  emit({ type: "start", platforms: targets.map((t) => t.platform), scrapeRunId: run.id });

  const perPlatform: Partial<Record<Platform, PlatformSummary>> = {};
  let totalScraped = 0;
  let totalUpserted = 0;
  const totals = { added: 0, removed: 0, updated: 0 };

  for (const scraper of targets) {
    emit({ type: "platformStart", platform: scraper.platform });
    const summary = await runOne(scraper, run.id, opts?.tmdbRefresh ?? "missing");
    perPlatform[scraper.platform] = summary;
    totalScraped += summary.scrapedCount;
    totalUpserted += summary.added + summary.updated;
    totals.added += summary.added;
    totals.removed += summary.removed;
    totals.updated += summary.updated;
    emit({ type: "platformDone", platform: scraper.platform, summary });
  }

  const statuses = Object.values(perPlatform).map((s) => s!.status);
  const status: OrchestratorResult["status"] = statuses.every((s) => s === "SUCCESS")
    ? "SUCCESS"
    : statuses.every((s) => s === "FAILED")
      ? "FAILED"
      : "PARTIAL";

  await prisma.scrapeRun.update({
    where: { id: run.id },
    data: {
      status,
      finishedAt: new Date(),
      scrapedCount: totalScraped,
      upsertedCount: totalUpserted,
      summary: perPlatform as object,
    },
  });
  // Kataloq indeksi (proses yaddaşı) növbəti sorğuda təzədən yüklənsin — reytinq/populyarlıq da
  // dəyişmiş ola bilər (sıralama). Skript ayrı prosesdədirsə təsiri yoxdur — sayt 10 dəqiqəlik
  // TTL ilə özü yeniləyir.
  invalidateStreamingCatalog();

  const result: OrchestratorResult = {
    scrapeRunId: run.id,
    status,
    totals,
    perPlatform: perPlatform as Record<Platform, PlatformSummary>,
  };
  emit({ type: "done", result });
  return result;
}

/** DB-də artıq tam zənginləşdirilmiş başlıqların IMDb ID-ləri — TMDB-yə təkrar getmir. */
async function loadEnrichedImdbIds(imdbIds: string[]): Promise<Set<string>> {
  if (imdbIds.length === 0) return new Set();
  const rows = await prisma.streamingTitle.findMany({
    where: {
      externalId: { in: imdbIds },
      posterUrl: { not: null },
      tmdbRating: { not: null },
      originalLanguage: { not: null },
    },
    select: { externalId: true },
  });
  return new Set(rows.map((r) => r.externalId).filter((x): x is string => !!x));
}

async function runOne(
  scraper: Scraper,
  scrapeRunId: string,
  tmdbRefresh: TmdbRefreshMode
): Promise<PlatformSummary> {
  try {
    const raw = await scraper.run();
    // Multi-region scraper-lər (Prime) ölkə başına bir nəticə qaytarır;
    // tək-region olanlar tək nəticə. Hər ikisini massivə normalize edirik.
    const results: ScraperResult[] = Array.isArray(raw) ? raw : [raw];

    // Bütün ölkələr boyu IMDb lookup-larını paylaşan tək TMDB cache —
    // eyni film DE+GB+FR-də görünsə belə yalnız bir dəfə sorğulanır.
    const tmdbCache = createTmdbCache();

    const agg = {
      added: 0,
      removed: 0,
      updated: 0,
      unchanged: 0,
      scrapedCount: 0,
      requestCount: 0,
      durationMs: 0,
      tmdbQueried: 0,
      tmdbReused: 0,
    };
    const warnings: string[] = [];
    let anyFatal: string | undefined;
    let anySuccess = false;

    for (const result of results) {
      warnings.push(...result.warnings);
      agg.requestCount += result.stats?.requestCount ?? 0;
      agg.durationMs += result.stats?.durationMs ?? 0;

      if (result.fatalError) {
        anyFatal = result.fatalError;
        continue;
      }

      // TMDB ilə zənginləşdir — poster/backdrop/təsvir. Tapılmayan və IMDb-siz
      // başlıqlar dəyişmədən keçir (JustWatch posteri saxlanılır).
      const skipImdbIds =
        tmdbRefresh === "all"
          ? undefined
          : await loadEnrichedImdbIds([
              ...new Set(result.titles.map((t) => t.imdbId).filter((x): x is string => !!x)),
            ]);
      const enriched = await enrichTitlesWithTmdb(result.titles, tmdbCache, warnings, { skipImdbIds });

      agg.tmdbQueried += enriched.matched + enriched.missed;
      agg.tmdbReused += enriched.reused;

      const diff = await persistPlatformScrape(result.platform, result.country, enriched.titles, {
        allowRemovals: !result.incomplete,
      });
      if (diff.removalsSkipped) {
        warnings.push(`${result.platform}/${result.country}: silmə atlandı — ${diff.removalsSkipped}`);
      }
      await writeChanges(scrapeRunId, result.platform, diff);

      agg.added += diff.added;
      agg.removed += diff.removed;
      agg.updated += diff.updated;
      agg.unchanged += diff.unchanged;
      agg.scrapedCount += result.titles.length;
      anySuccess = true;
    }

    // Heç bir ölkə uğurlu olmadısa (hamısı fatal) → FAILED.
    if (!anySuccess) {
      return {
        status: "FAILED",
        added: 0,
        removed: 0,
        updated: 0,
        unchanged: 0,
        scrapedCount: 0,
        warnings,
        error: anyFatal ?? "Bütün ölkələr uğursuz oldu",
        durationMs: agg.durationMs || undefined,
        requestCount: agg.requestCount || undefined,
      };
    }

    // Bəzi ölkələr fatal olub digərləri uğurlu olsa — warning kimi qeyd et.
    if (anyFatal) warnings.push(`Bəzi ölkələr uğursuz oldu: ${anyFatal}`);

    return {
      status: "SUCCESS",
      added: agg.added,
      removed: agg.removed,
      updated: agg.updated,
      unchanged: agg.unchanged,
      scrapedCount: agg.scrapedCount,
      tmdb: { queried: agg.tmdbQueried, reused: agg.tmdbReused },
      warnings,
      durationMs: agg.durationMs || undefined,
      requestCount: agg.requestCount || undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      status: "FAILED",
      added: 0,
      removed: 0,
      updated: 0,
      unchanged: 0,
      scrapedCount: 0,
      warnings: [],
      error: msg,
    };
  }
}

async function writeChanges(
  scrapeRunId: string,
  platform: Platform,
  diff: PersistDiff
): Promise<void> {
  if (diff.changes.length === 0) return;
  // createMany istifadə edirik (batch). Json payload üçün cast lazımdır.
  await prisma.scrapeChange.createMany({
    data: diff.changes.map((c) => ({
      scrapeRunId,
      platform,
      changeType: c.changeType,
      titleId: c.titleId,
      payload: c.payload as object,
    })),
  });
}
