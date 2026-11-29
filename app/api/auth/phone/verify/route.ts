import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import { consumeOtp } from "@/lib/abunelik/otp";
import { findPhoneCandidates } from "@/lib/phoneAccount";
import { PHONE_BOUND_ELSEWHERE, phoneOwner } from "@/lib/phoneAuthShared";
import { isCrmPlaceholderEmail } from "@/lib/crmAccountEmail";
import { retireUnusedCrmAccounts } from "@/lib/crmAccounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/phone/verify { phone, code } — kod doğrudursa nömrə daxil olmuş istifadəçinin hesabına bağlanır
 * (`verifiedPhone`, `phone`), həmin nömrənin istifadə olunmamış CRM telefon hesabı bağlanır.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Hesabına yenidən daxil ol." }, { status: 401 });
  if (user.disabled) return NextResponse.json({ error: "Bu hesab bloklanıb." }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { phone?: string; code?: string } | null;
  const phone = normalizeAzPhone(body?.phone);
  if (!phone) return NextResponse.json({ error: "Nömrəni düzgün yaz." }, { status: 400 });

  const checked = await consumeOtp(phone.e164, "VERIFY", String(body?.code ?? ""));
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 401 });

  if (phoneOwner(await findPhoneCandidates(phone), phone.e164, { exceptUserId: user.id, verifiedOnly: true })) {
    return NextResponse.json({ error: PHONE_BOUND_ELSEWHERE }, { status: 409 });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { phone: phone.e164, verifiedPhone: phone.e164, phoneVerifiedAt: new Date() },
  });
  if (!isCrmPlaceholderEmail(user.email)) {
    await retireUnusedCrmAccounts(phone.e164, user.id).catch((e) =>
      console.error("[phone/verify] CRM telefon hesabı bağlanmadı", e),
    );
  }
  return NextResponse.json({ ok: true });
}
