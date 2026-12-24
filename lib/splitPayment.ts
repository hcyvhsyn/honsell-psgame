import { EPOINT_MIN_CHARGE_AZN_CENTS } from "@/lib/cartLimits";

/**
 * Balans + kart (2026-12-23, sahibin istəyi): balansda pul var, amma çatmır → kartla YALNIZ çatmayan hissə ödənilir.
 * Saf, client-safe (səbət, Abunəliklərim və server eyni funksiyanı işlədir).
 *
 * Necə: kartla çatmayan hissə müştərinin balansına YÜKLƏNİR (adi balans artırma — haqqsız, DEPOSIT), sonra ödəniş
 * balansdan tamamlanır (adi "Balansdan ödə" yolu: qiymət + 3%). Beləcə CRM-də bank uçotu dəyişmir (balans ödənişi =
 * bank sətri yox, pul yüklənəndə gəlib) və nəsə alınmasa pul itmir — müştərinin balansında qalır.
 * Epoint-in 5 ₼ minimumu: çatmayan hissə 5 ₼-dan azdırsa kartdan 5 ₼ tutulur, artığı balansda qalır (`leftoverCents`).
 */
export type SplitTopUp = {
  /** Kartdan tutulan (balansa yüklənən) */
  topUpCents: number;
  /** Ödənişə balansdan gedən hissə (indiki balans) */
  fromBalanceCents: number;
  /** Ödənişdən sonra balansda qalan (yalnız 5 ₼ minimumuna görə) */
  leftoverCents: number;
};

/** null — qismən ödəniş lazım deyil: balans boşdur (adi kart yolu) və ya ödənişə çatır (balansdan ödə). */
export function splitTopUp(payableCents: number, balanceCents: number): SplitTopUp | null {
  const payable = Math.round(payableCents);
  const balance = Math.round(balanceCents);
  if (!(payable > 0) || !(balance > 0) || balance >= payable) return null;
  const missing = payable - balance;
  const topUpCents = Math.max(missing, EPOINT_MIN_CHARGE_AZN_CENTS);
  return { topUpCents, fromBalanceCents: balance, leftoverCents: topUpCents - missing };
}
