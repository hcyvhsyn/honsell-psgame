import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import { findPhoneCandidates } from "@/lib/phoneAccount";
import { hasPassword, rankPhoneAccounts } from "@/lib/phoneAuthShared";
import { getClientIp } from "@/lib/clientInfo";
import { consumeRateLimit, rateLimitMessage } from "@/lib/rateLimit";

export const runtime = "nodejs";

/**
 * POST /api/auth/login
 *   { phone, password } — əsas yol (2026-11): WhatsApp nömrəsi + şifrə;
 *   { email, password } — ehtiyat: köhnə e-poçt hesabları ("E-poçtla daxil ol").
 *
 * Nömrə ilə: nömrəyə uyğun hesablar (sübut olunmuş `verifiedPhone` və ya bağsız köhnə hesabın profil nömrəsi)
 * arasında ŞİFRƏSİ UYĞUN olan seçilir — profilə başqasının nömrəsini yazmaq onun hesabına giriş vermir.
 * Cavab: `needsPhoneVerification` → klient /nomre-tesdiqi-yə aparır (WhatsApp nömrəsi məcburidir).
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const password = String(body.password ?? "");
  const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  const email = String(body.email ?? "").trim().toLowerCase();

  if (!password || (!rawPhone && !email)) {
    return NextResponse.json({ error: "Nömrə və şifrə tələb olunur" }, { status: 400 });
  }

  const phone = rawPhone ? normalizeAzPhone(rawPhone) : null;
  if (rawPhone && !phone) {
    return NextResponse.json({ error: "Nömrəni düzgün yaz (məs. 050 123 45 67)." }, { status: 400 });
  }

  // Şifrə sınama hücumuna qarşı: IP üzrə və hesab identifikatoru üzrə (15 dəq).
  const ip = getClientIp(req);
  const identifier = phone ? phone.e164 : email;
  for (const rl of [
    { key: `login:ip:${ip}`, max: 30 },
    { key: `login:id:${identifier}`, max: 10 },
  ]) {
    const r = await consumeRateLimit({ key: rl.key, scope: "login", windowSeconds: 15 * 60, max: rl.max });
    if (!r.ok) {
      return NextResponse.json({ error: rateLimitMessage(r.retryAfterMinutes, r.retryAfterSeconds) }, { status: 429 });
    }
  }

  let userId: string;
  if (phone) {
    const candidates = await findPhoneCandidates(phone);
    const matched = candidates.filter((c) => hasPassword(c.passwordHash) && verifyPassword(password, c.passwordHash));
    if (matched.length === 0) {
      // CRM-in açdığı telefon hesabının şifrəsi yoxdur — müştəri adətən "şifrəm hansıdır?" deyə ilişir.
      if (candidates.some((c) => !c.disabled && !hasPassword(c.passwordHash))) {
        return NextResponse.json(
          {
            error: "Bu nömrənin hesabında hələ şifrə yoxdur — WhatsApp kodu ilə daxil ol (şifrə lazım deyil).",
            noPassword: true,
          },
          { status: 401 },
        );
      }
      return NextResponse.json({ error: "Nömrə və ya şifrə səhvdir" }, { status: 401 });
    }
    userId = rankPhoneAccounts(matched, phone.e164)[0].id;
  } else {
    const byEmail = await prisma.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } });
    if (!byEmail || !verifyPassword(password, byEmail.passwordHash)) {
      return NextResponse.json({ error: "E-poçt və ya şifrə səhvdir" }, { status: 401 });
    }
    userId = byEmail.id;
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return NextResponse.json({ error: "Nömrə və ya şifrə səhvdir" }, { status: 401 });

  if (!user.emailVerified) {
    // Tamamlanmamış köhnə qeydiyyat — WhatsApp kodu ilə şifrə yeniləmə hesabı təsdiqləyir.
    return NextResponse.json(
      { error: "Hesabın təsdiqlənməyib", needsVerification: true, phone: phone?.e164 ?? null, email: phone ? null : user.email },
      { status: 403 },
    );
  }

  if (user.disabled) {
    return NextResponse.json({ error: "Bu hesab bloklanıb. Dəstək ilə əlaqə saxlayın." }, { status: 403 });
  }

  const ua = req.headers.get("user-agent")?.slice(0, 500) ?? null;
  await prisma.user.update({
    where: { id: user.id },
    data: {
      lastLoginAt: new Date(),
      lastLoginIp: ip === "unknown" ? null : ip,
      lastUserAgent: ua,
      loginCount: { increment: 1 },
    },
  });

  const res = NextResponse.json({
    id: user.id,
    // WhatsApp nömrəsi məcburidir — sübut olunmayıbsa klient təsdiq səhifəsinə aparır (admin istisna).
    needsPhoneVerification: !user.verifiedPhone && user.role !== "ADMIN",
  });
  setSessionCookie(res, user.id);
  return res;
}
