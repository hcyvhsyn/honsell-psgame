import { Gamepad2, PackageCheck, ShieldCheck, Star } from "lucide-react";

/**
 * Bannerin altındakı nazik güvən zolağı (2026-12: əvvəl ~170px-lik tünd panel idi — açıq temada yazılar
 * oxunmurdu və abunəlikləri aşağı itələyirdi). Yalnız canlı rəqəmlər: datası olmayan bənd göstərilmir,
 * uydurma "5.0★" / "anında" yazılmır.
 */
export type HomeTrustStats = {
  /** Uğurla tamamlanmış sifariş sayı (PURCHASE + SERVICE_PURCHASE). */
  orders: number;
  /** Kataloqdakı aktiv oyun sayı. */
  games: number;
  /** Müştəri rəyləri üzrə orta reytinq (1–5). null — rəy yoxdur. */
  avgRating: number | null;
  /** Rəy sayı. */
  reviewCount: number;
};

function formatCount(n: number): string {
  // 1240 → "1.2K+", 12400 → "12K+"; kiçik rəqəmlər olduğu kimi.
  if (n >= 1000) {
    const k = n / 1000;
    const text = k >= 10 ? Math.floor(k).toString() : k.toFixed(1).replace(/\.0$/, "");
    return `${text}K+`;
  }
  if (n >= 100) return `${Math.floor(n / 50) * 50}+`;
  return n.toLocaleString("az-AZ");
}

export default function HomeTrustBar({ orders, games, avgRating, reviewCount }: HomeTrustStats) {
  const items = [
    orders > 0 ? { Icon: PackageCheck, value: formatCount(orders), label: "uğurlu sifariş" } : null,
    games > 0 ? { Icon: Gamepad2, value: formatCount(games), label: "oyun və əlavə" } : null,
    avgRating != null && reviewCount > 0
      ? { Icon: Star, value: avgRating.toFixed(1), label: `${formatCount(reviewCount)} müştəri rəyi` }
      : null,
    { Icon: ShieldCheck, value: "Təhlükəsiz", label: "kartla ödəniş" },
  ].filter((i): i is NonNullable<typeof i> => i !== null);

  return (
    <section aria-label="Honsell etibar göstəriciləri" className="site-container mt-4">
      <ul className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3.5 dark:border-white/10 dark:bg-white/[0.03] sm:flex sm:items-center sm:justify-between sm:px-6">
        {items.map(({ Icon, value, label }) => (
          <li key={label} className="flex min-w-0 items-center gap-2.5">
            <Icon className="h-5 w-5 shrink-0 text-violet-600 dark:text-violet-300" aria-hidden />
            <p className="min-w-0 text-xs leading-tight text-zinc-600 dark:text-zinc-400 sm:text-sm">
              <span className="block font-black text-zinc-950 dark:text-white sm:inline">{value}</span> {label}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
