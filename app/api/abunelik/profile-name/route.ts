import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isAbunelikEnabled, resolveVerifiedPhone } from "@/lib/abunelik/session";
import { PROFILE_NAME_MAX } from "@/lib/abunelik/profileName";
import { CrmRenewalError, setCrmProfileName } from "@/lib/crmRenewals";
import { forgetNotificationSubs } from "@/lib/notifications/server";
import { consumeRateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/abunelik/profile-name  { ref: "slot:<id>", name }
 * Profil → Abunəliklərim → Netflix otağı: müştəri Netflix-də dəyişdiyi kabinet adını sistemdə də düzəldir (CRM otaq adı).
 * Sahiblik, icazəli simvollar və "ad başqa otağındır" yoxlaması CRM-dədir. Yalnız sübut olunmuş nömrə ilə.
 */
export async function POST(req: Request) {
  if (!isAbunelikEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const phone = await resolveVerifiedPhone();
  if (!phone) {
    return NextResponse.json({ error: "Nömrəni WhatsApp kodu ilə təsdiqlə.", code: "PHONE_UNVERIFIED" }, { status: 401 });
  }
  const user = await getCurrentUser();
  if (!user || user.id !== phone.uid) {
    return NextResponse.json({ error: "Hesabına yenidən daxil ol.", code: "PHONE_UNVERIFIED" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { ref?: string; name?: string } | null;
  const ref = String(body?.ref ?? "").trim();
  const name = String(body?.name ?? "").trim();
  if (!/^slot:[\w-]+$/.test(ref) || !name || name.length > PROFILE_NAME_MAX * 4) {
    return NextResponse.json({ error: "Kabinet adını yaz." }, { status: 400 });
  }

  const rl = await consumeRateLimit({ key: `abunelik-pname:${user.id}`, scope: "abunelik-pname", windowSeconds: 60 * 60, max: 15 });
  if (!rl.ok) return NextResponse.json({ error: "Çox tez-tez dəyişirsən. Bir az gözlə." }, { status: 429 });

  try {
    const r = await setCrmProfileName({ phone: phone.e164, ref, name });
    forgetNotificationSubs(phone.e164); // 🔔 "bu ad səninkidir?" dərhal itsin
    return NextResponse.json({ ok: true, name: r.name });
  } catch (e) {
    // INVALID / NAME_TAKEN / STALE / NOT_FOUND — mətn CRM-dən müştəri üçün hazır gəlir
    if (e instanceof CrmRenewalError && e.code && e.status >= 400 && e.status < 500) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    }
    console.error("[abunelik:profile-name]", e);
    return NextResponse.json({ error: "Sistem cavab vermir. Bir az sonra yenidən cəhd et." }, { status: 503 });
  }
}
