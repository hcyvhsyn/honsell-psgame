// Saf (client-safe, DB-siz). Profil → Abunəliklərim → kartda "Rəy yaz" (2026-12).
// Müştəri aldığı xidmətə (CRM abunəliyi və ya saytdan alınan abunəlik) rəy yazır → `Testimonial`
// (`userId` + `subscriptionRef`, admin təsdiqinə qədər `isActive: false`) → /admin/testimonials → ana səhifə / /reyler.
// Server: lib/subscriptionReview.ts. Test: `npm run test:subreview`.

import { REVIEW_TEXT_MAX } from "@/lib/reviewTextLimits";

/** WhatsApp `/rey` sihirbazı ilə eyni minimum (20) — "fikrini yaz", esse yox. Ümumi rəy modalı 100 istəyir. */
export const SUBSCRIPTION_REVIEW_MIN = 20;
export const SUBSCRIPTION_REVIEW_MAX = REVIEW_TEXT_MAX;
/** Eyni istifadəçinin eyni anda təsdiq gözləyən rəyləri — moderasiya növbəsini spamdan qoruyur. */
export const SUBSCRIPTION_REVIEW_MAX_PENDING = 5;

// CRM abunəlik ref-ləri (psCustomer lib/portal/customer-subscriptions.ts) + sayt kartı (`site:<Subscription|Transaction id>`).
const REVIEW_REF_RE = /^(slot|fam|si|ni|ps|ss|li|site):[A-Za-z0-9_-]{1,64}$/;

export function parseReviewRef(raw: unknown): string | null {
  const v = typeof raw === "string" ? raw.trim() : "";
  return REVIEW_REF_RE.test(v) ? v : null;
}

export function isSiteReviewRef(ref: string): boolean {
  return ref.startsWith("site:");
}

/** Testimonial.platform — /reyler filtri və admin nişanı üçün kobud kateqoriya. */
export function reviewPlatformOf(category: string | null | undefined, kind?: string | null): string {
  const c = String(category ?? "").toLowerCase();
  if (c === "music") return "MUSIC";
  if (c === "streaming") return "STREAMING";
  if (c === "ps" || kind === "PS") return "PS_PLUS";
  return "GENERAL";
}

/** Hazırlanan (PENDING) abunəliyə rəy yoxdur — müştəri hələ xidməti almayıb. Bitmiş abunəliyə yazmaq olar. */
export function canReviewSubscription(status: string | null | undefined): boolean {
  return status !== "PENDING";
}

export type ReviewInputError = "RATING" | "TOO_SHORT" | "TOO_LONG";

export function validateReviewInput(input: { rating: unknown; text: unknown }):
  | { ok: true; rating: number; text: string }
  | { ok: false; error: ReviewInputError } {
  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: "RATING" };
  const text = typeof input.text === "string" ? input.text.trim().replace(/\n{3,}/g, "\n\n") : "";
  if (text.length < SUBSCRIPTION_REVIEW_MIN) return { ok: false, error: "TOO_SHORT" };
  if (text.length > SUBSCRIPTION_REVIEW_MAX) return { ok: false, error: "TOO_LONG" };
  return { ok: true, rating, text };
}

export const REVIEW_INPUT_ERROR_TEXT: Record<ReviewInputError, string> = {
  RATING: "Ulduz seç (1–5).",
  TOO_SHORT: `Ən azı ${SUBSCRIPTION_REVIEW_MIN} simvol yaz.`,
  TOO_LONG: `Rəy çox uzundur (ən çox ${SUBSCRIPTION_REVIEW_MAX} simvol).`,
};

/**
 * Rəyin altında görünən ad. Hesab adı yoxdursa CRM adı, o da yoxdursa ümumi ad — e-poçtun "@"-dan əvvəlki
 * hissəsi YOX: CRM / telefon hesablarının e-poçtu placeholder-dir (`994501234567@tel.honsell.invalid`),
 * nömrə ana səhifədə görünərdi.
 */
export function reviewerDisplayName(userName: string | null | undefined, crmName?: string | null): string {
  const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  // 6+ rəqəm = nömrə (boşluqlu "+994 50 123 45 67" də) — ad sayılmır.
  const usable = (v: string) => v.length > 0 && (v.match(/\d/g) ?? []).length < 6;
  const name = clean(userName);
  if (usable(name)) return name;
  const crm = clean(crmName);
  if (usable(crm)) return crm;
  return "Honsell müştərisi";
}

/** Kartdakı vəziyyət: təsdiq gözləyir (admin gizlədibsə də — müştəriyə fərq göstərmirik) / dərc olunub. */
export type SubscriptionReviewStatus = "PENDING" | "PUBLISHED";

export type SubscriptionReviewView = {
  ref: string;
  rating: number;
  text: string;
  status: SubscriptionReviewStatus;
  /** "Honsell cavabı" (admin) — varsa kartda rəyin altında görünür. */
  reply: string | null;
};

/** Dərc olunmuş rəy redaktə olunmur (ana səhifədəki mətn admin təsdiqindən keçib); gözləyən — olunur. */
export function canEditReview(status: SubscriptionReviewStatus): boolean {
  return status === "PENDING";
}
