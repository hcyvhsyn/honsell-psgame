import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import { canDeliverOtp, issueOtp, OTP_TTL_MINUTES } from "@/lib/abunelik/otp";
import { findPhoneCandidates } from "@/lib/phoneAccount";
import { PHONE_BOUND_ELSEWHERE, phoneOwner } from "@/lib/phoneAuthShared";
import { checkCooldown, consumeRateLimit, rateLimitMessage } from "@/lib/rateLimit";
import { getClientIp } from "@/lib/clientInfo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RESEND_COOLDOWN_SECONDS = 45;

/**
 * POST /api/auth/phone/send { phone } — daxil olmuş istifadəçinin WhatsApp nömrəsini təsdiqləmək (/nomre-tesdiqi,
 * 2026-11: nömrə məcburidir). Kod (`PhoneOtp`, VERIFY) yazılan nömrəyə gedir. Nömrə başqa tamamlanmış hesabın
 * sübut olunmuş nömrəsidirsə bağlanmır — "bir nömrə = bir hesab".
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Hesabına yenidən daxil ol." }, { status: 401 });
  if (user.disabled) return NextResponse.json({ error: "Bu hesab bloklanıb." }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { phone?: string } | null;
  const phone = normalizeAzPhone(body?.phone);
  if (!phone) return NextResponse.json({ error: "Nömrəni düzgün yaz (məs. 050 123 45 67)." }, { status: 400 });

  if (phoneOwner(await findPhoneCandidates(phone), phone.e164, { exceptUserId: user.id, verifiedOnly: true })) {
    return NextResponse.json({ error: PHONE_BOUND_ELSEWHERE }, { status: 409 });
  }
  if (!canDeliverOtp()) {
    return NextResponse.json({ error: "WhatsApp kodu hazırda göndərilə bilmir. Bir az sonra yenidən cəhd et." }, { status: 503 });
  }

  const cooldown = await checkCooldown({ key: `verify-otp:${user.id}`, cooldownSeconds: RESEND_COOLDOWN_SECONDS });
  if (!cooldown.ok) {
    return NextResponse.json(
      { error: `Yeni kod üçün ${cooldown.retryAfterSeconds} saniyə gözlə.`, retryAfterSeconds: cooldown.retryAfterSeconds },
      { status: 429 },
    );
  }
  for (const rl of [
    { key: `verify-otp:user:${user.id}`, max: 8 },
    { key: `verify-otp:phone:${phone.e164}`, max: 5 },
  ]) {
    const r = await consumeRateLimit({ key: rl.key, scope: "verify-otp", windowSeconds: 24 * 60 * 60, max: rl.max });
    if (!r.ok) {
      return NextResponse.json({ error: rateLimitMessage(r.retryAfterMinutes, r.retryAfterSeconds) }, { status: 429 });
    }
  }

  const ip = getClientIp(req);
  const sent = await issueOtp(phone.e164, ip === "unknown" ? null : ip, "VERIFY");
  if (!sent.ok) {
    console.error("[phone/send] WhatsApp", sent.error);
    return NextResponse.json(
      { error: "Kod göndərilmədi. Nömrənin WhatsApp-da olduğunu yoxla və yenidən cəhd et." },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true, phone: phone.e164, expiresInMinutes: OTP_TTL_MINUTES, resendInSeconds: RESEND_COOLDOWN_SECONDS });
}
