import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAbunelikEnabled, resolveVerifiedPhone } from "@/lib/abunelik/session";
import { fetchCrmSubscriptions, pushStoreAutoRenewFlag } from "@/lib/crmRenewals";
import { consumeRateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/abunelik/auto-renew  { ref, enabled, months }
 * CRM abunəliyinin balansdan avtomatik uzadılmasını aç/bağla (Profil → Abunəliklərim). Yalnız WhatsApp ilə
 * sübut olunmuş nömrənin CRM-də olan, saytdan uzadıla bilən abunəliyi üçün; müddət CRM-in təklif etdiyi
 * seçimlərdən olmalıdır. Pulu gündəlik cron tutur (lib/abunelik/autoRenew.ts) — burada heç nə tutulmur.
 */
export async function POST(req: Request) {
  if (!isAbunelikEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const phone = await resolveVerifiedPhone();
  if (!phone) {
    return NextResponse.json({ error: "Nömrənizi WhatsApp kodu ilə təsdiqləyin.", code: "PHONE_UNVERIFIED" }, { status: 401 });
  }
  const user = await getCurrentUser();
  if (!user || user.id !== phone.uid) {
    return NextResponse.json({ error: "Hesabınıza yenidən daxil olun.", code: "PHONE_UNVERIFIED" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { ref?: string; enabled?: boolean; months?: number } | null;
  const ref = String(body?.ref ?? "").trim();
  const enabled = body?.enabled === true;
  const months = Math.floor(Number(body?.months));
  if (!/^(slot|fam|si|ni|ps):[\w-]+$/.test(ref) || typeof body?.enabled !== "boolean") {
    return NextResponse.json({ error: "Seçim düzgün deyil." }, { status: 400 });
  }

  const rl = await consumeRateLimit({ key: `abunelik-auto:${user.id}`, scope: "abunelik-auto", windowSeconds: 10 * 60, max: 30 });
  if (!rl.ok) return NextResponse.json({ error: "Çox tez-tez dəyişirsən. Bir az gözlə." }, { status: 429 });

  if (!enabled) {
    await prisma.crmAutoRenew.updateMany({ where: { userId: user.id, ref }, data: { enabled: false } });
    await pushStoreAutoRenewFlag({ phone: phone.e164, ref, enabled: false });
    return NextResponse.json({ ok: true, enabled: false });
  }

  let items;
  try {
    items = (await fetchCrmSubscriptions(phone.e164)).items;
  } catch (e) {
    console.error("[abunelik:auto-renew]", e);
    return NextResponse.json({ error: "Abunəlik sistemi cavab vermir. Bir az sonra yenidən cəhd et." }, { status: 503 });
  }
  const item = items.find((i) => i.ref === ref);
  const options = item?.renewal?.options ?? [];
  if (!item || options.length === 0) {
    return NextResponse.json({ error: "Bu abunəlik avtomatik uzana bilmir — bizə WhatsApp-da yaz." }, { status: 409 });
  }
  if (!options.some((o) => o.months === months)) {
    return NextResponse.json({ error: "Seçdiyin müddət mövcud deyil. Səhifəni yenilə." }, { status: 409 });
  }

  await prisma.crmAutoRenew.upsert({
    where: { userId_ref: { userId: user.id, ref } },
    create: { userId: user.id, phone: phone.e164, ref, months, enabled: true },
    // Yenidən açanda əvvəlki səhv sıfırlanır; nömrə yenidən sübut olunub — cari nömrəyə yazılır.
    update: { phone: phone.e164, months, enabled: true, lastError: null },
  });
  // CRM "davam edəcəksiniz?" sualını bu abunəliyə göndərməsin — balansdan özü uzanacaq
  await pushStoreAutoRenewFlag({ phone: phone.e164, ref, enabled: true });
  return NextResponse.json({ ok: true, enabled: true, months });
}
