/**
 * Film/serial poster URL-ləri — ölçüyə görə variant (client-safe, saf).
 *
 * TMDB (`image.tmdb.org/t/p/<ölçü>/…`) və JustWatch (`images.justwatch.com/poster/<id>/<profil>/…`)
 * şəkli URL-dəki ölçü seqmentinə görə özü kiçildir — Node optimizer-ə yük yoxdur.
 * Kataloq kartı telefonda ~170px, kompüterdə ~300px endədir: hər yerə `w500` (~120 KB)
 * vermək telefonda 2× artıq yükləmə + decode deməkdir (scroll zamanı donma).
 */

/** ⚠️ Tavan `w500`-dür: `w780` (~2× ağır) əlavə etsən retina ekranda brauzer onu seçir və
 *  kataloq 60 kartda ~1.5 MB əvəzinə ~5.5 MB yükləyir (2026-12 ölçülüb). */
const TMDB_WIDTHS = [342, 500] as const;
/** JustWatch poster profilləri (en, px). */
const JUSTWATCH_PROFILES: Array<[number, string]> = [
  [332, "s332"],
  [592, "s592"],
];

function isTmdb(url: string): boolean {
  return url.includes("image.tmdb.org/t/p/");
}
function isJustWatch(url: string): boolean {
  return url.includes("images.justwatch.com/poster/");
}

/** Verilmiş enə ən yaxın (≥) variant. Tanınmayan host olduğu kimi qalır. */
export function resizePoster(url: string, width: number): string {
  if (isTmdb(url)) {
    const w = TMDB_WIDTHS.find((x) => x >= width) ?? TMDB_WIDTHS[TMDB_WIDTHS.length - 1];
    return url.replace(/\/t\/p\/(w\d+|original)\//, `/t/p/w${w}/`);
  }
  if (isJustWatch(url)) {
    const [, profile] = JUSTWATCH_PROFILES.find(([w]) => w >= width) ?? JUSTWATCH_PROFILES[JUSTWATCH_PROFILES.length - 1];
    // Doldurulmamış `{format}` → webp (boş qalsa JustWatch ağır JPEG verir).
    return url.replace(/\/s\d+\//, `/${profile}/`).replace("{format}", "webp");
  }
  return url;
}

/** `<img srcSet>` üçün — tanınmayan hostda `undefined` (yalnız `src` işlənir). */
export function posterSrcSet(url: string): string | undefined {
  if (isTmdb(url)) return TMDB_WIDTHS.map((w) => `${resizePoster(url, w)} ${w}w`).join(", ");
  if (isJustWatch(url)) return JUSTWATCH_PROFILES.map(([w]) => `${resizePoster(url, w)} ${w}w`).join(", ");
  return undefined;
}
