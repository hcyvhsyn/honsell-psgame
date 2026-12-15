import { resizePoster } from "@/lib/streamingPoster";

/**
 * Ana səhifənin "Film və seriallar" karuseli — saf məntiq (client-safe, DB yoxdur).
 * Data yükləyicisi: [homeFilmsData.ts](./homeFilmsData.ts). Test: `npm run test:homefilms`.
 */

/** Gain (türk platforması) qəsdən yoxdur — AZ auditoriyası üçün vitrin deyil. */
export type HomeFilmPlatform = "NETFLIX" | "PRIME" | "HBOMAX";

export type HomeFilmCard = {
  id: string;
  /** Detal səhifəsi — `/streaming/filmler/<slug>` və ya `/streaming/seriallar/<slug>`. */
  href: string;
  title: string;
  kind: "MOVIE" | "SERIES";
  year: number | null;
  posterUrl: string;
  platforms: HomeFilmPlatform[];
  rating: { value: number; source: "IMDb" | "TMDB" } | null;
};

export type HomeFilmsData = {
  cards: HomeFilmCard[];
  /** Kataloqdakı (`/streaming/katalog`) aktiv başlıq sayı — çiplərdə göstərilir. */
  counts: { movies: number; series: number };
};

export type HomeFilmRow = {
  id: string;
  slug: string;
  title: string;
  kind: string;
  year: number | null;
  posterUrl: string | null;
  imdbRating: number | null;
  imdbVotes: number | null;
  tmdbRating: number | null;
  tmdbVoteCount: number | null;
  platforms: string[];
};

/**
 * Karuseldə tanınmayan başlıq olmasın deyə minimum səs sayı. IMDb-nin səs bazası
 * TMDB-dən qat-qat böyükdür (bax `ratingRankScore`-dakı `VOTE_FLOOR`).
 */
const MIN_VOTES = { IMDb: 2000, TMDB: 150 } as const;
const MIN_RATING = 6;

/**
 * IMDb varsa o, yoxsa TMDB — `displayRating()` ([ScrapedTitleCard](../components/ScrapedTitleCard.tsx))
 * ilə eyni qayda. O fayl "use client"-dir, server komponentindən çağırıla bilmir.
 */
export function homeFilmRating(
  row: Pick<HomeFilmRow, "imdbRating" | "imdbVotes" | "tmdbRating" | "tmdbVoteCount">
): { value: number; votes: number; source: "IMDb" | "TMDB" } | null {
  if (row.imdbRating != null) return { value: row.imdbRating, votes: row.imdbVotes ?? 0, source: "IMDb" };
  if (row.tmdbRating != null) return { value: row.tmdbRating, votes: row.tmdbVoteCount ?? 0, source: "TMDB" };
  return null;
}

/**
 * Karusel üçün kiçik poster (kart ~170px, retina ~340px): TMDB `w342`, JustWatch `s332` webp.
 * Ümumi qayda [streamingPoster.ts](./streamingPoster.ts)-dədir.
 */
export function smallPosterUrl(url: string): string {
  return resizePoster(url, 332);
}

function isPlatform(p: string): p is HomeFilmPlatform {
  return p === "NETFLIX" || p === "PRIME" || p === "HBOMAX";
}

/**
 * Populyarlıq sırasındakı sətirlərdən karuseli yığır:
 *  1. posteri, platforması və etibarlı reytinqi (≥ 6, kifayət qədər səs) olmayanlar düşür;
 *  2. film və serial NÖVBƏLƏNİR — yoxsa TMDB populyarlığı bəzən ilk 15-i serialla doldurur;
 *  3. biri tükənsə qalan yer digəri ilə dolur.
 */
export function pickHomeFilms(rows: readonly HomeFilmRow[], limit: number): HomeFilmCard[] {
  const movies: HomeFilmCard[] = [];
  const series: HomeFilmCard[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (!row.posterUrl || seen.has(row.id)) continue;
    const platforms = [...new Set(row.platforms.filter(isPlatform))];
    if (platforms.length === 0) continue;
    const rating = homeFilmRating(row);
    if (!rating || rating.value < MIN_RATING || rating.votes < MIN_VOTES[rating.source]) continue;
    seen.add(row.id);

    const kind = row.kind === "SERIES" ? "SERIES" : "MOVIE";
    const card: HomeFilmCard = {
      id: row.id,
      href: `/streaming/${kind === "SERIES" ? "seriallar" : "filmler"}/${row.slug}`,
      title: row.title,
      kind,
      year: row.year,
      posterUrl: smallPosterUrl(row.posterUrl),
      platforms,
      rating: { value: Math.round(rating.value * 10) / 10, source: rating.source },
    };
    (kind === "SERIES" ? series : movies).push(card);
  }

  const out: HomeFilmCard[] = [];
  for (let i = 0; out.length < limit && (i < movies.length || i < series.length); i++) {
    if (i < movies.length) out.push(movies[i]);
    if (out.length < limit && i < series.length) out.push(series[i]);
  }
  return out;
}
