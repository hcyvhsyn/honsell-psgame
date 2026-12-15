import { ratingRankScore } from "@/lib/streamingRating";
import {
  CATALOG_LANGS,
  CATALOG_PAGE_SIZE,
  CATALOG_PLATFORMS,
  CATALOG_SORTS,
  normalizeCatalogQuery,
  type CatalogCard,
  type CatalogCounts,
  type CatalogLang,
  type CatalogPage,
  type CatalogParams,
  type CatalogPlatform,
  type CatalogSort,
} from "@/lib/streamingCatalogShared";

/**
 * Kataloq mühərriki — saf (DB yoxdur), server yaddaşındakı indeks üzərində işləyir.
 *
 * Bütün kataloq (~10–11 min başlıq) bir dəfə indekslənir: filtr sahələri bit maskasına,
 * hər sıralama əvvəlcədən hesablanmış sıraya çevrilir. Sorğu iki xətti keçiddir — sıralama
 * sorğu vaxtı YOXDUR (`localeCompare` 11k başlıqda yüz millisaniyələr çəkərdi).
 * Semantika köhnə client filtri ilə eynidir (test `npm run test:catalog` köhnə alqoritmlə
 * müqayisə edir): axtarış `searchText.includes`, platforma — İSTƏNİLƏN biri, dil — HAMISI.
 */

export interface CatalogEntry {
  card: CatalogCard;
  /** `buildSearchText` — bütün dil variantları, kiçik hərflə. Brauzerə getmir. */
  searchText: string;
}

export interface CatalogIndex {
  cards: CatalogCard[];
  search: string[];
  /** 0 = film, 1 = serial. */
  kinds: Uint8Array;
  platformBits: Uint8Array;
  langBits: Uint8Array;
  orders: Record<CatalogSort, Uint32Array>;
  platformsPresent: CatalogPlatform[];
}

const PLATFORM_BIT = Object.fromEntries(CATALOG_PLATFORMS.map((p, i) => [p, 1 << i])) as Record<CatalogPlatform, number>;
const LANG_BIT = Object.fromEntries(CATALOG_LANGS.map((l, i) => [l, 1 << i])) as Record<CatalogLang, number>;

function langBitsOf(card: CatalogCard): number {
  let bits = 0;
  for (const code of card.audioLanguages) bits |= LANG_BIT[`${code}-dub` as CatalogLang] ?? 0;
  for (const code of card.subtitleLanguages) bits |= LANG_BIT[`${code}-sub` as CatalogLang] ?? 0;
  return bits;
}

function platformBitsOf(card: CatalogCard): number {
  let bits = 0;
  for (const p of card.platforms) bits |= PLATFORM_BIT[p.platform] ?? 0;
  return bits;
}

export function buildCatalogIndex(entries: readonly CatalogEntry[]): CatalogIndex {
  const n = entries.length;
  const cards = entries.map((e) => e.card);
  const kinds = new Uint8Array(n);
  const platformBits = new Uint8Array(n);
  const langBits = new Uint8Array(n);
  let presentBits = 0;
  for (let i = 0; i < n; i++) {
    const c = cards[i];
    kinds[i] = c.kind === "SERIES" ? 1 : 0;
    platformBits[i] = platformBitsOf(c);
    langBits[i] = langBitsOf(c);
    presentBits |= platformBits[i];
  }

  // Bərabərlikdə ad sırası (az kollatoru) həll edir, sonra id — nəticə determinist olsun.
  const collator = new Intl.Collator("az");
  const byTitle = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => collator.compare(cards[a].title, cards[b].title) || (cards[a].id < cards[b].id ? -1 : cards[a].id > cards[b].id ? 1 : 0)
  );
  const titleRank = new Uint32Array(n);
  byTitle.forEach((idx, rank) => (titleRank[idx] = rank));

  const score = cards.map((c) => ratingRankScore(c));
  const votes = cards.map((c) => c.imdbVotes ?? c.voteCount ?? 0);
  const popularity = cards.map((c) => c.popularity ?? 0);
  const year = cards.map((c) => c.year ?? 0);

  const sorted = (cmp: (a: number, b: number) => number) =>
    Uint32Array.from(Array.from({ length: n }, (_, i) => i).sort((a, b) => cmp(a, b) || titleRank[a] - titleRank[b]));

  const orders: Record<CatalogSort, Uint32Array> = {
    "popularity-desc": sorted((a, b) => popularity[b] - popularity[a]),
    // Xam reytinq yox, çəkili bal — az səsli "10.0"-lar siyahının başını tutmasın.
    "rating-desc": sorted((a, b) => score[b] - score[a] || votes[b] - votes[a]),
    "year-desc": sorted((a, b) => year[b] - year[a]),
    "year-asc": sorted((a, b) => year[a] - year[b]),
    "title-asc": Uint32Array.from(byTitle),
  };
  for (const s of CATALOG_SORTS) if (!orders[s]) throw new Error(`sıralama yoxdur: ${s}`);

  return {
    cards,
    search: entries.map((e) => e.searchText),
    kinds,
    platformBits,
    langBits,
    orders,
    platformsPresent: CATALOG_PLATFORMS.filter((p) => presentBits & PLATFORM_BIT[p]),
  };
}

export function queryCatalogIndex(
  index: CatalogIndex,
  params: CatalogParams,
  offset = 0,
  limit = CATALOG_PAGE_SIZE
): CatalogPage {
  const n = index.cards.length;
  const q = normalizeCatalogQuery(params.q);
  const kindCode = params.kind === "ALL" ? -1 : params.kind === "SERIES" ? 1 : 0;
  let platformMask = 0;
  for (const p of params.platforms) platformMask |= PLATFORM_BIT[p] ?? 0;
  let langMask = 0;
  for (const l of params.langs) langMask |= LANG_BIT[l] ?? 0;

  const kindCounts = { ALL: 0, MOVIE: 0, SERIES: 0 };
  const platformCounts = new Uint32Array(CATALOG_PLATFORMS.length);
  const langCounts = new Uint32Array(CATALOG_LANGS.length);
  const matched = new Uint8Array(n);
  let total = 0;

  for (let i = 0; i < n; i++) {
    if (q && !index.search[i].includes(q)) continue;
    const kind = index.kinds[i];
    const pBits = index.platformBits[i];
    const lBits = index.langBits[i];
    const kindOk = kindCode < 0 || kind === kindCode;
    const platformOk = platformMask === 0 || (pBits & platformMask) !== 0;
    const langOk = (lBits & langMask) === langMask;

    if (platformOk && langOk) {
      kindCounts.ALL++;
      if (kind === 1) kindCounts.SERIES++;
      else kindCounts.MOVIE++;
    }
    if (kindOk && langOk) {
      for (let b = 0; b < CATALOG_PLATFORMS.length; b++) if (pBits & (1 << b)) platformCounts[b]++;
    }
    if (kindOk && platformOk) {
      for (let b = 0; b < CATALOG_LANGS.length; b++) if (lBits & (1 << b)) langCounts[b]++;
      if (langOk) {
        matched[i] = 1;
        total++;
      }
    }
  }

  const start = Math.max(0, Math.floor(offset));
  const items: CatalogCard[] = [];
  if (limit > 0 && start < total) {
    let seen = 0;
    for (const idx of index.orders[params.sort]) {
      if (!matched[idx]) continue;
      if (seen++ < start) continue;
      items.push(index.cards[idx]);
      if (items.length >= limit) break;
    }
  }

  const counts: CatalogCounts = { kind: kindCounts, platforms: {}, langs: {} };
  for (const p of index.platformsPresent) counts.platforms[p] = platformCounts[CATALOG_PLATFORMS.indexOf(p)];
  CATALOG_LANGS.forEach((l, b) => (counts.langs[l] = langCounts[b]));

  return { items, offset: start, total, catalogTotal: n, platformsPresent: index.platformsPresent, counts };
}
