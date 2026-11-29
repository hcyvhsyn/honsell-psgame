import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { isWasenderConfigured, sendWasenderText } from "@/lib/wasender";

/**
 * WhatsApp kodu (`PhoneOtp`) — nömrə SAHİBLİYİNİN sübutu. Kod `crypto.randomInt` ilə, DB-də yalnız HMAC hash
 * (açıq kod yoxdur), müqayisə sabit vaxtlı. 10 dəqiqə, 5 cəhd. Lokal dev: ABUNELIK_OTP_DEV_ECHO=1 → kod log-a yazılır.
 *
 * Məqsədlər (`purpose`) bir-birinin kodunu qəbul etmir:
 *   ABUNELIK — /abunelik telefonla giriş və profil → abunəliklər nömrə təsdiqi;
 *   SIGNUP   — saytda qeydiyyat (2026-11: qeydiyyat nömrə ilədir, e-poçt yoxdur);
 *   RESET    — "Şifrəni unutdum" (WhatsApp kanalı);
 *   LOGIN    — /login "WhatsApp kodu ilə daxil ol" (şifrəsiz, yalnız mövcud hesaba — app/api/auth/phone-login);
 *   VERIFY   — daxil olmuş istifadəçinin məcburi nömrə təsdiqi (/nomre-tesdiqi).
 *
 * ⚠️ `User.otpCode` (köhnə e-poçt qeydiyyatı / e-poçtla bərpa) nömrə sübutu DEYİL — o kod e-poçta da gedə bilir.
 * Nömrəni `verifiedPhone`-a yalnız bu modulun kodu ilə yaz.
 */
export const OTP_PURPOSE = "ABUNELIK";
export type OtpPurpose = "ABUNELIK" | "SIGNUP" | "RESET" | "VERIFY" | "LOGIN";
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;

function otpSecret(): string {
  return (
    process.env.ABUNELIK_COOKIE_SECRET?.trim() ||
    crypto.createHash("sha256").update(`abunelik-otp|${process.env.DATABASE_URL ?? ""}`).digest("hex")
  );
}

export function hashOtp(phoneE164: string, code: string): string {
  return crypto.createHmac("sha256", otpSecret()).update(`${phoneE164}|${code}`).digest("hex");
}

export function otpMatches(phoneE164: string, code: string, storedHash: string): boolean {
  const a = Buffer.from(hashOtp(phoneE164, code));
  const b = Buffer.from(storedHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function generateCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

function devEcho(): boolean {
  return process.env.ABUNELIK_OTP_DEV_ECHO === "1" && process.env.NODE_ENV !== "production";
}

export function canDeliverOtp(): boolean {
  if (devEcho()) return true;
  return process.env.WHATSAPP_PROVIDER?.trim().toLowerCase() === "wasender" && isWasenderConfigured();
}

const OTP_TITLE: Record<OtpPurpose, string> = {
  ABUNELIK: "Honsell abunəliklər giriş kodunuz",
  SIGNUP: "Honsell qeydiyyat kodun",
  RESET: "Honsell şifrə bərpa kodun",
  VERIFY: "Honsell nömrə təsdiq kodun",
  LOGIN: "Honsell giriş kodun",
};

export async function issueOtp(
  phoneE164: string,
  ip: string | null,
  purpose: OtpPurpose = OTP_PURPOSE,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = generateCode();
  await prisma.phoneOtp.create({
    data: {
      phoneE164,
      purpose,
      codeHash: hashOtp(phoneE164, code),
      expiresAt: new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000),
      ip,
    },
  });
  const text = [
    `${OTP_TITLE[purpose]}: *${code}*`,
    ``,
    `Kod ${OTP_TTL_MINUTES} dəqiqə etibarlıdır. Bu kodu heç kimlə paylaşma.`,
  ].join("\n");
  if (devEcho()) {
    console.log(`[otp:${purpose}] ${phoneE164} → ${code}`);
    return { ok: true };
  }
  const res = await sendWasenderText({ to: phoneE164, text });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

/**
 * Kodu yoxlayır və (doğrudursa) bir dəfəlik istifadə olunmuş kimi bağlayır. Hər cəhd sayılır; 5 yanlışdan sonra
 * kod yanır. Uğurda nömrə SÜBUT olunub sayılır.
 */
export async function consumeOtp(
  phoneE164: string,
  purpose: OtpPurpose,
  rawCode: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = String(rawCode ?? "").replace(/\D/g, "");
  if (code.length !== 6) return { ok: false, error: "6 rəqəmli kodu yaz." };
  const otp = await prisma.phoneOtp.findFirst({
    where: {
      phoneE164,
      purpose,
      consumedAt: null,
      expiresAt: { gt: new Date() },
      attempts: { lt: OTP_MAX_ATTEMPTS },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!otp) return { ok: false, error: "Kod yanlışdır və ya vaxtı bitib. Yeni kod istə." };
  const bumped = await prisma.phoneOtp.updateMany({
    where: { id: otp.id, consumedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (bumped.count !== 1) return { ok: false, error: "Çox sayda cəhd. Yeni kod istə." };
  if (!otpMatches(phoneE164, code, otp.codeHash)) {
    const left = OTP_MAX_ATTEMPTS - (otp.attempts + 1);
    return { ok: false, error: left > 0 ? `Kod yanlışdır. ${left} cəhd qaldı.` : "Çox sayda yanlış cəhd. Yeni kod istə." };
  }
  const consumed = await prisma.phoneOtp.updateMany({
    where: { id: otp.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  if (consumed.count !== 1) return { ok: false, error: "Kod artıq istifadə olunub. Yeni kod istə." };
  return { ok: true };
}

/**
 * Bu IP-dən bu nömrəyə son `minutes` dəqiqədə eyni məqsədlə kod göndərilibmi — "kodu yenidən göndər" captcha-sız
 * işləsin deyə (Turnstile tokeni birdəfəlikdir, kod mərhələsində widget yoxdur). Yeni nömrəyə captcha-sız kod getmir.
 */
export async function hasRecentOtp(phoneE164: string, purpose: OtpPurpose, ip: string | null, minutes = 15) {
  if (!ip) return false;
  const row = await prisma.phoneOtp.findFirst({
    where: { phoneE164, purpose, ip, createdAt: { gt: new Date(Date.now() - minutes * 60 * 1000) } },
    select: { id: true },
  });
  return !!row;
}
