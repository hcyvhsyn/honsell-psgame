/** Film/serial kataloqu — server tərəfli filtr/səhifələmə: `npm run test:catalog` */
import assert from "node:assert/strict";
import { buildCatalogIndex, queryCatalogIndex, type CatalogEntry } from "../lib/streamingCatalogIndex";
import {
  CATALOG_LANGS,
  CATALOG_PLATFORMS,
  CATALOG_SORTS,
  DEFAULT_CATALOG_PARAMS,
  catalogSearchParams,
  parseCatalogParams,
  type CatalogCard,
  type CatalogLang,
  type CatalogParams,
  type CatalogPlatform,
} from "../lib/streamingCatalogShared";
import { ratingRankScore } from "../lib/streamingRating";

let n = 0;
function card(over: Partial<CatalogCard> = {}): CatalogCard {
  n++;
  return {
    id: `t${String(n).padStart(4, "0")}`,
    slug: `title-${n}`,
    title: `Title ${n}`,
    kind: "MOVIE",
    year: 2020,
    posterUrl: null,
    platforms: [{ platform: "PRIME", deepLinkUrl: null }],
    audioLanguages: [],
    subtitleLanguages: [],
    rating: null,
    voteCount: null,
    popularity: null,
    imdbRating: null,
    imdbVotes: null,
    ...over,
  };
}
const entry = (c: CatalogCard, names: string[] = []): CatalogEntry => ({
  card: c,
  searchText: [c.title, ...names].map((s) => s.toLowerCase()).join("\n"),
});
const params = (over: Partial<CatalogParams> = {}): CatalogParams => ({ ...DEFAULT_CATALOG_PARAMS, ...over });

// ─── URL parametrləri ────────────────────────────────────────────────────────
{
  const p = parseCatalogParams((k) =>
    ({ q: "  The   Office ", kind: "SERIES", platform: "PRIME,bogus,NETFLIX,PRIME", lang: "tr-sub,xx-dub,tr-dub", sort: "rating-desc" })[k]
  );
  assert.deepEqual(p, {
    q: "The Office",
    kind: "SERIES",
    platforms: ["NETFLIX", "PRIME"], // sabit sıra, təkrarsız, tanınmayan atılır
    langs: ["tr-dub", "tr-sub"],
    sort: "rating-desc",
  });
  // Gidiş-dönüş eyni nəticə verir; default-lar URL-ə yazılmır.
  const qs = catalogSearchParams(p);
  assert.equal(qs.toString(), "q=The+Office&kind=SERIES&platform=NETFLIX%2CPRIME&lang=tr-dub%2Ctr-sub&sort=rating-desc");
  assert.deepEqual(parseCatalogParams((k) => qs.get(k)), p);
  assert.equal(catalogSearchParams(DEFAULT_CATALOG_PARAMS).toString(), "");
  // Zibil dəyərlər default-a düşür.
  assert.deepEqual(parseCatalogParams((k) => ({ kind: "GAME", sort: "price", q: "x".repeat(300) })[k]), {
    ...DEFAULT_CATALOG_PARAMS,
    q: "x".repeat(100),
  });
  // Seçimin sırası açarı dəyişmir (client "artıq göstərilib" müqayisəsi buna güvənir).
  assert.equal(
    catalogSearchParams(params({ platforms: ["PRIME", "NETFLIX"], langs: ["ru-sub", "tr-dub"] })).toString(),
    catalogSearchParams(params({ platforms: ["NETFLIX", "PRIME"], langs: ["tr-dub", "ru-sub"] })).toString()
  );
}

// ─── Konkret ssenari: filtr, say, axtarış, səhifələmə ─────────────────────────
{
  const lotr = card({
    title: "The Lord of the Rings",
    kind: "MOVIE",
    year: 2001,
    popularity: 90,
    platforms: [{ platform: "PRIME", deepLinkUrl: null }, { platform: "NETFLIX", deepLinkUrl: null }],
    audioLanguages: ["tr", "en"],
    subtitleLanguages: ["tr"],
    imdbRating: 8.9,
    imdbVotes: 2_000_000,
  });
  const office = card({ title: "The Office", kind: "SERIES", year: 2005, popularity: 50, platforms: [{ platform: "NETFLIX", deepLinkUrl: null }], subtitleLanguages: ["tr", "ru"], imdbRating: 9.0, imdbVotes: 700_000 });
  const tiny = card({ title: "Aaa Tiny", kind: "MOVIE", year: 2024, popularity: 5, imdbRating: 10, imdbVotes: 8 });
  const hbo = card({ title: "Çernobıl", kind: "SERIES", year: 2019, popularity: 70, platforms: [{ platform: "HBOMAX", deepLinkUrl: null }], audioLanguages: ["ru"] });
  const index = buildCatalogIndex([entry(lotr, ["Yüzüklerin Efendisi", "Властелин колец"]), entry(office), entry(tiny), entry(hbo)]);

  assert.deepEqual(index.platformsPresent, ["NETFLIX", "PRIME", "HBOMAX"]);

  const all = queryCatalogIndex(index, params());
  assert.equal(all.total, 4);
  assert.equal(all.catalogTotal, 4);
  assert.deepEqual(all.items.map((c) => c.title), ["The Lord of the Rings", "Çernobıl", "The Office", "Aaa Tiny"]); // populyarlıq
  assert.deepEqual(all.counts.kind, { ALL: 4, MOVIE: 2, SERIES: 2 });
  assert.deepEqual(all.counts.platforms, { NETFLIX: 2, PRIME: 2, HBOMAX: 1 });
  assert.equal(all.counts.langs["tr-sub"], 2);
  assert.equal(all.counts.langs["ru-dub"], 1);
  assert.equal(all.counts.langs["en-sub"], 0);

  // Axtarış başqa dildəki adı da tapır.
  assert.deepEqual(queryCatalogIndex(index, params({ q: "yüzüklerin" })).items.map((c) => c.id), [lotr.id]);
  assert.deepEqual(queryCatalogIndex(index, params({ q: "  ВЛАСТЕЛИН  " })).items.map((c) => c.id), [lotr.id]);

  // Platforma — İSTƏNİLƏN biri; dil — HAMISI.
  assert.equal(queryCatalogIndex(index, params({ platforms: ["HBOMAX", "PRIME"] })).total, 3);
  assert.deepEqual(queryCatalogIndex(index, params({ langs: ["tr-dub", "tr-sub"] })).items.map((c) => c.id), [lotr.id]);

  // Çip sayı öz qrupunu nəzərə almır: Netflix seçiləndə də Prime sayı "Prime seçsən" deyir.
  const netflix = queryCatalogIndex(index, params({ platforms: ["NETFLIX"] }));
  assert.equal(netflix.total, 2);
  assert.deepEqual(netflix.counts.platforms, { NETFLIX: 2, PRIME: 2, HBOMAX: 1 });
  assert.deepEqual(netflix.counts.kind, { ALL: 2, MOVIE: 1, SERIES: 1 });
  // Növ seçimi növ saylarını dəyişmir, platforma saylarını daraldır.
  const series = queryCatalogIndex(index, params({ kind: "SERIES" }));
  assert.deepEqual(series.counts.kind, { ALL: 4, MOVIE: 2, SERIES: 2 });
  assert.deepEqual(series.counts.platforms, { NETFLIX: 1, PRIME: 0, HBOMAX: 1 });

  // Reytinq: çəkili bal — 8 səsli "10.0" yuxarı çıxmır.
  assert.deepEqual(
    queryCatalogIndex(index, params({ sort: "rating-desc" })).items.map((c) => c.title),
    ["The Office", "The Lord of the Rings", "Aaa Tiny", "Çernobıl"]
  );
  // Ad: az kollatoru ("Ç" C-dən sonra, T-dən əvvəl).
  assert.deepEqual(
    queryCatalogIndex(index, params({ sort: "title-asc" })).items.map((c) => c.title),
    ["Aaa Tiny", "Çernobıl", "The Lord of the Rings", "The Office"]
  );

  // Səhifələmə: offset/limit, sonda boş.
  const p1 = queryCatalogIndex(index, params(), 0, 3);
  const p2 = queryCatalogIndex(index, params(), 3, 3);
  assert.equal(p1.items.length, 3);
  assert.deepEqual(p2.items.map((c) => c.id), [tiny.id]);
  assert.equal(p2.offset, 3);
  assert.equal(queryCatalogIndex(index, params(), 99, 3).items.length, 0);
  assert.equal(queryCatalogIndex(index, params(), -5, 3).offset, 0);

  // Boş kataloq.
  const empty = queryCatalogIndex(buildCatalogIndex([]), params());
  assert.deepEqual([empty.total, empty.catalogTotal, empty.items.length, empty.platformsPresent.length], [0, 0, 0, 0]);
}

// ─── Köhnə client alqoritmi ilə müqayisə (təsadüfi kataloq, çoxlu filtr) ──────
// Əvvəlki ScrapedCatalogClient filtr/say/sıralama məntiqinin hərfi surəti — server versiyası
// istifadəçiyə eyni nəticəni verməlidir.
{
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rnd() * arr.length)];
  const subset = <T,>(arr: readonly T[], p: number) => arr.filter(() => rnd() < p);
  const words = ["dark", "night", "love", "war", "ocean", "sevgi", "gece", "ночь", "city", "the"];

  const entries: CatalogEntry[] = [];
  for (let i = 0; i < 700; i++) {
    const c = card({
      title: `${pick(words)} ${pick(words)} ${i}`,
      kind: rnd() < 0.5 ? "MOVIE" : "SERIES",
      year: rnd() < 0.1 ? null : 1980 + Math.floor(rnd() * 45),
      popularity: rnd() < 0.2 ? null : Math.floor(rnd() * 30), // çoxlu bərabərlik
      platforms: (subset(CATALOG_PLATFORMS, 0.4).length ? subset(CATALOG_PLATFORMS, 0.4) : ["PRIME" as CatalogPlatform]).map((platform) => ({ platform, deepLinkUrl: null })),
      audioLanguages: subset(["tr", "ru", "en"], 0.35),
      subtitleLanguages: subset(["tr", "ru", "en"], 0.5),
      imdbRating: rnd() < 0.3 ? null : Math.round(rnd() * 100) / 10,
      imdbVotes: rnd() < 0.5 ? null : Math.floor(rnd() * 5000),
      rating: rnd() < 0.5 ? null : Math.round(rnd() * 100) / 10,
      voteCount: Math.floor(rnd() * 800),
    });
    entries.push(entry(c, rnd() < 0.3 ? [`${pick(words)} alt ${i}`] : []));
  }
  const index = buildCatalogIndex(entries);
  const collator = new Intl.Collator("az");
  const byTitle = (a: CatalogCard, b: CatalogCard) => collator.compare(a.title, b.title) || (a.id < b.id ? -1 : 1);

  function reference(p: CatalogParams) {
    const q = p.q.trim().replace(/\s+/g, " ").toLowerCase();
    const matchesPlatform = (t: CatalogCard) => p.platforms.length === 0 || t.platforms.some((x) => p.platforms.includes(x.platform));
    const matchesLangs = (t: CatalogCard) =>
      p.langs.every((l) => {
        const [code, type] = l.split("-");
        return (type === "dub" ? t.audioLanguages : t.subtitleLanguages).includes(code);
      });
    const filtered = entries
      .filter((e) => (p.kind === "ALL" || e.card.kind === p.kind) && (!q || e.searchText.includes(q)) && matchesPlatform(e.card) && matchesLangs(e.card))
      .map((e) => e.card);
    filtered.sort((a, b) => {
      if (p.sort === "title-asc") return byTitle(a, b);
      if (p.sort === "popularity-desc") return (b.popularity ?? 0) - (a.popularity ?? 0) || byTitle(a, b);
      if (p.sort === "rating-desc") {
        return ratingRankScore(b) - ratingRankScore(a) || (b.imdbVotes ?? b.voteCount ?? 0) - (a.imdbVotes ?? a.voteCount ?? 0) || byTitle(a, b);
      }
      const ay = a.year ?? 0;
      const by = b.year ?? 0;
      return (p.sort === "year-asc" ? ay - by : by - ay) || byTitle(a, b);
    });

    const kind = { ALL: 0, MOVIE: 0, SERIES: 0 };
    const platforms: Record<string, number> = Object.fromEntries(index.platformsPresent.map((x) => [x, 0]));
    const langs: Record<string, number> = Object.fromEntries(CATALOG_LANGS.map((x) => [x, 0]));
    for (const e of entries) {
      const t = e.card;
      if (q && !e.searchText.includes(q)) continue;
      const kindOk = p.kind === "ALL" || t.kind === p.kind;
      if (matchesPlatform(t) && matchesLangs(t)) {
        kind.ALL++;
        kind[t.kind]++;
      }
      if (kindOk && matchesLangs(t)) for (const x of new Set(t.platforms.map((y) => y.platform))) platforms[x]++;
      if (kindOk && matchesPlatform(t)) {
        for (const code of ["tr", "ru", "en"]) {
          if (t.audioLanguages.includes(code)) langs[`${code}-dub`]++;
          if (t.subtitleLanguages.includes(code)) langs[`${code}-sub`]++;
        }
      }
    }
    return { filtered, counts: { kind, platforms, langs } };
  }

  let cases = 0;
  for (let i = 0; i < 400; i++) {
    const p = params({
      q: rnd() < 0.4 ? pick([...words, "alt", " NIGHT ", "1", "zzz"]) : "",
      kind: pick(["ALL", "MOVIE", "SERIES"] as const),
      platforms: subset(CATALOG_PLATFORMS, 0.2),
      langs: subset(CATALOG_LANGS, 0.15) as CatalogLang[],
      sort: pick(CATALOG_SORTS),
    });
    const ref = reference(p);
    const offset = pick([0, 0, 60, 7]);
    const got = queryCatalogIndex(index, p, offset, 60);
    assert.equal(got.total, ref.filtered.length, JSON.stringify(p));
    assert.deepEqual(got.items.map((c) => c.id), ref.filtered.slice(offset, offset + 60).map((c) => c.id), JSON.stringify(p));
    assert.deepEqual(got.counts, ref.counts, JSON.stringify(p));
    cases++;
  }
  assert.ok(cases === 400);
}

console.log("streamingCatalog: OK");
