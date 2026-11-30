// Saf (DB-siz, client-safe) — yadda saxlanmış kartla avtomatik uzatmanın qaydaları və müştəriyə göstərilən
// razılıq mətnləri. Server: lib/savedCards/server.ts, kartdan tutma: lib/abunelik/cardCharge.ts,
// şərtlər səhifəsi: /avtomatik-odenis-sertleri. Test: `npm run test:crmrenewal`.
//
// Hüquqi çərçivə (kart sxemlərinin "stored credential" qaydaları + istehlakçı hüquqları):
//   • kartı saxlamağa və HƏR abunəlik üçün avtomatik tutmağa AYRI, açıq razılıq (checkbox, əvvəlcədən işarəsiz);
//   • razılıqda məbləğ, müddət, tutma vaxtı və ləğv yolu yazılır; razılıq anı + mətn versiyası + IP saxlanılır;
//   • hər tutmadan əvvəl xəbərdarlıq, sonra qəbz, uğursuzluqda bildiriş;
//   • qiymət razılaşdırılandan baha olsa tutulmur — yenidən razılıq lazımdır;
//   • bank "kart sahibinin istəyi ilə" / "kart bloklanıb" kimi qəti rədd edəndə kart bir daha işlədilmir.
// ⚠️ Mətni ciddi dəyişəndə versiyanı artır — köhnə razılıqlar köhnə versiya ilə qalır.

import { AUTO_RENEW_DAYS_BEFORE, AUTO_RENEW_GRACE_DAYS } from "@/lib/abunelik/autoRenewShared";

export const SAVED_CARD_CONSENT_VERSION = "card-2026-11-30";
export const AUTO_CHARGE_CONSENT_VERSION = "autocharge-2026-11-30";

export const AUTO_PAYMENT_TERMS_PATH = "/avtomatik-odenis-sertleri";

/** Kartdan tutmadan bu qədər gün əvvəl (bitmə tarixinə görə) WhatsApp xəbərdarlığı gedir. */
export const CARD_NOTICE_DAYS_BEFORE = AUTO_RENEW_DAYS_BEFORE + 3;
/** Xəbərdarlıqdan ən azı bu qədər saat sonra tutulur (gec açılan avtomatik uzatmada da — cron gündəlikdir). */
export const CARD_NOTICE_MIN_HOURS = 20;
/** Bir hesabda eyni anda aktiv kart sayı. */
export const MAX_ACTIVE_CARDS = 3;

export type SavedCardStatus = "PENDING" | "ACTIVE" | "FAILED" | "DECLINED" | "REMOVED";

/** Brauzerə gedən kart görünüşü — Epoint `card_id` GETMİR (yalnız serverdə işlənir). */
export type SavedCardView = {
  id: string;
  label: string;
  cardName: string | null;
  status: SavedCardStatus;
  recurExp: string | null;
};

/** "123456******1234" → "•••• 1234". */
export function cardLabel(mask: string | null | undefined): string {
  const digits = String(mask ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : "Kart";
}

const AZ_MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avqust", "sentyabr", "oktyabr", "noyabr", "dekabr"];

/** "2026-12-12" / ISO → "12 dekabr" (il cari ildən fərqlidirsə "12 dekabr 2027"). */
export function fmtAzDate(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return "—";
  const base = `${d.getUTCDate()} ${AZ_MONTHS[d.getUTCMonth()]}`;
  return d.getUTCFullYear() === now.getUTCFullYear() ? base : `${base} ${d.getUTCFullYear()}`;
}

export const fmtAzn = (cents: number) => `${(cents / 100).toFixed(2)} ₼`;

/**
 * Kartı yadda saxlama razılığı (kart əlavə edəndə checkbox). Burada pul tutulmur — avtomatik tutma hər abunəlik
 * üçün ayrıca razılıqla açılır (`autoChargeConsentText`).
 */
export const SAVED_CARD_CONSENT_TEXT =
  "Kartımın Epoint ödəniş sistemində yadda saxlanmasına razıyam. Kart nömrəsi, CVV və son istifadə tarixi " +
  "Honsell-də saxlanılmır. Kartdan yalnız ayrıca razılıq verdiyim abunəliklər üçün pul tutula bilər; kartı " +
  "istənilən vaxt profildən silə bilərəm.";

/** Hər abunəlik üçün avtomatik tutma razılığı — məbləğ, müddət, vaxt, xəbərdarlıq və ləğv yolu. */
export function autoChargeConsentText(p: { title: string; months: number; chargeCents: number; card: string }): string {
  return (
    `«${p.title}» abunəliyim hər dəfə bitməyə ${AUTO_RENEW_DAYS_BEFORE} gün qalmış ${p.months} ay uzadılsın və ` +
    `${p.card} kartımdan ${fmtAzn(p.chargeCents)} (3% xidmət haqqı daxil) avtomatik tutulsun. Hər tutmadan ən azı ` +
    `1 gün əvvəl WhatsApp-da xəbərdarlıq alacağam. Qiymət bundan baha olsa razılığım olmadan tutulmayacaq. ` +
    `Avtomatik uzatmanı istənilən vaxt Abunəliklərim səhifəsindən söndürə bilərəm.`
  );
}

/**
 * Bu gün kartla nə edilməlidir?
 *   NOTICE — xəbərdarlıq göndər (bu bitmə dövrü üçün hələ getməyib), bu gün TUTMA
 *   CHARGE — tut (xəbərdarlıq bu dövr üçün ≥ CARD_NOTICE_MIN_HOURS əvvəl gedib və uzatma vaxtıdır)
 *   WAIT   — heç nə
 * `due` = `autoRenewDecision(...) === "DUE"` (bitməyə ≤4 gün / bitəndən ≤3 gün, CRM yeniləməyə icazə verir).
 */
export function cardChargeStep(p: {
  daysLeft: number | null;
  endDate: string | null;
  renewable: boolean;
  due: boolean;
  noticeForEnd: string | null;
  noticeSentAt: Date | null;
  now?: Date;
}): "NOTICE" | "CHARGE" | "WAIT" {
  if (!p.endDate || p.daysLeft == null || !p.renewable) return "WAIT";
  if (p.daysLeft > CARD_NOTICE_DAYS_BEFORE || p.daysLeft < -AUTO_RENEW_GRACE_DAYS) return "WAIT";
  if (p.noticeForEnd !== p.endDate || !p.noticeSentAt) return "NOTICE";
  if (!p.due) return "WAIT";
  const now = (p.now ?? new Date()).getTime();
  if (now - p.noticeSentAt.getTime() < CARD_NOTICE_MIN_HOURS * 60 * 60 * 1000) return "WAIT";
  return "CHARGE";
}

/**
 * Bank / Epoint rədd kodu (developer.epoint.az → Bank Response Codes):
 *   HARD     — kart bir daha işlədilmir (vaxtı bitib, bloklanıb, oğurlanıb, kart sahibi dayandırıb, kart tapılmadı).
 *              Kart sxemləri qəti rəddən sonra təkrar cəhdi qadağan edir.
 *   MERCHANT — bizim tərəfin problemi (tacir / terminal / məbləğ) — kart günahsızdır, admin baxmalıdır.
 *   SOFT     — keçici (balans çatmır, limit, bank cavab vermir) — növbəti gün yenidən cəhd olunur.
 */
const HARD_CODES = new Set([
  "101", "102", "104", "106", "111", "115", "118", "119", "122", "124", "125", "129", "180",
  "200", "201", "202", "203", "204", "205", "206", "207", "208", "209", "210",
]);
const MERCHANT_CODES = new Set(["109", "110", "113", "120"]);

export function classifyCardDecline(code: unknown, message: unknown): "HARD" | "MERCHANT" | "SOFT" {
  const c = String(code ?? "").trim();
  if (HARD_CODES.has(c)) return "HARD";
  if (MERCHANT_CODES.has(c)) return "MERCHANT";
  const m = String(message ?? "").toLowerCase();
  if (/card not found|kart tap[iı]lmad|card.*(expired|blocked)|not active/.test(m)) return "HARD";
  if (/pre-?auth|not enabled|not available for your|merchant/.test(m)) return "MERCHANT";
  return "SOFT";
}

/** Müştəriyə rəddin səbəbi (WhatsApp + profil). */
export function declineReasonAz(code: unknown): string {
  const c = String(code ?? "").trim();
  if (c === "116") return "kartda kifayət qədər vəsait yoxdur";
  if (c === "121" || c === "123") return "kartın limiti aşılıb";
  if (c === "101" || c === "201") return "kartın müddəti bitib";
  if (c === "180") return "kart sahibinin istəyi ilə dayandırılıb";
  if (HARD_CODES.has(c)) return "bank kartı rədd etdi";
  return "bank ödənişi qəbul etmədi";
}
