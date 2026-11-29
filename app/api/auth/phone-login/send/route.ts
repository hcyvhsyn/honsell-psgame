import { NextResponse } from "next/server";
import { normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import { canDeliverOtp, hasRecentOtp, issueOtp, OTP_TTL_MINUTES } from "@/lib/abunelik/otp";
import { findPhoneCandidates } from "@/lib/phoneAccount";
import { pickCodeLoginAccount } from "@/lib/phoneAuthShared";
import { getClientIp } from "@/lib/clientInfo";
import { checkCooldown, consumeDistinctRateLimit, consumeRateLimit, rateLimitMessage } from "@/lib/rateLimit";
import { verifyTurnstileToken } from "@/lib/turnstile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RESEND_COOLDOWN_SECONDS = 45;

/**
 * POST /api/auth/phone-login/send { phone, captchaToken?, resend? } — /login "WhatsApp kodu ilə daxil ol" (şifrəsiz).
 * Kod (`PhoneOtp`, LOGIN) yalnız nömrəyə uyğun MÖVCUD hesab varsa gedir (`pickCodeLoginAccount` — bərpa ilə eyni
 * seçim, admin istisna; CRM telefon hesabları daxil). Cavab hesab olub-olmamasından asılı deyil (enumeration,
 * təsadüfi nömrəyə spam yoxdur). `resend: true` captcha-sız yalnız bu IP-dən son 15 dəqiqədə kod getmişsə.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as
    | { phone?: string; captchaToken?: string; resend?: boolean }
    | null;
  const phone = normalizeAzPhone(body?.phone);
  if (!phone) {
    return NextResponse.json({ error: "WhatsApp nömrəsini düzgün yaz (məs. 050 123 45 67)." }, { status: 400 });
  }
  const ip = getClientIp(req);
  const ipKey = ip === "unknown" ? null : ip;

  const isResend = body?.resend === true && (await hasRecentOtp(phone.e164, "LOGIN", ipKey));
  if (!isResend) {
    const captcha = await verifyTurnstileToken(body?.captchaToken, ip);
    if (!captcha.ok) {
      return NextResponse.json({ error: "Captcha doğrulaması alınmadı. Səhifəni yenilə və yenidən sına." }, { status: 400 });
    }
  }

  const cooldown = await checkCooldown({ key: `login-otp:${phone.e164}`, cooldownSeconds: RESEND_COOLDOWN_SECONDS });
  if (!cooldown.ok) {
    return NextResponse.json(
      { error: `Yeni kod üçün ${cooldown.retryAfterSeconds} saniyə gözlə.`, retryAfterSeconds: cooldown.retryAfterSeconds },
      { status: 429 },
    );
  }
  const perIp = await consumeDistinctRateLimit({
    key: `login-otp:ip:${ip}`,
    scope: "login-otp",
    identifier: phone.e164,
    windowSeconds: 60 * 60,
    maxDistinct: 5,
  });
  if (!perIp.ok) {
    return NextResponse.json({ error: rateLimitMessage(perIp.retryAfterMinutes, perIp.retryAfterSeconds) }, { status: 429 });
  }
  const perPhone = await consumeRateLimit({
    key: `login-otp:phone:${phone.e164}`,
    scope: "login-otp",
    windowSeconds: 24 * 60 * 60,
    max: 8,
  });
  if (!perPhone.ok) {
    return NextResponse.json({ error: rateLimitMessage(perPhone.retryAfterMinutes, perPhone.retryAfterSeconds) }, { status: 429 });
  }

  const generic = NextResponse.json({
    ok: true,
    expiresInMinutes: OTP_TTL_MINUTES,
    resendInSeconds: RESEND_COOLDOWN_SECONDS,
  });
  const lookup = pickCodeLoginAccount(await findPhoneCandidates(phone), phone.e164);
  if (lookup.status === "ambiguous") {
    return NextResponse.json(
      { error: "Bu nömrə ilə birdən çox hesab var. Şifrə ilə və ya e-poçtla daxil ol." },
      { status: 409 },
    );
  }
  if (lookup.status === "none") return generic;

  if (!canDeliverOtp()) {
    return NextResponse.json({ error: "WhatsApp kodu hazırda göndərilə bilmir. Şifrə ilə daxil ol." }, { status: 503 });
  }
  const sent = await issueOtp(phone.e164, ipKey, "LOGIN");
  if (!sent.ok) {
    console.error("[phone-login/send] WhatsApp", sent.error);
    return NextResponse.json(
      { error: "Kod göndərilmədi. Nömrənin WhatsApp-da olduğunu yoxla və yenidən cəhd et." },
      { status: 502 },
    );
  }
  return generic;
}
