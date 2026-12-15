import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { pickHomeFilms, type HomeFilmsData } from "@/lib/homeFilms";

const CARD_LIMIT = 18;
/** Keyfiyyət süzgəcindən sonra 18 kart qalsın deyə ehtiyat. */
const CANDIDATE_LIMIT = 120;

/** Kataloq loader-i ilə eyni şərt (bax `loadCatalogEntries`, lib/streamingCatalog.ts) — karuseldə olan kataloqda da var. */
const CATALOG_WHERE = {
  isActive: true,
  azAvailable: true,
  availabilities: { some: { isAvailable: true } },
} as const;

/**
 * Ana səhifə karuselinin datası. Ana səhifə 30 dəqiqəlik keşdədir — bu da eyni
 * müddətə ayrıca keşlənir ki, `home-page-data-vN` açarını artırmaq lazım olmasın.
 * ⚠️ `.catch` vacibdir: ana səhifə prerender olunur — streaming cədvəlində problem
 * olsa bölmə sadəcə gizlənməlidir, `next build` sınmamalıdır.
 */
export const loadHomeFilms = unstable_cache(
  async (): Promise<HomeFilmsData> => {
    try {
      const [rows, movies, series] = await Promise.all([
        prisma.streamingTitle.findMany({
          where: { ...CATALOG_WHERE, posterUrl: { not: null } },
          select: {
            id: true,
            slug: true,
            title: true,
            kind: true,
            year: true,
            posterUrl: true,
            imdbRating: true,
            imdbVotes: true,
            tmdbRating: true,
            tmdbVoteCount: true,
            availabilities: { where: { isAvailable: true }, select: { platform: true } },
          },
          orderBy: [{ tmdbPopularity: { sort: "desc", nulls: "last" } }, { id: "asc" }],
          take: CANDIDATE_LIMIT,
        }),
        prisma.streamingTitle.count({ where: { ...CATALOG_WHERE, kind: "MOVIE" } }),
        prisma.streamingTitle.count({ where: { ...CATALOG_WHERE, kind: "SERIES" } }),
      ]);
      const cards = pickHomeFilms(
        rows.map((r) => ({ ...r, platforms: r.availabilities.map((a) => a.platform) })),
        CARD_LIMIT
      );
      return { cards, counts: { movies, series } };
    } catch (err) {
      console.error("[home] film karuseli yüklənmədi:", err);
      return { cards: [], counts: { movies: 0, series: 0 } };
    }
  },
  ["home-films-v1"],
  { revalidate: 1800, tags: ["home", "streaming-catalog"] }
);
