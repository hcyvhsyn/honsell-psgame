/** JustWatch kataloq yığımı (2000 tavanı, il bölgüsü): `npm run test:justwatch` */
import assert from "node:assert/strict";
import {
  collectJustWatchCatalog,
  type JwBucket,
  type JwNode,
  type JwPageFetcher,
} from "../lib/scrapers/justwatch";

type Item = { id: string; objectType: "MOVIE" | "SHOW"; year: number | null };

/** Real JustWatch kimi: populyarlıq sırası, `cap`-dan sonra `hasNextPage=false`,
 *  amma `totalCount` həmişə düzgün. İli olmayan başlıq il filtrinə düşmür. */
function fakeJustWatch(
  items: Item[],
  cap: number,
  failOn?: (b: JwBucket, page: number) => boolean,
  /** Real JustWatch: tavana çatan son səhifədə `totalCount: 0` qaytarır. */
  zeroTotalAtCap = false
) {
  let requests = 0;
  const fetchPage: JwPageFetcher = async (bucket, after, first) => {
    requests++;
    const offset = after ? Number(after) : 0;
    if (failOn?.(bucket, offset / first + 1)) throw new Error("HTTP 502");
    const matching = items.filter(
      (i) =>
        i.objectType === bucket.objectType &&
        (!bucket.years || (i.year != null && i.year >= bucket.years.min && i.year <= bucket.years.max))
    );
    const visible = matching.slice(0, cap);
    const page = visible.slice(offset, offset + first);
    const end = offset + page.length;
    return {
      nodes: page.map((i): JwNode => ({ id: i.id, objectType: i.objectType })),
      totalCount: zeroTotalAtCap && end >= visible.length && visible.length < matching.length ? 0 : matching.length,
      hasNextPage: end < visible.length,
      endCursor: String(end),
    };
  };
  return { fetchPage, requests: () => requests };
}

function makeItems(movies: number, shows: number, undatedMovies = 0): Item[] {
  const out: Item[] = [];
  // Populyarlıq sırası: illər qarışıq, son illərə sıxlıq (real kataloq kimi).
  for (let i = 0; i < movies; i++) out.push({ id: `m${i}`, objectType: "MOVIE", year: 2026 - ((i * 7) % 60) });
  for (let i = 0; i < undatedMovies; i++) out.push({ id: `mu${i}`, objectType: "MOVIE", year: null });
  for (let i = 0; i < shows; i++) out.push({ id: `s${i}`, objectType: "SHOW", year: 2026 - ((i * 3) % 40) });
  return out;
}

const opts = { pageSize: 100, maxPagesPerBucket: 400, minYear: 1900, maxYear: 2028 };

async function main() {
  // 1) Bugünkü AZ forması: 1224 film + 951 serial, hər biri tavandan aşağı → hamısı, bölgü yoxdur.
  {
    const jw = fakeJustWatch(makeItems(1224, 951), 2000);
    const r = await collectJustWatchCatalog(jw.fetchPage, opts);
    assert.equal(r.nodes.length, 2175);
    assert.equal(r.complete, true);
    assert.deepEqual(r.totals, { MOVIE: 1224, SHOW: 951 });
    assert.equal(jw.requests(), 13 + 10);
    assert.equal(r.warnings.length, 0);
  }

  // 2) Köhnə üsulun itirdiyi hal: bir kova tavanı keçir → il bölgüsü ilə hamısı gəlir.
  {
    const jw = fakeJustWatch(makeItems(4500, 300), 2000);
    const r = await collectJustWatchCatalog(jw.fetchPage, opts);
    assert.equal(r.nodes.length, 4800, "tavanı keçən kova il bölgüsü ilə tam yığılmalıdır");
    assert.equal(r.complete, true);
    assert.equal(r.totals.MOVIE, 4500);
  }

  // 2b) Netflix AZ forması: tavana çatan son səhifə `totalCount: 0` deyir — yenə də bölünməlidir.
  {
    const jw = fakeJustWatch(makeItems(4524, 3392), 1900, undefined, true);
    const r = await collectJustWatchCatalog(jw.fetchPage, opts);
    assert.equal(r.nodes.length, 4524 + 3392, "son səhifədəki totalCount=0 kovanı 'tam' saydırmamalıdır");
    assert.deepEqual(r.totals, { MOVIE: 4524, SHOW: 3392 });
    // Böyük il kovaları səhifələnmədən bölünür (köhnə üsul ~290 sorğu idi).
    assert.ok(jw.requests() < 200, `sorğu sayı: ${jw.requests()}`);
  }

  // 3) İli olmayan başlıqlar: bölünməmiş sorğunun nəticəsi saxlanılır (populyarlar itmir).
  {
    const items: Item[] = [
      { id: "undated-popular", objectType: "MOVIE", year: null },
      ...makeItems(2500, 0),
    ];
    const jw = fakeJustWatch(items, 2000);
    const r = await collectJustWatchCatalog(jw.fetchPage, opts, ["MOVIE"]);
    const ids = new Set(r.nodes.map((n) => n.id));
    assert.ok(ids.has("undated-popular"));
    assert.equal(ids.size, 2501);
  }

  // 4) Dublikat id-lər (bölünməmiş + il kovaları üst-üstə düşür) bir dəfə sayılır.
  {
    const jw = fakeJustWatch(makeItems(2300, 0), 2000);
    const r = await collectJustWatchCatalog(jw.fetchPage, opts, ["MOVIE"]);
    assert.equal(r.nodes.length, new Set(r.nodes.map((n) => n.id)).size);
    assert.equal(r.nodes.length, 2300);
  }

  // 5) Səhifə xətası → complete=false (persist silməni atlamalıdır), alınanlar qalır.
  {
    const jw = fakeJustWatch(makeItems(1224, 951), 2000, (b, page) => b.objectType === "SHOW" && page === 4);
    const r = await collectJustWatchCatalog(jw.fetchPage, opts);
    assert.equal(r.complete, false);
    assert.equal(r.nodes.length, 1224 + 300);
    assert.match(r.warnings.join("\n"), /SHOW səhifə 4 uğursuz/);
  }

  // 6) Tək ildə tavanı keçən kova sonsuz bölünmür, xəbərdarlıq verir.
  {
    const items: Item[] = Array.from({ length: 2100 }, (_, i) => ({ id: `y${i}`, objectType: "MOVIE", year: 2024 }));
    const jw = fakeJustWatch(items, 2000);
    const r = await collectJustWatchCatalog(jw.fetchPage, opts, ["MOVIE"]);
    assert.equal(r.nodes.length, 2000);
    assert.match(r.warnings.join("\n"), /daha bölmək olmur/);
    assert.ok(jw.requests() < 400, `sorğu sayı məhdud olmalıdır (${jw.requests()})`);
  }

  console.log("justwatchCatalog: OK");
}

void main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
