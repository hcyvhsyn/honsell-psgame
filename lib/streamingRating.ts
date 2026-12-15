/**
 * Film/serial reytinqi — saf, client-safe (server də işlədir: kataloq sıralaması
 * [streamingCatalogIndex.ts](./streamingCatalogIndex.ts)). Əvvəl "use client" olan
 * [ScrapedTitleCard](../components/ScrapedTitleCard.tsx)-da idi — server kodu oradan funksiya
 * import edə bilmir (client reference gəlir), ona görə buradadır; kart yenidən export edir.
 */

/**
 * Kartda göstəriləcək reytinq: IMDb varsa o, yoxsa TMDB.
 *
 * İki mənbəni cəmləmirik/ortalamırıq — fərqli auditoriyaların səsidir və
 * qarışdırılmış rəqəm heç birini təmsil etmir. Hansının göstərildiyi rozetkanın
 * etiketindən bilinir ki, istifadəçi IMDb-də yoxlayanda eyni rəqəmi görsün.
 */
export function displayRating(data: {
  imdbRating: number | null;
  imdbVotes: number | null;
  rating: number | null;
  voteCount: number | null;
}): { value: number; votes: number | null; source: "IMDb" | "TMDB" } | null {
  if (data.imdbRating != null) {
    return { value: data.imdbRating, votes: data.imdbVotes, source: "IMDb" };
  }
  if (data.rating != null) {
    return { value: data.rating, votes: data.voteCount, source: "TMDB" };
  }
  return null;
}

/** Səs sayı bu həddən aşağı olan başlıq xam reytinqi ilə sıralanmır. IMDb-də
 *  hədd yüksəkdir, çünki onun səs bazası TMDB-dən qat-qat böyükdür. */
const VOTE_FLOOR = { IMDb: 1000, TMDB: 300 } as const;
/** Kataloqun təxmini orta reytinqi — az səsli başlıq bura doğru çəkilir. */
const MEAN_RATING = 6.8;

/**
 * "Ən yüksək reytinq" sıralaması üçün çəkili bal (IMDb Top-250 formulu):
 *   (v / (v + m)) * R + (m / (v + m)) * C
 *
 * Xam reytinqlə sıralamaq OLMAZ — kataloqda 8 səsli "10.0" başlıqlar var və
 * onlar siyahının başını tutub Prime-ın tanınmış filmlərini aşağı atırdı.
 * Formul az səsli başlığı ortaya (`MEAN_RATING`) doğru çəkir; səs sayı artdıqca
 * xam reytinqə yaxınlaşır.
 */
export function ratingRankScore(data: Parameters<typeof displayRating>[0]): number {
  const shown = displayRating(data);
  if (!shown) return -1; // reytinqsiz başlıqlar həmişə sonda
  const m = VOTE_FLOOR[shown.source];
  const v = shown.votes ?? 0;
  return (v / (v + m)) * shown.value + (m / (v + m)) * MEAN_RATING;
}
