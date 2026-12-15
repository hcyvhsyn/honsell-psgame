import { prisma } from "@/lib/prisma";
import { buildSearchText } from "@/lib/imdbDatasets";
import { loadHboCoverage, mergeLanguages } from "@/lib/hbomaxStorefront";
import { getCachedCatalogIndex } from "@/lib/streamingCatalogCache";
import { buildCatalogIndex, queryCatalogIndex, type CatalogEntry, type CatalogIndex } from "@/lib/streamingCatalogIndex";
import { CATALOG_PAGE_SIZE, type CatalogCard, type CatalogPage, type CatalogParams } from "@/lib/streamingCatalogShared";

/**
 * Film/serial kataloqu — server tərəfi. Səhifə ([katalog/page.tsx](../app/streaming/katalog/page.tsx))
 * ilk 60 kartı, `GET /api/streaming/catalog` isə hər filtr dəyişikliyini və "Daha çox göstər"-i
 * buradan alır. Brauzer heç vaxt bütün kataloqu almır (Netflix ilə ~10k başlıq = 4.7 MB HTML idi).
 *
 * Keş: [streamingCatalogCache.ts](./streamingCatalogCache.ts). Mühərrik: [streamingCatalogIndex.ts](./streamingCatalogIndex.ts).
 */

/**
 * Bütün aktiv başlıqlar (ən az bir aktiv `ContentAvailability`) — kart forması + axtarış sətri.
 * Dil siyahısı bütün availability-lərdən birləşdirilir (tr/ru/en sırası); `searchText`
 * türkcə/rusca/orijinal adları da daşıyır ki, "Yüzüklerin Efendisi" də tapılsın.
 */
export async function loadCatalogEntries(): Promise<CatalogEntry[]> {
  const rows = await prisma.streamingTitle.findMany({
    where: {
      isActive: true,
      azAvailable: true,
      availabilities: { some: { isAvailable: true } },
    },
    select: {
      id: true,
      slug: true,
      title: true,
      kind: true,
      year: true,
      posterUrl: true,
      tmdbRating: true,
      tmdbVoteCount: true,
      tmdbPopularity: true,
      imdbRating: true,
      imdbVotes: true,
      names: { select: { name: true } },
      availabilities: {
        where: { isAvailable: true },
        select: {
          id: true,
          platform: true,
          deepLinkUrl: true,
          languages: { select: { code: true, kind: true } },
        },
      },
    },
    orderBy: { id: "asc" },
  });
  const hboCoverage = await loadHboCoverage();

  return rows.map((r) => {
    const known = r.availabilities.filter(
      (av): av is typeof av & { platform: CatalogCard["platforms"][number]["platform"] } => isKnownPlatform(av.platform)
    );
    const langs = mergeLanguages(known, hboCoverage);
    const card: CatalogCard = {
      id: r.id,
      slug: r.slug,
      title: r.title,
      kind: r.kind === "SERIES" ? "SERIES" : "MOVIE",
      year: r.year,
      posterUrl: r.posterUrl,
      platforms: known.map((av) => ({ platform: av.platform, deepLinkUrl: av.deepLinkUrl })),
      audioLanguages: sortLangs(langs.audio),
      subtitleLanguages: sortLangs(langs.sub),
      languageCoverage: langs.coverage,
      rating: r.tmdbRating,
      voteCount: r.tmdbVoteCount,
      popularity: r.tmdbPopularity,
      imdbRating: r.imdbRating,
      imdbVotes: r.imdbVotes,
    };
    return { card, searchText: buildSearchText(r.title, r.names) };
  });
}

async function loadIndex(): Promise<CatalogIndex> {
  return buildCatalogIndex(await loadCatalogEntries());
}

export async function getStreamingCatalogPage(
  params: CatalogParams,
  offset = 0,
  limit = CATALOG_PAGE_SIZE
): Promise<CatalogPage> {
  const index = await getCachedCatalogIndex(loadIndex);
  return queryCatalogIndex(index, params, offset, limit);
}

function isKnownPlatform(p: string): p is "NETFLIX" | "HBOMAX" | "PRIME" | "GAIN" {
  return p === "NETFLIX" || p === "HBOMAX" || p === "PRIME" || p === "GAIN";
}

const LANG_ORDER = ["tr", "ru", "en"];
function sortLangs(arr: string[]): string[] {
  return arr.sort((a, b) => LANG_ORDER.indexOf(a) - LANG_ORDER.indexOf(b));
}
