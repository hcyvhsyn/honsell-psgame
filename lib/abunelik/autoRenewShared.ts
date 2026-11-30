import { cartServiceFeeCents } from "@/lib/cartServiceFee";

/**
 * CRM abunəliyinin balansdan avtomatik uzadılması — SAF qaydalar (client-safe; cron `lib/abunelik/autoRenew.ts`,
 * profil kartı və testlər eyni funksiyaları işlədir).
 *
 * Bitməyə 4 gün qalmış cəhd başlayır: CRM-in ilk ödəniş xatırlatması 3 gün qalmış gedir — balans çatırsa abunəlik
 * ondan əvvəl uzanır və müştəriyə "ödə" mesajı getmir. Balans çatmırsa hər gün yenidən yoxlanır (bitəndən sonra
 * da 3 gün) — müştəri balansı artıran kimi uzanır. Uzatma köhnə bitmə tarixinin üstünə gəlir, gün itmir.
 */
export const AUTO_RENEW_DAYS_BEFORE = 4;
export const AUTO_RENEW_GRACE_DAYS = 3;

/** Balansdan tutulan: CRM qiyməti + 3% xidmət haqqı (Epoint 5 ₼ minimumu balansa aid deyil). */
export function walletRenewalCharge(priceAzn: number): { priceCents: number; serviceFeeCents: number; chargeCents: number } {
  const priceCents = Math.round(priceAzn * 100);
  const serviceFeeCents = cartServiceFeeCents(priceCents);
  return { priceCents, serviceFeeCents, chargeCents: priceCents + serviceFeeCents };
}

export type AutoRenewError =
  | "BALANCE"
  | "NOT_RENEWABLE"
  | "PRICE"
  | "CRM"
  /** Kart seçilib, amma aktiv kart yoxdur (silinib / bank rədd edib / qeydiyyat bitib). */
  | "CARD"
  /** Bank kartı qəti rədd etdi — kart söndürüldü, yeni kart lazımdır. */
  | "CARD_DECLINED"
  /** Kartdan ödəniş alınmadı (balans, limit…) — növbəti gün yenidən cəhd. */
  | "CARD_FAILED"
  /** Kart ödənişinin nəticəsi hələ gəlməyib — yeni cəhd edilmir. */
  | "CARD_PENDING"
  /** CRM qiyməti razılıq verilən məbləğdən bahadır — yenidən təsdiq lazımdır. */
  | "PRICE_UP";

export type AutoRenewSource = "WALLET" | "CARD";

/** Profilə gedən vəziyyət (GET /api/abunelik/subscriptions → `autoRenew[ref]`). */
export type AutoRenewState = {
  enabled: boolean;
  months: number;
  lastError: AutoRenewError | null;
  lastAttemptAt: string | null;
  /** Köhnə sətirlərdə yoxdur → WALLET. */
  source?: AutoRenewSource;
  /** CARD: SavedCard.id (Epoint card_id brauzerə getmir). */
  cardId?: string | null;
  /** CARD: razılıq verilən məbləğ (qəpik). */
  approvedChargeCents?: number | null;
  /** CARD: bu dövr üçün "kartdan tutulacaq" xəbərdarlığı göndərilib. */
  noticeSentAt?: string | null;
};

export const AUTO_RENEW_ERROR_NOTE: Record<AutoRenewError, string> = {
  BALANCE: "Son cəhddə balans çatmadı — balansı artır, növbəti gün avtomatik uzanacaq.",
  NOT_RENEWABLE: "Bu abunəlik hazırda avtomatik uzana bilmir — bizə WhatsApp-da yaz.",
  PRICE: "Seçdiyin müddət artıq yoxdur — başqa müddət seç.",
  CRM: "Son cəhd alınmadı, yenidən yoxlanılacaq.",
  CARD: "Seçilmiş kart artıq aktiv deyil — yeni kart əlavə et və ya balansı seç.",
  CARD_DECLINED: "Bank kartı rədd etdi və kart söndürüldü — yeni kart əlavə et və ya «Uzat» ilə ödə.",
  CARD_FAILED: "Son cəhddə kartdan ödəniş alınmadı — növbəti gün yenidən cəhd olunacaq.",
  CARD_PENDING: "Son kart ödənişinin nəticəsi gözlənilir — təsdiqlənənə qədər yeni cəhd edilmir.",
  PRICE_UP: "Qiymət razılaşdığın məbləğdən baha olub — kartdan tutulmadı. Yeni məbləği təsdiqlə.",
};

type DueItem = {
  status: string;
  endDate: string | null;
  daysLeft: number | null;
  renewal: { options: { months: number }[] } | null;
  blockedReason: string | null;
};

/**
 * Bu gün uzadılmalıdırmı?
 *   DUE     — pəncərədədir, uzat
 *   WAIT    — hələ tezdir və ya bitib çoxdan keçib
 *   DONE    — bu bitmə tarixi üçün artıq uzadılıb (CRM hələ köhnə tarixi göstərir — async növlər)
 *   BLOCKED — CRM yeniləməyə icazə vermir (açıq yeniləmə, qiymət yoxdur, hazırlanır…)
 */
export function autoRenewDecision(item: DueItem, renewedForEnd: string | null): "DUE" | "WAIT" | "DONE" | "BLOCKED" {
  if (item.status === "PENDING" || !item.endDate || item.daysLeft == null) return "WAIT";
  if (renewedForEnd && renewedForEnd === item.endDate) return "DONE";
  if (item.daysLeft > AUTO_RENEW_DAYS_BEFORE || item.daysLeft < -AUTO_RENEW_GRACE_DAYS) return "WAIT";
  if (item.blockedReason || !item.renewal || item.renewal.options.length === 0) return "BLOCKED";
  return "DUE";
}

/** Seçilmiş müddət CRM-də yoxdursa (qiymət cədvəli dəyişib) ən qısa mövcud müddət. */
export function pickAutoRenewMonths(options: { months: number }[], months: number): number | null {
  if (options.some((o) => o.months === months)) return months;
  const sorted = [...options].sort((a, b) => a.months - b.months);
  return sorted[0]?.months ?? null;
}
