// Saf (DB-siz) — nömrə ilə giriş / qeydiyyat / şifrə bərpası üçün hesab seçimi. Test: npm run test:phoneauth
import { isCrmPlaceholderEmail } from "@/lib/crmAccountEmail";
import { normalizeAzPhone } from "@/lib/abunelik/phoneFormat";

/**
 * Nömrəyə uyğun hesab namizədi. İki mənbə (lib/phoneAccount.ts → findPhoneCandidates):
 *   - `verifiedPhone === e164` — WhatsApp kodu ilə SÜBUT olunmuş bağ;
 *   - köhnə hesablar: `phone` (profildə kodsuz yazılan, sərbəst formatlı) normallaşdırılmış halda === e164.
 *     Belə sətir yalnız `verifiedPhone`-u BOŞ olanda sayılır — başqa nömrəni sübut etmiş hesab bu nömrənin deyil.
 */
export type PhoneAccountCandidate = {
  id: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  disabled: boolean;
  emailVerified: boolean;
  verifiedPhone: string | null;
  role: string;
  lastLoginAt: Date | null;
  createdAt: Date;
};

/** CRM telefon hesabının şifrəsi yoxdur (`pending:<random>`) — giriş üçün "Şifrəni unutdum" ilə təyin olunur. */
export function hasPassword(passwordHash: string): boolean {
  return !passwordHash.startsWith("pending:") && passwordHash.includes(":");
}

/** Namizəd bu nömrəyə aiddirmi (sübut olunmuş bağ və ya bağsız köhnə hesabın profil nömrəsi). */
export function belongsToPhone(c: Pick<PhoneAccountCandidate, "verifiedPhone" | "phone">, e164: string): boolean {
  if (c.verifiedPhone) return c.verifiedPhone === e164;
  return normalizeAzPhone(c.phone)?.e164 === e164;
}

/** Üstünlük sırası: sübut olunmuş bağ → real (CRM olmayan) → təsdiqlənmiş → son giriş → köhnə. */
export function rankPhoneAccounts<T extends PhoneAccountCandidate>(list: T[], e164: string): T[] {
  const ts = (d: Date | null) => (d ? d.getTime() : 0);
  return [...list].sort(
    (a, b) =>
      Number(b.verifiedPhone === e164) - Number(a.verifiedPhone === e164) ||
      Number(!isCrmPlaceholderEmail(b.email)) - Number(!isCrmPlaceholderEmail(a.email)) ||
      Number(b.emailVerified) - Number(a.emailVerified) ||
      ts(b.lastLoginAt) - ts(a.lastLoginAt) ||
      ts(a.createdAt) - ts(b.createdAt),
  );
}

/**
 * Şifrə bərpası / ilk şifrə: kodu nömrəyə göndəririk, şifrəni BU hesaba yazırıq. Bloklanmış hesab seçilmir.
 * Sübut olunmuş bağ olan hesab köhnə (bağsız) hesabdan üstündür; bir qrupda iki real hesab → "ambiguous"
 * (hansının şifrəsini dəyişdiyimiz bəlli deyil).
 */
export function pickResetAccount(
  list: PhoneAccountCandidate[],
  e164: string,
): { status: "found"; account: PhoneAccountCandidate } | { status: "none" } | { status: "ambiguous" } {
  const mine = list.filter((c) => !c.disabled && belongsToPhone(c, e164));
  const pickFrom = (group: PhoneAccountCandidate[]) => {
    const real = group.filter((c) => !isCrmPlaceholderEmail(c.email));
    const pool = real.length > 0 ? real : group;
    if (pool.length === 0) return null;
    if (pool.length > 1 && real.length > 1) return "ambiguous" as const;
    return rankPhoneAccounts(pool, e164)[0];
  };
  const bound = pickFrom(mine.filter((c) => c.verifiedPhone === e164));
  const chosen = bound ?? pickFrom(mine.filter((c) => !c.verifiedPhone));
  if (chosen === "ambiguous") return { status: "ambiguous" };
  return chosen ? { status: "found", account: chosen } : { status: "none" };
}

/**
 * /login "WhatsApp kodu ilə daxil ol" (şifrəsiz): bərpa ilə EYNİ seçim (kod nömrəni sübut edir), amma admin hesabı
 * kodla açılmır — admin yalnız şifrə ilə (lib/abunelik/login.ts da admini nömrə ilə seçmir). Yeni hesab yaranmır.
 */
export function pickCodeLoginAccount(list: PhoneAccountCandidate[], e164: string) {
  return pickResetAccount(
    list.filter((c) => c.role !== "ADMIN"),
    e164,
  );
}

/**
 * Nömrə artıq tamamlanmış real hesaba məxsusdurmu (qeydiyyat / başqa hesaba bağlama bloklanır).
 * CRM telefon hesabı sayılmır — qeydiyyatda o hesab müştəriyə VERİLİR (lib/phoneAccount.ts). Tamamlanmamış köhnə
 * qeydiyyat (`emailVerified: false`) da sayılmır.
 */
export function phoneOwner(
  list: PhoneAccountCandidate[],
  e164: string,
  opts: { exceptUserId?: string; verifiedOnly?: boolean } = {},
): PhoneAccountCandidate | null {
  const owners = list.filter(
    (c) =>
      c.id !== opts.exceptUserId &&
      !c.disabled &&
      c.emailVerified &&
      !isCrmPlaceholderEmail(c.email) &&
      (opts.verifiedOnly ? c.verifiedPhone === e164 : belongsToPhone(c, e164)),
  );
  return rankPhoneAccounts(owners, e164)[0] ?? null;
}

export const PHONE_BOUND_ELSEWHERE =
  "Bu nömrə başqa hesaba bağlıdır. O hesabla daxil ol və ya bizə WhatsApp-da yaz.";

/** Yönləndirmə hədəfi yalnız saytdaxili yol ola bilər ("//evil.com" və tam URL rədd). */
export function safeNextPath(raw: string | null | undefined, fallback = "/"): string {
  const v = String(raw ?? "").trim();
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : fallback;
}
