/** Ana səhifə film karuseli: `npm run test:homefilms` */
import assert from "node:assert/strict";
import { pickHomeFilms, smallPosterUrl, type HomeFilmRow } from "../lib/homeFilms";
import { posterSrcSet, resizePoster } from "../lib/streamingPoster";

let n = 0;
function row(over: Partial<HomeFilmRow> = {}): HomeFilmRow {
  n++;
  return {
    id: `t${n}`,
    slug: `title-${n}`,
    title: `Title ${n}`,
    kind: "MOVIE",
    year: 2024,
    posterUrl: "https://image.tmdb.org/t/p/w500/abc.jpg",
    imdbRating: 7.5,
    imdbVotes: 50_000,
    tmdbRating: 7.1,
    tmdbVoteCount: 900,
    platforms: ["PRIME"],
    ...over,
  };
}

// Poster ölçüsü
assert.equal(smallPosterUrl("https://image.tmdb.org/t/p/w500/abc.jpg"), "https://image.tmdb.org/t/p/w342/abc.jpg");
assert.equal(smallPosterUrl("https://image.tmdb.org/t/p/original/abc.jpg"), "https://image.tmdb.org/t/p/w342/abc.jpg");
assert.equal(
  smallPosterUrl("https://images.justwatch.com/poster/341734292/s592/.{format}"),
  "https://images.justwatch.com/poster/341734292/s332/.webp"
);
assert.equal(
  smallPosterUrl("https://images.justwatch.com/poster/1/s592/x.webp"),
  "https://images.justwatch.com/poster/1/s332/x.webp"
);
assert.equal(smallPosterUrl("https://honsell.site/cdn/p.webp"), "https://honsell.site/cdn/p.webp");

// Film və serial növbələnir, populyarlıq sırası hər növ daxilində qorunur
{
  const rows = [
    row({ id: "s1", kind: "SERIES" }),
    row({ id: "s2", kind: "SERIES" }),
    row({ id: "s3", kind: "SERIES" }),
    row({ id: "m1" }),
    row({ id: "s4", kind: "SERIES" }),
  ];
  assert.deepEqual(pickHomeFilms(rows, 10).map((c) => c.id), ["m1", "s1", "s2", "s3", "s4"]);
  assert.deepEqual(pickHomeFilms(rows, 3).map((c) => c.id), ["m1", "s1", "s2"]);
}

// Süzgəc: posteri, platforması, reytinqi zəif / az səsli olanlar düşür
{
  const rows = [
    row({ id: "no-poster", posterUrl: null }),
    row({ id: "gain-only", platforms: ["GAIN"] }),
    row({ id: "low", imdbRating: 5.4 }),
    row({ id: "few-imdb-votes", imdbVotes: 300 }),
    // IMDb yoxdur → TMDB (az səs)
    row({ id: "tmdb-few", imdbRating: null, imdbVotes: null, tmdbVoteCount: 40 }),
    row({ id: "tmdb-ok", imdbRating: null, imdbVotes: null, tmdbRating: 7.04, tmdbVoteCount: 400 }),
    row({ id: "ok", kind: "SERIES", platforms: ["HBOMAX", "PRIME", "HBOMAX"] }),
  ];
  const cards = pickHomeFilms(rows, 10);
  assert.deepEqual(cards.map((c) => c.id), ["tmdb-ok", "ok"]);
  assert.deepEqual(cards[0].rating, { value: 7, source: "TMDB" });
  assert.deepEqual(cards[1].platforms, ["HBOMAX", "PRIME"]);
  assert.equal(cards[1].href, `/streaming/seriallar/${rows[6].slug}`);
  assert.equal(cards[0].href, `/streaming/filmler/${rows[5].slug}`);
  assert.equal(cards[0].posterUrl, "https://image.tmdb.org/t/p/w342/abc.jpg");
}

// Netflix başlıqları da karuselə düşür (2026-12, JustWatch Netflix sinxronu)
{
  const [c] = pickHomeFilms([row({ id: "nfx", platforms: ["NETFLIX", "GAIN"] })], 1);
  assert.deepEqual(c.platforms, ["NETFLIX"]);
}

// IMDb TMDB-dən üstündür (cəmlənmir)
{
  const [c] = pickHomeFilms([row({ imdbRating: 8.26, tmdbRating: 6.1 })], 1);
  assert.deepEqual(c.rating, { value: 8.3, source: "IMDb" });
}

// Kataloq kartı: srcset (telefonda kiçik variant seçilsin)
assert.equal(
  posterSrcSet("https://image.tmdb.org/t/p/w500/abc.jpg"),
  "https://image.tmdb.org/t/p/w342/abc.jpg 342w, https://image.tmdb.org/t/p/w500/abc.jpg 500w"
);
assert.equal(posterSrcSet("https://honsell.site/cdn/p.webp"), undefined);
assert.equal(resizePoster("https://images.justwatch.com/poster/1/s332/.{format}", 500), "https://images.justwatch.com/poster/1/s592/.webp");
assert.equal(resizePoster("https://image.tmdb.org/t/p/w342/abc.jpg", 2000), "https://image.tmdb.org/t/p/w500/abc.jpg");

console.log("homeFilms: OK");
