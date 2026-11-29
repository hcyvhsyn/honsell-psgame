import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { consumeOtp } from "@/lib/abunelik/otp";
import { createOrClaimPhoneAccount, findPhoneCandidates } from "@/lib/phoneAccount";
import { retireUnusedCrmAccounts } from "@/lib/crmAccounts";
import { phoneOwner } from "@/lib/phoneAuthShared";
import { PHONE_TAKEN_MESSAGE, readRegistration } from "@/lib/registration";
import { sendAdminNewUserNotification } from "@/lib/resend";
import { heardAboutLabel } from "@/lib/heardAbout";
import { awardInviteBonus } from "@/lib/inviteBonus";
import { getClientIp } from "@/lib/clientInfo";

export const runtime = "nodejs";

/**
 * POST /api/auth/register/verify — qeydiyyatın 2-ci mərhələsi: { ...forma, code }.
 * Kod (WhatsApp, SIGNUP) doğrudursa nömrə SÜBUT olunub → hesab yaranır (və ya CRM-in bu nömrə üçün açdığı telefon
 * hesabı müştəriyə verilir — lib/phoneAccount.ts), `verifiedPhone` yazılır, sessiya açılır.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = await readRegistration(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { name, phone, password, heardAboutSource, referredById } = parsed.data;

    const checked = await consumeOtp(phone.e164, "SIGNUP", String(body.code ?? ""));
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 401 });

    // Kod göndəriləndən bəri nömrə başqa hesaba keçibsə (paralel qeydiyyat) — ikinci hesab açılmır.
    if (phoneOwner(await findPhoneCandidates(phone), phone.e164)) {
      return NextResponse.json({ error: PHONE_TAKEN_MESSAGE, accountExists: true }, { status: 409 });
    }

    const { userId, claimed } = await createOrClaimPhoneAccount({
      e164: phone.e164,
      name,
      passwordHash: hashPassword(password),
      heardAboutSource,
      referredById,
    });

    // Bu nömrənin istifadə olunmamış başqa CRM telefon hesabları bağlanır (giriş/bərpa iki hesab arasında qalmasın).
    await retireUnusedCrmAccounts(phone.e164, userId).catch((e) =>
      console.error("[register] CRM telefon hesabı bağlanmadı", e),
    );

    const ip = getClientIp(req);
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        lastLoginAt: new Date(),
        lastLoginIp: ip === "unknown" ? null : ip,
        lastUserAgent: req.headers.get("user-agent")?.slice(0, 500) ?? null,
        loginCount: { increment: 1 },
      },
    });

    // Dəvətlə gələn istifadəçi təsdiqləndi — dəvət edənə bonus (şübhəlidirsə HELD). Xəta qeydiyyatı bloklamır.
    if (user.referredById) {
      try {
        await awardInviteBonus({ refereeId: user.id, requestIp: ip });
      } catch (err) {
        console.error("invite bonus award failed", err);
      }
    }

    try {
      await sendAdminNewUserNotification({
        userId: user.id,
        email: claimed ? `${user.email} (CRM hesabı)` : user.email,
        name: user.name,
        phone: user.phone,
        heardAbout: heardAboutLabel(user.heardAboutSource),
      });
    } catch (err) {
      console.error("admin new-user notify failed", err);
    }

    const res = NextResponse.json({ ok: true, id: user.id, referralCode: user.referralCode });
    setSessionCookie(res, user.id);
    return res;
  } catch (err) {
    console.error("[register/verify] error:", err);
    return NextResponse.json({ error: "Server xətası. Bir az sonra yenidən cəhd et." }, { status: 500 });
  }
}
