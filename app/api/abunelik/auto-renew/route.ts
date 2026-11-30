import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAbunelikEnabled, resolveVerifiedPhone } from "@/lib/abunelik/session";
import { fetchCrmSubscriptions, pushStoreAutoRenewFlag } from "@/lib/crmRenewals";
import { consumeRateLimit } from "@/lib/rateLimit";
import { getClientIp } from "@/lib/clientInfo";
import { renewalCharge } from "@/lib/abunelik/charge";
import { savedCardsEnabled } from "@/lib/savedCards/server";
import { AUTO_CHARGE_CONSENT_VERSION } from "@/lib/savedCards/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/abunelik/auto-renew  { ref, enabled, months, source?, cardId?, consent?, consentVersion?, expectedChargeCents? }
 * CRM abunəliyinin avtomatik uzadılmasını aç/bağla (Profil → Abunəliklərim). Yalnız WhatsApp ilə sübut olunmuş
 * nömrənin CRM-də olan, saytdan uzadıla bilən abunəliyi üçün; müddət CRM-in təklif etdiyi seçimlərdən olmalıdır.
 * Pulu gündəlik cron tutur (lib/abunelik/autoRenew.ts) — burada heç nə tutulmur.
 *
 * `source: "CARD"` (yadda saxlanmış kart): razılıq checkbox-u (`consent` + mətn versiyası) və müştərinin ekranda
 * gördüyü məbləğ (`expectedChargeCents`) MƏCBURİDİR — server CRM qiyməti ilə hesabladığı məbləğlə tutuşdurur və onu
 * `approvedChargeCents` kimi saxlayır (cron bundan baha tutmur). Razılıq anı / versiya / IP saxlanılır.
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

  const body = (await req.json().catch(() => null)) as {
    ref?: string;
    enabled?: boolean;
    months?: number;
    source?: string;
    cardId?: string;
    consent?: boolean;
    consentVersion?: string;
    expectedChargeCents?: number;
  } | null;
  const ref = String(body?.ref ?? "").trim();
  const enabled = body?.enabled === true;
  const months = Math.floor(Number(body?.months));
  const source = body?.source === "CARD" ? "CARD" : "WALLET";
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

  if (source === "CARD" && !(await savedCardsEnabled())) {
    return NextResponse.json({ error: "Kartla avtomatik ödəniş hazırda mövcud deyil." }, { status: 409 });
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

  let fields;
  if (source === "CARD") {
    const card = await prisma.savedCard.findFirst({
      where: { id: String(body?.cardId ?? ""), userId: user.id, status: "ACTIVE" },
      select: { id: true },
    });
    if (!card) return NextResponse.json({ error: "Kart tapılmadı və ya aktiv deyil. Kartı yenidən əlavə et.", code: "CARD" }, { status: 409 });
    if (body?.consent !== true || body.consentVersion !== AUTO_CHARGE_CONSENT_VERSION) {
      return NextResponse.json({ error: "Avtomatik ödənişə razılığı təsdiqlə.", code: "CONSENT_REQUIRED" }, { status: 400 });
    }
    const option = options.find((o) => o.months === months)!;
    const chargeCents = renewalCharge(option.priceAzn).chargeCents;
    if (Math.round(Number(body.expectedChargeCents)) !== chargeCents) {
      return NextResponse.json(
        { error: "Qiymət yeniləndi — yeni məbləği yoxla və yenidən təsdiqlə.", code: "PRICE_CHANGED", chargeCents },
        { status: 409 },
      );
    }
    const ip = getClientIp(req);
    fields = {
      fundingSource: "CARD",
      savedCardId: card.id,
      approvedChargeCents: chargeCents,
      consentAt: new Date(),
      consentVersion: AUTO_CHARGE_CONSENT_VERSION,
      consentIp: ip === "unknown" ? null : ip,
      // Kart / məbləğ dəyişə bilər — xəbərdarlıq yenidən getsin (tutma ondan ≥20 saat sonra).
      noticeForEnd: null,
      noticeSentAt: null,
      alertKey: null,
    };
  } else {
    fields = { fundingSource: "WALLET", savedCardId: null, approvedChargeCents: null, noticeForEnd: null, noticeSentAt: null, alertKey: null };
  }

  await prisma.crmAutoRenew.upsert({
    where: { userId_ref: { userId: user.id, ref } },
    create: { userId: user.id, phone: phone.e164, ref, months, enabled: true, ...fields },
    // Yenidən açanda əvvəlki səhv sıfırlanır; nömrə yenidən sübut olunub — cari nömrəyə yazılır.
    update: { phone: phone.e164, months, enabled: true, lastError: null, ...fields },
  });
  // CRM "davam edəcəksiniz?" sualını bu abunəliyə göndərməsin — balansdan özü uzanacaq
  await pushStoreAutoRenewFlag({ phone: phone.e164, ref, enabled: true });
  return NextResponse.json({ ok: true, enabled: true, months, source, approvedChargeCents: fields.approvedChargeCents });
}
