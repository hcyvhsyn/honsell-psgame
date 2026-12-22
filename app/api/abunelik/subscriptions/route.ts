import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAbunelikEnabled, resolveVerifiedPhone } from "@/lib/abunelik/session";
import { formatAzPhone } from "@/lib/abunelik/phone";
import { fetchCrmSubscriptions, fetchCrmSupportTickets, type CrmSupportTicket } from "@/lib/crmRenewals";
import { applySiteCharges } from "@/lib/abunelik/paymentHistory";
import { consumeRateLimit } from "@/lib/rateLimit";
import { getCurrentUser } from "@/lib/auth";
import type { AutoRenewError, AutoRenewSource, AutoRenewState } from "@/lib/abunelik/autoRenewShared";
import { listUserCards, savedCardsEnabled } from "@/lib/savedCards/server";
import type { SavedCardView } from "@/lib/savedCards/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/abunelik/subscriptions — daxil olmuş istifadəçinin SÜBUT olunmuş nömrəsinin (`User.verifiedPhone`)
 * CRM abunəlikləri (hesab məlumatları daxil) + son 30 günün saytdan yeniləmələri + balansdan avtomatik uzatma
 * seçimləri (`autoRenew[ref]`), balans, yadda saxlanmış kartlar (admin açıb olanda) və CRM müraciətləri (`tickets`).
 * Profil → Abunəliklərim və Profil → Kömək.
 */
export async function GET() {
  if (!isAbunelikEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const phone = await resolveVerifiedPhone();
  if (!phone) {
    return NextResponse.json({ error: "Nömrənizi WhatsApp kodu ilə təsdiqləyin.", code: "PHONE_UNVERIFIED" }, { status: 401 });
  }

  const rl = await consumeRateLimit({
    key: `abunelik-list:${phone.e164}`,
    scope: "abunelik-list",
    windowSeconds: 10 * 60,
    max: 60,
  });
  if (!rl.ok) return NextResponse.json({ error: "Çox tez-tez yeniləyirsiniz. Bir az gözləyin." }, { status: 429 });

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  try {
    const [crm, renewals, siteCharges, autoRows, user, tickets] = await Promise.all([
      fetchCrmSubscriptions(phone.e164),
      prisma.crmRenewalOrder.findMany({
        where: { phone: phone.e164, createdAt: { gte: since } },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          paymentTransactionId: true,
          orderCode: true,
          ref: true,
          title: true,
          months: true,
          amountAznCents: true,
          status: true,
          crmStatus: true,
          resultEndDate: true,
          createdAt: true,
        },
      }),
      // Kartdakı ödəniş tarixçəsi: CRM saytdan edilən yeniləməni haqqsız saxlayır — kartdan tutulanla əvəz olunur.
      prisma.crmRenewalOrder.findMany({
        where: { phone: phone.e164, status: "SUCCESS" },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: { ref: true, createdAt: true, chargedAznCents: true, months: true, paymentSource: true },
      }),
      prisma.crmAutoRenew.findMany({
        where: { userId: phone.uid, phone: phone.e164 },
        select: {
          ref: true,
          enabled: true,
          months: true,
          lastError: true,
          lastAttemptAt: true,
          fundingSource: true,
          savedCardId: true,
          approvedChargeCents: true,
          noticeSentAt: true,
          noticeForEnd: true,
        },
      }),
      getCurrentUser(),
      // Müraciətlər (Kömək + kartda "hesabda problem var") — CRM köhnədirsə / xəta verirsə siyahı sınmır.
      fetchCrmSupportTickets(phone.e164)
        .then((r) => r.tickets)
        .catch((e): CrmSupportTicket[] => {
          console.error("[abunelik:list] müraciətlər", e instanceof Error ? e.message : e);
          return [];
        }),
    ]);
    const cardsEnabled = await savedCardsEnabled();
    const cards: SavedCardView[] = cardsEnabled ? await listUserCards(phone.uid) : [];
    const autoRenew: Record<string, AutoRenewState> = {};
    for (const r of autoRows) {
      autoRenew[r.ref] = {
        enabled: r.enabled,
        months: r.months,
        lastError: (r.lastError as AutoRenewError | null) ?? null,
        lastAttemptAt: r.lastAttemptAt?.toISOString() ?? null,
        source: r.fundingSource as AutoRenewSource,
        cardId: r.savedCardId,
        approvedChargeCents: r.approvedChargeCents,
        noticeSentAt: r.noticeForEnd ? (r.noticeSentAt?.toISOString() ?? null) : null,
      };
    }
    return NextResponse.json(
      {
        phone: formatAzPhone(phone.e164),
        customerName: crm.customerName,
        firstName: crm.firstName,
        items: applySiteCharges(crm.items, siteCharges),
        renewals,
        autoRenew,
        walletCents: user?.walletBalance ?? 0,
        cardsEnabled,
        cards,
        tickets,
        refunds: crm.refunds ?? [],
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("[abunelik:list]", e);
    return NextResponse.json({ error: "Abunəliklər yüklənmədi. Bir az sonra yenidən cəhd edin." }, { status: 503 });
  }
}
