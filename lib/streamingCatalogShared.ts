import type { ScrapedCardData, ScrapedCardPlatform } from "@/components/ScrapedTitleCard";

/**
 * Film/serial kataloqu (`/streaming/katalog`) — server tərəfli axtarış/filtr/səhifələmənin
 * ortaq tipləri və URL parametrləri. Saf, client-safe.
 *
 *   Mühərrik (saf): [streamingCatalogIndex.ts](./streamingCatalogIndex.ts)
 *   Server (DB + keş): [streamingCatalog.ts](./streamingCatalog.ts)
 *   API: `GET /api/streaming/catalog?q=&kind=&platform=&lang=&sort=&offset=`
 *   Test: `npm run test:catalog`
 *
 * URL forması səhifə ilə API-də EYNİDİR — client filtr dəyişəndə həm API-ni, həm də ünvan
 * sətrini (`history.replaceState`) eyni sətirlə yeniləyir, link paylaşılanda server eyni
 * nəticəni render edir. Default dəyərlər URL-ə yazılmır.
 */

export type CatalogKind = "ALL" | "MOVIE" | "SERIES";
export type CatalogPlatform = ScrapedCardPlatform["platform"];
export type CatalogLangCode = "tr" | "ru" | "en";
export type CatalogLang = `${CatalogLangCode}-${"dub" | "sub"}`;

export const CATALOG_SORTS = ["popularity-desc", "rating-desc", "year-desc", "year-asc", "title-asc"] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];
export const DEFAULT_CATALOG_SORT: CatalogSort = "popularity-desc";

export const CATALOG_PLATFORMS: readonly CatalogPlatform[] = ["NETFLIX", "PRIME", "HBOMAX", "GAIN"];
export const CATALOG_LANG_CODES: readonly CatalogLangCode[] = ["tr", "ru", "en"];
export const CATALOG_LANGS: readonly CatalogLang[] = CATALOG_LANG_CODES.flatMap(
  (c) => [`${c}-dub`, `${c}-sub`] as const
);

/** Bir sorğuda qaytarılan kart sayı (həm ilk render, həm "Daha çox göstər"). */
export const CATALOG_PAGE_SIZE = 60;
export const CATALOG_MAX_QUERY = 100;

/** Kataloq kartı — brauzerə gedən forma (axtarış sətri serverdə qalır). */
export type CatalogCard = ScrapedCardData;

export interface CatalogParams {
  /** İstifadəçinin yazdığı axtarış (kəsilmiş, ≤ 100 simvol). Kiçik hərfə mühərrik çevirir. */
  q: string;
  kind: CatalogKind;
  platforms: CatalogPlatform[];
  langs: CatalogLang[];
  sort: CatalogSort;
}

/** Çip sayları: hər çip "bunu seçsən neçə nəticə olar" deyir — öz qrupundan başqa bütün
 *  aktiv filtrlər (axtarış daxil) nəzərə alınır. */
export interface CatalogCounts {
  kind: Record<CatalogKind, number>;
  platforms: Partial<Record<CatalogPlatform, number>>;
  langs: Partial<Record<CatalogLang, number>>;
}

export interface CatalogPage {
  items: CatalogCard[];
  /** `items[0]`-ın filtrlənmiş siyahıdakı yeri. */
  offset: number;
  /** Filtrə uyğun bütün başlıqlar. */
  total: number;
  /** Kataloqdakı bütün aktiv başlıqlar (filtrsiz). */
  catalogTotal: number;
  /** Kataloqda həqiqətən olan platformalar (`CATALOG_PLATFORMS` sırası ilə) — tək platforma
   *  varsa filtr gizlənir. */
  platformsPresent: CatalogPlatform[];
  counts: CatalogCounts;
}

/** Kataloqun URL-də işlətdiyi açarlar (qalan parametrlərə — utm_* və s. — client toxunmur). */
export const CATALOG_URL_KEYS = ["q", "kind", "platform", "lang", "sort", "offset"] as const;

export const DEFAULT_CATALOG_PARAMS: CatalogParams = {
  q: "",
  kind: "ALL",
  platforms: [],
  langs: [],
  sort: DEFAULT_CATALOG_SORT,
};

function isOneOf<T extends string>(list: readonly T[], v: string): v is T {
  return (list as readonly string[]).includes(v);
}

/** Vergüllə ayrılmış siyahı → tanınan dəyərlər, `list` sırası ilə, təkrarsız. */
function parseList<T extends string>(raw: string | null | undefined, list: readonly T[]): T[] {
  if (!raw) return [];
  const picked = new Set(raw.split(",").map((s) => s.trim()));
  return list.filter((v) => picked.has(v));
}

/** Axtarışı kəsir: kənar boşluqlar, ardıcıl boşluqlar bir boşluq, ≤ 100 simvol. */
export function cleanCatalogQuery(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim().slice(0, CATALOG_MAX_QUERY).trim();
}

/** Mühərrikin müqayisə etdiyi forma — `buildSearchText` də kiçik hərflə yığır. */
export function normalizeCatalogQuery(raw: string): string {
  return cleanCatalogQuery(raw).toLowerCase();
}

/**
 * URL / API parametrləri → `CatalogParams`. Tanınmayan dəyər səssizcə default-a düşür
 * (köhnə və ya əl ilə yazılmış link səhifəni sındırmasın).
 */
export function parseCatalogParams(get: (key: string) => string | null | undefined): CatalogParams {
  const kind = get("kind");
  const sort = get("sort") ?? "";
  return {
    q: cleanCatalogQuery(get("q")),
    kind: kind === "MOVIE" || kind === "SERIES" ? kind : "ALL",
    platforms: parseList(get("platform"), CATALOG_PLATFORMS),
    langs: parseList(get("lang"), CATALOG_LANGS),
    sort: isOneOf(CATALOG_SORTS, sort) ? sort : DEFAULT_CATALOG_SORT,
  };
}

/** `CatalogParams` → URL sətri (default-lar yazılmır; siyahılar sabit sırada — eyni seçim
 *  eyni sətir verir, client onu "artıq yüklənib" müqayisəsi üçün də işlədir). */
export function catalogSearchParams(params: CatalogParams): URLSearchParams {
  const out = new URLSearchParams();
  const q = cleanCatalogQuery(params.q);
  if (q) out.set("q", q);
  if (params.kind !== "ALL") out.set("kind", params.kind);
  const platforms = CATALOG_PLATFORMS.filter((p) => params.platforms.includes(p));
  if (platforms.length) out.set("platform", platforms.join(","));
  const langs = CATALOG_LANGS.filter((l) => params.langs.includes(l));
  if (langs.length) out.set("lang", langs.join(","));
  if (params.sort !== DEFAULT_CATALOG_SORT) out.set("sort", params.sort);
  return out;
}
