import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/auth";
import { normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import { consumeOtp } from "@/lib/abunelik/otp";
import { findPhoneCandidates } from "@/lib/phoneAccount";
import { pickCodeLoginAccount } from "@/lib/phoneAuthShared";
import { isCrmPlaceholderEmail } from "@/lib/crmAccountEmail";
import { retireUnusedCrmAccounts } from "@/lib/crmAccounts";
import { getClientIp } from "@/lib/clientInfo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/phone-login/verify { phone, code } — WhatsApp kodu (LOGIN) doğrudursa nömrənin hesabına daxil edir
 * (şifrəsiz). Kod nömrəni SÜBUT edir → `verifiedPhone` yazılır (abunəliklər profildə görünür, /nomre-tesdiqi
 * tələb olunmur), tamamlanmamış köhnə qeydiyyat aktivləşir (bərpa ilə eyni), real hesab nömrəni götürəndə həmin
 * nömrənin istifadə olunmamış CRM telefon hesabı bağlanır. Şifrəyə toxunulmur — CRM telefon hesabı şifrəsiz qalır.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { phone?: string; code?: string } | null;
  const phone = normalizeAzPhone(body?.phone);
  if (!phone) return NextResponse.json({ error: "WhatsApp nömrəsini düzgün yaz." }, { status: 400 });

  const checked = await consumeOtp(phone.e164, "LOGIN", String(body?.code ?? ""));
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 401 });

  const lookup = pickCodeLoginAccount(await findPhoneCandidates(phone), phone.e164);
  if (lookup.status === "ambiguous") {
    return NextResponse.json(
      { error: "Bu nömrə ilə birdən çox hesab var. Şifrə ilə və ya e-poçtla daxil ol." },
      { status: 409 },
    );
  }
  if (lookup.status !== "found") {
    return NextResponse.json({ error: "Bu nömrə ilə hesab tapılmadı." }, { status: 404 });
  }
  const account = lookup.account;
  const now = new Date();
  const ip = getClientIp(req);
  await prisma.user.update({
    where: { id: account.id },
    data: {
      emailVerified: true,
      phone: phone.e164,
      verifiedPhone: phone.e164,
      phoneVerifiedAt: now,
      lastLoginAt: now,
      lastLoginIp: ip === "unknown" ? null : ip,
      lastUserAgent: req.headers.get("user-agent")?.slice(0, 500) ?? null,
      loginCount: { increment: 1 },
    },
  });
  if (!isCrmPlaceholderEmail(account.email)) {
    await retireUnusedCrmAccounts(phone.e164, account.id).catch((e) =>
      console.error("[phone-login/verify] CRM telefon hesabı bağlanmadı", e),
    );
  }

  const res = NextResponse.json({ ok: true });
  setSessionCookie(res, account.id);
  return res;
}
