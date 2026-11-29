import { NextResponse } from "next/server";
import { getClientIp, ensureDeviceId, readDeviceId } from "@/lib/clientInfo";
import {
  checkCooldown,
  consumeDistinctRateLimit,
  consumeRateLimit,
  rateLimitMessage,
} from "@/lib/rateLimit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { canDeliverOtp, hasRecentOtp, issueOtp, OTP_TTL_MINUTES } from "@/lib/abunelik/otp";
import { findPhoneCandidates } from "@/lib/phoneAccount";
import { phoneOwner } from "@/lib/phoneAuthShared";
import { PHONE_TAKEN_MESSAGE, readRegistration } from "@/lib/registration";

export const runtime = "nodejs";

const RESEND_COOLDOWN_SECONDS = 45;

/**
 * POST /api/auth/register — qeydiyyatın 1-ci mərhələsi (2026-11: e-poçtsuz, WhatsApp nömrəsi məcburi).
 * { name, phone, password, heardAboutSource, referralCode?, captchaToken, resend? }
 *
 * Formanı yoxlayır və nömrəyə WhatsApp kodu (`PhoneOtp`, SIGNUP) göndərir. Hesab burada YARANMIR — 2-ci mərhələ
 * `/api/auth/register/verify` kodla birlikdə formanı yenidən göndərir. `resend: true` captcha-sız yalnız bu IP-dən
 * bu nömrəyə son 15 dəqiqədə kod getmişsə işləyir.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = await readRegistration(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { phone } = parsed.data;

    const ip = getClientIp(req);
    const ipKey = ip === "unknown" ? null : ip;
    const deviceId = await readDeviceId();

    // ── Captcha (Turnstile) — "yenidən göndər" istisnadır (token birdəfəlikdir) ─────────
    const isResend = body.resend === true && (await hasRecentOtp(phone.e164, "SIGNUP", ipKey));
    if (!isResend) {
      const captcha = await verifyTurnstileToken(
        typeof body.captchaToken === "string" ? body.captchaToken : "",
        ip,
      );
      if (!captcha.ok) {
        return NextResponse.json(
          { error: "Captcha doğrulaması alınmadı. Səhifəni yenilə və yenidən sına." },
          { status: 400 },
        );
      }
    }

    // ── Nömrə artıq tamamlanmış hesaba məxsusdur? (CRM telefon hesabı sayılmır — təsdiqdə müştəriyə verilir) ──
    if (phoneOwner(await findPhoneCandidates(phone), phone.e164)) {
      return NextResponse.json({ error: PHONE_TAKEN_MESSAGE, accountExists: true }, { status: 409 });
    }

    if (!canDeliverOtp()) {
      return NextResponse.json(
        { error: "WhatsApp kodu hazırda göndərilə bilmir. Bir az sonra yenidən cəhd et." },
        { status: 503 },
      );
    }

    // ── Rate limits ─────────────────────────────────────────────────────────────
    const cooldown = await checkCooldown({ key: `register-otp:${phone.e164}`, cooldownSeconds: RESEND_COOLDOWN_SECONDS });
    if (!cooldown.ok) {
      return NextResponse.json(
        { error: `Yeni kod üçün ${cooldown.retryAfterSeconds} saniyə gözlə.`, retryAfterSeconds: cooldown.retryAfterSeconds },
        { status: 429 },
      );
    }
    const limits = [
      // IP + 5 dəq ərzində max 2 fərqli nömrə
      () => consumeDistinctRateLimit({ key: `register:ip:${ip}`, scope: "register", identifier: phone.e164, windowSeconds: 300, maxDistinct: 2 }),
      // Eyni cihaz + 5 dəq ərzində max 2 fərqli nömrə
      ...(deviceId !== "anon"
        ? [() => consumeDistinctRateLimit({ key: `register:device:${deviceId}`, scope: "register", identifier: phone.e164, windowSeconds: 300, maxDistinct: 2 })]
        : []),
      // IP + saatda max 8 kod (yenidən göndərmə daxil)
      () => consumeRateLimit({ key: `register:ip-hourly:${ip}`, scope: "register", windowSeconds: 3600, max: 8 }),
      // Nömrə + 24 saatda max 5 kod
      () => consumeRateLimit({ key: `register:phone:${phone.e164}`, scope: "register", windowSeconds: 86400, max: 5 }),
    ];
    for (const check of limits) {
      const r = await check();
      if (!r.ok) {
        return NextResponse.json({ error: rateLimitMessage(r.retryAfterMinutes, r.retryAfterSeconds) }, { status: 429 });
      }
    }

    const sent = await issueOtp(phone.e164, ipKey, "SIGNUP");
    if (!sent.ok) {
      console.error("[register] WhatsApp kodu göndərilmədi:", sent.error);
      return NextResponse.json(
        { error: "WhatsApp təsdiq kodu göndərilə bilmədi. Nömrənin WhatsApp-da olduğunu yoxla və yenidən cəhd et." },
        { status: 502 },
      );
    }

    const res = NextResponse.json({
      ok: true,
      phone: phone.e164,
      expiresInMinutes: OTP_TTL_MINUTES,
      resendInSeconds: RESEND_COOLDOWN_SECONDS,
    });
    await ensureDeviceId(res); // yeni gələnlər üçün cihaz cookie-si təyin et
    return res;
  } catch (err) {
    console.error("[register] error:", err);
    return NextResponse.json({ error: "Server xətası. Bir az sonra yenidən cəhd et." }, { status: 500 });
  }
}
