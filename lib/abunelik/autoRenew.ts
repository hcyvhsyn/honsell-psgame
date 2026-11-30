import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  CrmRenewalError,
  crmRenewalExternalRef,
  fetchCrmSubscriptions,
  isCrmConfigured,
  pushCrmRenewalToCrm,
  pushStoreAutoRenewFlag,
  quoteCrmRenewal,
  type CrmSubscriptionItem,
} from "@/lib/crmRenewals";
import { CRM_RENEWAL_FLOW, type CrmRenewalPaymentMetadata } from "@/lib/crmRenewalCheckout";
import {
  autoRenewDecision,
  pickAutoRenewMonths,
  walletRenewalCharge,
  type AutoRenewError,
} from "@/lib/abunelik/autoRenewShared";
import { processCardRow, type CardStats } from "@/lib/abunelik/cardCharge";

/** Balansdan CRM yeniləməsi — Transaction.type (mağaza alışı deyil: PURCHASE/SERVICE_PURCHASE statistikasına düşmür). */
export const CRM_RENEWAL_WALLET_TX_TYPE = "CRM_RENEWAL";

export type CrmAutoRenewStats = {
  checked: number;
  renewed: number;
  lowBalance: number;
  disabled: number;
  /** Kartla avtomatik uzatma (lib/abunelik/cardCharge.ts) — `errors` ümumidir. */
  card: Omit<CardStats, "errors">;
  errors: string[];
};

type Row = Awaited<ReturnType<typeof loadRows>>[number];

function loadRows() {
  return prisma.crmAutoRenew.findMany({
    where: { enabled: true },
    orderBy: { phone: "asc" },
    include: {
      user: { select: { id: true, disabled: true, verifiedPhone: true } },
      savedCard: { select: { id: true, userId: true, status: true, epointCardId: true, mask: true } },
    },
  });
}

/**
 * Gündəlik cron addımı (/api/cron/subscriptions): avtomatik uzatması açıq CRM abunəlikləri. Mənbə `fundingSource`:
 * CARD → yadda saxlanmış kart (lib/abunelik/cardCharge.ts — xəbərdarlıq, razılıq məbləği, Epoint), WALLET → bitməyə
 * AUTO_RENEW_DAYS_BEFORE gün qalmış balansdan CRM qiyməti + 3% tutulur, `CrmRenewalOrder` (paymentSource WALLET)
 * yaranır və kart ödənişi ilə EYNİ yoldan CRM-ə gedir (`pushCrmRenewalToCrm` — idempotent externalRef).
 *
 * Təhlükəsizlik: hesab bloklanıbsa və ya nömrə artıq bu hesaba bağlı deyilsə (`User.verifiedPhone` dəyişib)
 * avtomatik uzatma söndürülür — başqasının nömrəsinə pul getməsin. Qiymət yalnız CRM-dən (quote) gəlir.
 * Eyni bitmə dövrü iki dəfə tutulmur: `renewedForEnd` claim-i + açıq (PENDING) sifariş yoxlaması.
 */
export async function runCrmAutoRenewals(): Promise<CrmAutoRenewStats> {
  const cardStats: CardStats = { notices: 0, charged: 0, failed: 0, errors: [] };
  const stats: CrmAutoRenewStats = { checked: 0, renewed: 0, lowBalance: 0, disabled: 0, card: cardStats, errors: cardStats.errors };
  if (!isCrmConfigured()) return stats;

  const byPhone = new Map<string, Row[]>();
  for (const row of await loadRows()) {
    const list = byPhone.get(row.phone) ?? [];
    list.push(row);
    byPhone.set(row.phone, list);
  }

  for (const [phone, rows] of byPhone) {
    let items: CrmSubscriptionItem[];
    try {
      items = (await fetchCrmSubscriptions(phone)).items;
    } catch (e) {
      stats.errors.push(`crm-list ${phone.slice(-4)}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    for (const row of rows) {
      stats.checked += 1;
      try {
        await processRow(row, items, stats, cardStats);
      } catch (e) {
        stats.errors.push(`auto-renew ${row.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  return stats;
}

async function setState(id: string, data: { lastError?: AutoRenewError | null; enabled?: boolean }) {
  const row = await prisma.crmAutoRenew.update({ where: { id }, data: { ...data, lastAttemptAt: new Date() } });
  // Söndürüldü → CRM yenidən bitiş sualı göndərə bilsin
  if (data.enabled === false) await pushStoreAutoRenewFlag({ phone: row.phone, ref: row.ref, enabled: false });
}

async function processRow(row: Row, items: CrmSubscriptionItem[], stats: CrmAutoRenewStats, cardStats: CardStats) {
  if (row.user.disabled || row.user.verifiedPhone !== row.phone) {
    await setState(row.id, { enabled: false, lastError: "NOT_RENEWABLE" });
    stats.disabled += 1;
    return;
  }
  const item = items.find((i) => i.ref === row.ref);
  if (!item) {
    // CRM artıq göstərmir (45 gündən çox əvvəl bitib / silinib) — açıq qalmasın.
    await setState(row.id, { enabled: false, lastError: "NOT_RENEWABLE" });
    stats.disabled += 1;
    return;
  }

  const decision = autoRenewDecision(item, row.renewedForEnd);
  if (row.fundingSource === "CARD") {
    // Kartdan: əvvəl xəbərdarlıq (bitməyə ~7 gün), sonra tutma — ayrıca qaydalar (lib/abunelik/cardCharge.ts).
    if ((await processCardRow(row, item, decision, cardStats, setState)) === "RENEWED") stats.renewed += 1;
    return;
  }
  if (decision === "WAIT" || decision === "DONE") return;
  if (decision === "BLOCKED") {
    // Açıq yeniləmə / hazırlanır — keçici, səhv deyil.
    if (item.blockedReason === "OPEN_RENEWAL" || item.blockedReason === "PENDING") return;
    if (row.lastError !== "NOT_RENEWABLE") await setState(row.id, { lastError: "NOT_RENEWABLE" });
    return;
  }

  const open = await prisma.crmRenewalOrder.findFirst({
    where: { phone: row.phone, ref: row.ref, status: "PENDING" },
    select: { id: true },
  });
  if (open) return;

  const months = pickAutoRenewMonths(item.renewal!.options, row.months);
  if (months == null) {
    await setState(row.id, { lastError: "PRICE" });
    return;
  }

  let quote;
  try {
    quote = await quoteCrmRenewal({ phone: row.phone, ref: row.ref, months });
  } catch (e) {
    const notRenewable = e instanceof CrmRenewalError && (e.status === 404 || e.status === 409);
    await setState(row.id, { lastError: notRenewable ? "NOT_RENEWABLE" : "CRM" });
    if (!notRenewable) stats.errors.push(`quote ${row.id}: ${e instanceof Error ? e.message : String(e)}`);
    return;
  }

  const endDate = item.endDate!;
  // Claim: paralel cron çağırışında eyni dövr iki dəfə tutulmasın.
  const claim = await prisma.crmAutoRenew.updateMany({
    where: { id: row.id, enabled: true, OR: [{ renewedForEnd: null }, { renewedForEnd: { not: endDate } }] },
    data: { renewedForEnd: endDate, lastAttemptAt: new Date() },
  });
  if (claim.count !== 1) return;

  const charge = walletRenewalCharge(quote.priceAzn);
  const orderCode = `HON-${randomBytes(3).toString("hex").toUpperCase()}`;
  const now = new Date().toISOString();
  const metadata: CrmRenewalPaymentMetadata & { autoRenewId: string } = {
    gateway: "wallet",
    flow: CRM_RENEWAL_FLOW,
    orderCode,
    createdAt: now,
    autoRenewId: row.id,
    renewal: {
      ref: row.ref,
      kind: quote.kind,
      title: quote.title,
      months: quote.months,
      priceCents: charge.priceCents,
      serviceFeeCents: charge.serviceFeeCents,
      topUpCents: 0,
      chargeCents: charge.chargeCents,
      phoneE164: row.phone,
      quotedAt: now,
      newEndDate: quote.newEndDate,
    },
  };

  const order = await prisma.$transaction(async (tx) => {
    // Balans yoxlaması və tutma bir sorğuda — paralel alış balansı mənfiyə sala bilməz.
    const debit = await tx.user.updateMany({
      where: { id: row.userId, walletBalance: { gte: charge.chargeCents } },
      data: { walletBalance: { decrement: charge.chargeCents } },
    });
    if (debit.count !== 1) return null;
    const payment = await tx.transaction.create({
      data: {
        userId: row.userId,
        type: CRM_RENEWAL_WALLET_TX_TYPE,
        status: "SUCCESS",
        amountAznCents: -charge.chargeCents,
        orderCode,
        metadata: JSON.stringify(metadata),
      },
      select: { id: true },
    });
    return tx.crmRenewalOrder.create({
      data: {
        paymentTransactionId: payment.id,
        externalRef: crmRenewalExternalRef(payment.id),
        orderCode,
        userId: row.userId,
        phone: row.phone,
        ref: row.ref,
        kind: quote.kind,
        title: quote.title,
        months: quote.months,
        amountAznCents: charge.priceCents,
        chargedAznCents: charge.chargeCents,
        paymentSource: "WALLET",
      },
      select: { id: true },
    });
  });

  if (!order) {
    // Balans çatmır — dövrü geri aç, sabah yenidən yoxlanılsın (müştəri balansı artırana qədər).
    await prisma.crmAutoRenew.update({
      where: { id: row.id },
      data: { renewedForEnd: row.renewedForEnd, lastError: "BALANCE" },
    });
    stats.lowBalance += 1;
    return;
  }

  await prisma.crmAutoRenew.update({
    where: { id: row.id },
    data: { lastError: null, lastOrderId: order.id, months: quote.months },
  });
  stats.renewed += 1;
  // Xəta olsa sifariş PENDING qalır — admin "CRM-ə yenidən göndər" ilə təkrarlayır (externalRef idempotentdir).
  const pushed = await pushCrmRenewalToCrm(order.id);
  if (!pushed.ok) stats.errors.push(`crm-push ${order.id}: ${pushed.error}`);
}
