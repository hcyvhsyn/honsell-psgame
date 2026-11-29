import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateOtpCode, OTP_TTL_MINUTES } from "@/lib/resend";
import { deliverResetPasswordOtp } from "@/lib/otpDelivery";
import {
  findUserByIdentifier,
  identifierKey,
  readIdentifier,
} from "@/lib/authIdentifier";
import { getClientIp } from "@/lib/clientInfo";
import {
  checkCooldown,
  consumeDistinctRateLimit,
  consumeRateLimit,
  rateLimitMessage,
} from "@/lib/rateLimit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import { canDeliverOtp, hasRecentOtp, issueOtp, OTP_TTL_MINUTES as PHONE_OTP_TTL_MINUTES } from "@/lib/abunelik/otp";
import { findPhoneCandidates } from "@/lib/phoneAccount";
import { pickResetAccount } from "@/lib/phoneAuthShared";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const captchaToken = typeof body.captchaToken === "string" ? body.captchaToken : "";

  // WhatsApp kanalı (2026-11 əsas yol) — kod `PhoneOtp` (RESET) ilə yazılan nömrəyə gedir, nömrə sübutu sayılır.
  if (body.channel === "whatsapp") return forgotByPhone(req, body);

  // Müştəri kanalı özü seçir: e-poçt (email) və ya WhatsApp (phone).
  const id = readIdentifier(body);
  if (!id.ok) {
    return NextResponse.json({ error: id.error }, { status: 400 });
  }
  const key = identifierKey(id);

  const ip = getClientIp(req);

  // ── Captcha ────────────────────────────────────────────────────────────────
  const captcha = await verifyTurnstileToken(captchaToken, ip);
  if (!captcha.ok) {
    return NextResponse.json(
      { error: "Captcha doğrulaması alınmadı. Səhifəni yenilə və yenidən sına." },
      { status: 400 }
    );
  }

  // ── IP + dəqiqədə max 5 fərqli identifikator ───────────────────────────────
  const ipDistinct = await consumeDistinctRateLimit({
    key: `forgot-password:ip:${ip}`,
    scope: "forgot-password",
    identifier: key,
    windowSeconds: 60,
    maxDistinct: 5,
  });
  if (!ipDistinct.ok) {
    return NextResponse.json(
      { error: rateLimitMessage(ipDistinct.retryAfterMinutes, ipDistinct.retryAfterSeconds) },
      { status: 429 }
    );
  }

  // ── İdentifikator + saatda max 3 dəfə ──────────────────────────────────────
  const perIdentifier = await consumeRateLimit({
    key: `forgot-password:id:${key}`,
    scope: "forgot-password",
    windowSeconds: 3600,
    max: 3,
  });
  if (!perIdentifier.ok) {
    return NextResponse.json(
      {
        error: rateLimitMessage(
          perIdentifier.retryAfterMinutes,
          perIdentifier.retryAfterSeconds
        ),
      },
      { status: 429 }
    );
  }

  const lookup = await findUserByIdentifier(id);

  // Bir nömrəyə iki hesab bağlıdırsa hansını sıfırladığımız məlum deyil — kod
  // göndərmək yanlış hesabı riskə salır, ona görə e-poçta yönləndiririk.
  if (lookup.status === "ambiguous") {
    return NextResponse.json(
      {
        error:
          "Bu nömrə ilə birdən çox hesab tapıldı. Zəhmət olmasa e-poçt ilə davam et.",
      },
      { status: 409 }
    );
  }

  // Account enumeration qarşısı — hesab olub-olmamasına baxmayaraq eyni cavab.
  if (lookup.status === "none") {
    return NextResponse.json({
      ok: true,
      channel: id.channel,
      expiresInMinutes: OTP_TTL_MINUTES,
    });
  }

  const user = lookup.user;
  const otpCode = generateOtpCode();
  const otpExpiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      otpCode,
      otpExpiresAt,
      otpAttempts: 0,
      otpLockedUntil: null,
    },
  });

  try {
    await deliverResetPasswordOtp({
      email: user.email,
      // Kod HƏMİŞƏ hesabda qeydli nömrəyə gedir, formadan gələn xam mətnə yox.
      phone: user.phone,
      userName: user.name ?? user.email.split("@")[0],
      code: otpCode,
      channel: id.channel,
    });
  } catch (err) {
    // Seçilmiş kanal işləmirsə səssizcə digərinə keçmirik — istifadəçi kodu
    // gözlədiyi yerdə axtarsın deyə səhvi açıq bildiririk.
    const message =
      err instanceof Error ? err.message : "Kod göndərilə bilmədi. Yenidən sına.";
    return NextResponse.json({ error: message }, { status: 502 });
  }

  return NextResponse.json({
    ok: true,
    channel: id.channel,
    expiresInMinutes: OTP_TTL_MINUTES,
  });
}

/**
 * "Şifrəni unutdum" — WhatsApp. Hesab nömrəyə görə seçilir (lib/phoneAuthShared.ts → pickResetAccount: sübut
 * olunmuş bağ, yoxdursa bağsız köhnə hesabın profil nömrəsi; CRM telefon hesabı da — ona ilk şifrə belə təyin olunur).
 * Kod HƏMİŞƏ yazılan nömrəyə gedir və həmin nömrə ilə seçilmiş hesab üçün etibarlıdır. Hesab olub-olmamasından asılı
 * olmayaraq cavab eynidir (enumeration). `resend: true` captcha-sız yalnız bu IP-dən son 15 dəqiqədə kod getmişsə.
 */
async function forgotByPhone(req: Request, body: Record<string, unknown>) {
  const phone = normalizeAzPhone(typeof body.phone === "string" ? body.phone : "");
  if (!phone) {
    return NextResponse.json({ error: "WhatsApp nömrəsini düzgün yaz (məs. 050 123 45 67)." }, { status: 400 });
  }
  const ip = getClientIp(req);
  const ipKey = ip === "unknown" ? null : ip;

  const isResend = body.resend === true && (await hasRecentOtp(phone.e164, "RESET", ipKey));
  if (!isResend) {
    const captcha = await verifyTurnstileToken(typeof body.captchaToken === "string" ? body.captchaToken : "", ip);
    if (!captcha.ok) {
      return NextResponse.json(
        { error: "Captcha doğrulaması alınmadı. Səhifəni yenilə və yenidən sına." },
        { status: 400 },
      );
    }
  }

  const ipDistinct = await consumeDistinctRateLimit({
    key: `forgot-password:ip:${ip}`,
    scope: "forgot-password",
    identifier: phone.e164,
    windowSeconds: 60,
    maxDistinct: 5,
  });
  if (!ipDistinct.ok) {
    return NextResponse.json(
      { error: rateLimitMessage(ipDistinct.retryAfterMinutes, ipDistinct.retryAfterSeconds) },
      { status: 429 },
    );
  }
  const cooldown = await checkCooldown({ key: `reset-otp:${phone.e164}`, cooldownSeconds: 45 });
  if (!cooldown.ok) {
    return NextResponse.json(
      { error: `Yeni kod üçün ${cooldown.retryAfterSeconds} saniyə gözlə.`, retryAfterSeconds: cooldown.retryAfterSeconds },
      { status: 429 },
    );
  }
  const perPhone = await consumeRateLimit({
    key: `forgot-password:id:${phone.e164}`,
    scope: "forgot-password",
    windowSeconds: 3600,
    max: 4,
  });
  if (!perPhone.ok) {
    return NextResponse.json(
      { error: rateLimitMessage(perPhone.retryAfterMinutes, perPhone.retryAfterSeconds) },
      { status: 429 },
    );
  }

  const generic = NextResponse.json({ ok: true, channel: "whatsapp", expiresInMinutes: PHONE_OTP_TTL_MINUTES });
  const lookup = pickResetAccount(await findPhoneCandidates(phone), phone.e164);
  if (lookup.status === "ambiguous") {
    return NextResponse.json(
      { error: "Bu nömrə ilə birdən çox hesab var. E-poçtla bərpa et və ya bizə WhatsApp-da yaz." },
      { status: 409 },
    );
  }
  if (lookup.status === "none") return generic;

  if (!canDeliverOtp()) {
    return NextResponse.json({ error: "WhatsApp kodu hazırda göndərilə bilmir. E-poçtla bərpa et." }, { status: 503 });
  }
  const sent = await issueOtp(phone.e164, ipKey, "RESET");
  if (!sent.ok) {
    console.error("[forgot-password] WhatsApp", sent.error);
    return NextResponse.json({ error: "Kod göndərilmədi. Bir az sonra yenidən cəhd et." }, { status: 502 });
  }
  return generic;
}
