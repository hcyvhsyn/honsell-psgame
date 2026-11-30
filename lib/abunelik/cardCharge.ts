import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  chargeEpointSavedCard,
  epointResultIsSuccess,
  fetchEpointStatus,
  getEpointConfig,
  readEpointAmountCents,
  type EpointResultData,
} from "@/lib/epoint";
import { CrmRenewalError, quoteCrmRenewal, type CrmSubscriptionItem } from "@/lib/crmRenewals";
import { CRM_RENEWAL_FLOW, type CrmRenewalPaymentMetadata } from "@/lib/crmRenewalCheckout";
import { EPOINT_CART_PAYMENT_TYPE } from "@/lib/epointCartCheckout";
import { finalizeEpointCheckoutPayment } from "@/lib/epointCheckoutDispatch";
import { renewalCharge } from "@/lib/abunelik/charge";
import { AUTO_RENEW_GRACE_DAYS, type AutoRenewError } from "@/lib/abunelik/autoRenewShared";
import { epointMock, getSavedCardsConfig, retireCard, savedCardsEnabled } from "@/lib/savedCards/server";
import { cardChargeStep, cardLabel, classifyCardDecline, declineReasonAz } from "@/lib/savedCards/shared";
import {
  cardFailedText,
  cardMissingText,
  cardNoticeText,
  cardReceiptText,
  priceUpText,
  sendAutoRenewWhatsApp,
} from "@/lib/abunelik/autoRenewNotify";

/**
 * Kartla avtomatik uzatma — gündəlik cron addımı (`runCrmAutoRenewals` → CARD sətirləri). Ardıcıllıq:
 *   1. bitməyə ~7 gün qalmış WhatsApp xəbərdarlığı (məbləğ + kart + ləğv linki) — o gün TUTULMUR;
 *   2. bitməyə 4 gün qalmış (xəbərdarlıqdan ≥20 saat sonra) CRM-dən quote → razılıq məbləğindən bahadırsa
 *      TUTULMUR (yenidən razılıq) → Epoint `recurring-pay` → kart ödənişi ilə EYNİ finalize (CrmRenewalOrder,
 *      paymentSource EPOINT → CRM bank sətri yazır) → qəbz;
 *   3. rədd: qəti (kart bitib / bloklanıb / sahibi dayandırıb) → kart söndürülür, təkrar YOX; keçici → sabah yenə.
 * Nəticəsi bilinməyən cavab (şəbəkə / 5xx) → ödəniş PENDING qalır, yeni cəhd edilmir (ikiqat tutma olmasın) —
 * Epoint callback-i (`/result`) və ya növbəti cron-da `get-status` həll edir.
 */

const NO_RESULT_GIVE_UP_MS = 48 * 60 * 60 * 1000;

export type CardStats = { notices: number; charged: number; failed: number; errors: string[] };

export type CardAutoRow = {
  id: string;
  userId: string;
  phone: string;
  ref: string;
  months: number;
  renewedForEnd: string | null;
  lastError: string | null;
  approvedChargeCents: number | null;
  noticeForEnd: string | null;
  noticeSentAt: Date | null;
  alertKey: string | null;
  lastPaymentId: string | null;
  savedCard: { id: string; userId: string; status: string; epointCardId: string | null; mask: string | null } | null;
};

type SetState = (id: string, data: { lastError?: AutoRenewError | null; enabled?: boolean }) => Promise<void>;

/** Eyni dövrdə eyni problem bildirişi bir dəfə (`alertKey` = `<növ>:<endDate>`). */
async function alertOnce(row: CardAutoRow, key: string, text: string, stats: CardStats) {
  if (row.alertKey === key) return;
  const sent = await sendAutoRenewWhatsApp(row.phone, text);
  if (!sent.ok) {
    stats.errors.push(`card-alert ${row.id}: ${sent.error}`);
    return;
  }
  await prisma.crmAutoRenew.update({ where: { id: row.id }, data: { alertKey: key } });
  row.alertKey = key;
}

function readMeta(value: string | null): Record<string, unknown> {
  try {
    const p = value ? JSON.parse(value) : {};
    return p && typeof p === "object" && !Array.isArray(p) ? p : {};
  } catch {
    return {};
  }
}

async function orderIdForPayment(paymentId: string): Promise<string | null> {
  const o = await prisma.crmRenewalOrder.findUnique({ where: { paymentTransactionId: paymentId }, select: { id: true } });
  return o?.id ?? null;
}

/**
 * Əvvəlki kart ödənişinin (lastPaymentId) taleyi: SUCCESS → dövr bağlanır; FAILED → claim açılır (yenidən cəhd
 * olunsun); PENDING → Epoint-dən status soruşulur, hələ də bilinmirsə gözlənilir (yeni cəhd YOX).
 */
async function resolveInFlight(
  row: CardAutoRow,
  stats: CardStats,
  declined: { code?: unknown },
): Promise<"SUCCESS" | "FAILED" | "PENDING" | "NONE" | "GAVE_UP" | "DECLINED"> {
  const tx = await prisma.transaction.findUnique({ where: { id: row.lastPaymentId! } });
  if (!tx) {
    await prisma.crmAutoRenew.update({ where: { id: row.id }, data: { lastPaymentId: null } });
    return "NONE";
  }
  let status = tx.status;
  if (status === "PENDING") {
    const epointTx = (readMeta(tx.metadata).epoint as Record<string, unknown> | undefined)?.transaction;
    const config = getEpointConfig();
    if (typeof epointTx === "string" && epointTx && config) {
      const res = await fetchEpointStatus(epointTx, config.publicKey, config.privateKey);
      const s = String(res.status ?? "").toLowerCase();
      if (epointResultIsSuccess(res)) {
        const fin = await finalizeEpointCheckoutPayment(tx, res);
        if (fin.ok || fin.reason === "ALREADY_PROCESSED") status = "SUCCESS";
      } else if (s === "failed") {
        await prisma.transaction.updateMany({
          where: { id: tx.id, status: "PENDING" },
          data: { status: "FAILED", metadata: JSON.stringify({ ...readMeta(tx.metadata), statusCheck: res }) },
        });
        status = "FAILED";
      }
    }
  }
  if (status === "SUCCESS") {
    await prisma.crmAutoRenew.update({
      where: { id: row.id },
      data: { lastPaymentId: null, lastError: null, lastOrderId: await orderIdForPayment(tx.id) },
    });
    return "SUCCESS";
  }
  if (status === "FAILED") {
    // Rədd callback ilə (/result) gəlibsə kod metadata.result-dadır — qəti rəddə kart söndürülür, təkrar YOX.
    const fresh = await prisma.transaction.findUnique({ where: { id: tx.id }, select: { metadata: true } });
    const freshMeta = readMeta(fresh?.metadata ?? null);
    const result = (freshMeta.result ?? freshMeta.statusCheck) as Record<string, unknown> | undefined;
    if (row.savedCard && result && classifyCardDecline(result.code, result.message) === "HARD") {
      await prisma.crmAutoRenew.update({ where: { id: row.id }, data: { lastPaymentId: null } });
      await retireCard(row.savedCard.id, "DECLINED", String(result.code ?? result.message ?? "DECLINED").slice(0, 120));
      declined.code = result.code;
      return "DECLINED";
    }
    await prisma.crmAutoRenew.update({
      where: { id: row.id },
      data: { lastPaymentId: null, renewedForEnd: null, lastError: "CARD_FAILED" },
    });
    row.renewedForEnd = null;
    return "FAILED";
  }
  if (Date.now() - tx.createdAt.getTime() > NO_RESULT_GIVE_UP_MS) {
    // 48 saatda nə callback, nə status gəlib. Dövr AÇILMIR (renewedForEnd qalır) — pul tutulubsa ikinci dəfə
    // tutulmasın; müştəriyə əl ilə ödəmə linki gedir, admin Epoint kabinetində yoxlayır.
    await prisma.transaction.updateMany({
      where: { id: tx.id, status: "PENDING" },
      data: { status: "FAILED", metadata: JSON.stringify({ ...readMeta(tx.metadata), error: "NO_RESULT_48H" }) },
    });
    await prisma.crmAutoRenew.update({ where: { id: row.id }, data: { lastPaymentId: null, lastError: "CARD_FAILED" } });
    stats.errors.push(`card-pending ${row.id}: ödəniş ${tx.id} 48 saatda nəticəsiz — FAILED, Epoint kabinetində yoxla`);
    return "GAVE_UP";
  }
  stats.errors.push(`card-pending ${row.id}: ödəniş ${tx.id} hələ PENDING`);
  return "PENDING";
}

export async function processCardRow(
  row: CardAutoRow,
  item: CrmSubscriptionItem,
  decision: "DUE" | "WAIT" | "DONE" | "BLOCKED",
  stats: CardStats,
  setState: SetState,
): Promise<"RENEWED" | undefined> {
  if (!(await savedCardsEnabled())) {
    stats.errors.push(`card ${row.id}: kartla avtomatik uzatma admin paneldə söndürülüb — kartdan tutulmadı`);
    return;
  }
  if (row.lastPaymentId) {
    const declined: { code?: unknown } = {};
    const r = await resolveInFlight(row, stats, declined);
    if ((r === "GAVE_UP" || r === "DECLINED") && item.endDate) {
      await alertOnce(
        row,
        `${r === "DECLINED" ? "declined" : "failed"}:${item.endDate}`,
        cardFailedText({
          phone: row.phone,
          ref: row.ref,
          title: item.title,
          card: cardLabel(row.savedCard?.mask),
          endDate: item.endDate,
          reason: r === "DECLINED" ? declineReasonAz(declined.code) : "bankdan cavab gəlmədi",
          willRetry: false,
        }),
        stats,
      );
    }
    if (r !== "NONE" && r !== "FAILED") return;
  }
  if (decision === "DONE" || !item.endDate) return;
  if (decision === "BLOCKED") {
    if (item.blockedReason === "OPEN_RENEWAL" || item.blockedReason === "PENDING") return;
    if (row.lastError !== "NOT_RENEWABLE") await setState(row.id, { lastError: "NOT_RENEWABLE" });
    return;
  }
  const endDate = item.endDate;
  const options = item.renewal?.options ?? [];
  const step = cardChargeStep({
    daysLeft: item.daysLeft,
    endDate,
    renewable: !item.blockedReason && options.length > 0,
    due: decision === "DUE",
    noticeForEnd: row.noticeForEnd,
    noticeSentAt: row.noticeSentAt,
  });
  if (step === "WAIT") return;

  const card = row.savedCard;
  if (!card || card.status !== "ACTIVE" || card.userId !== row.userId || !card.epointCardId) {
    await setState(row.id, { lastError: "CARD" });
    await alertOnce(row, `card:${endDate}`, cardMissingText({ phone: row.phone, ref: row.ref, title: item.title, endDate }), stats);
    return;
  }
  const label = cardLabel(card.mask);

  // Razılıq konkret müddətə verilib — müddət yoxdursa başqa müddətə keçilmir (balansdakından fərqli olaraq).
  const option = options.find((o) => o.months === row.months);
  if (!option) {
    if (row.lastError !== "PRICE") await setState(row.id, { lastError: "PRICE" });
    return;
  }
  const priceUp = async (newCents: number) => {
    await setState(row.id, { lastError: "PRICE_UP" });
    await alertOnce(
      row,
      `price:${endDate}:${newCents}`,
      priceUpText({ phone: row.phone, ref: row.ref, title: item.title, endDate, approvedCents: row.approvedChargeCents ?? 0, newCents }),
      stats,
    );
  };
  const listCharge = renewalCharge(option.priceAzn).chargeCents;
  if (row.approvedChargeCents == null || listCharge > row.approvedChargeCents) return void (await priceUp(listCharge));

  if (step === "NOTICE") {
    const sent = await sendAutoRenewWhatsApp(
      row.phone,
      cardNoticeText({ phone: row.phone, ref: row.ref, title: item.title, card: label, endDate, months: row.months, chargeCents: listCharge }),
    );
    if (!sent.ok) {
      // Xəbərdarlıq getməyibsə TUTULMUR — sabah yenidən cəhd olunur.
      stats.errors.push(`card-notice ${row.id}: ${sent.error}`);
      return;
    }
    await prisma.crmAutoRenew.update({
      where: { id: row.id },
      data: { noticeForEnd: endDate, noticeSentAt: new Date(), ...(row.lastError === "PRICE_UP" ? { lastError: null } : {}) },
    });
    stats.notices += 1;
    return;
  }

  // ── CHARGE ──
  const open = await prisma.crmRenewalOrder.findFirst({
    where: { phone: row.phone, ref: row.ref, status: "PENDING" },
    select: { id: true },
  });
  if (open) return;

  let quote;
  try {
    quote = await quoteCrmRenewal({ phone: row.phone, ref: row.ref, months: row.months });
  } catch (e) {
    const notRenewable = e instanceof CrmRenewalError && (e.status === 404 || e.status === 409);
    await setState(row.id, { lastError: notRenewable ? "NOT_RENEWABLE" : "CRM" });
    if (!notRenewable) stats.errors.push(`card-quote ${row.id}: ${e instanceof Error ? e.message : String(e)}`);
    return;
  }
  const charge = renewalCharge(quote.priceAzn);
  if (charge.chargeCents > row.approvedChargeCents) return void (await priceUp(charge.chargeCents));

  const claim = await prisma.crmAutoRenew.updateMany({
    where: { id: row.id, enabled: true, lastPaymentId: null, OR: [{ renewedForEnd: null }, { renewedForEnd: { not: endDate } }] },
    data: { renewedForEnd: endDate, lastAttemptAt: new Date() },
  });
  if (claim.count !== 1) return;

  const orderCode = `HON-${randomBytes(3).toString("hex").toUpperCase()}`;
  const now = new Date().toISOString();
  const metadata: CrmRenewalPaymentMetadata & { autoRenewId: string; savedCardId: string; initiatedBy: "merchant" } = {
    gateway: "epoint-card",
    flow: CRM_RENEWAL_FLOW,
    orderCode,
    createdAt: now,
    autoRenewId: row.id,
    savedCardId: card.id,
    initiatedBy: "merchant",
    renewal: {
      ref: row.ref,
      kind: quote.kind,
      title: quote.title,
      months: quote.months,
      priceCents: charge.priceCents,
      serviceFeeCents: charge.serviceFeeCents,
      topUpCents: charge.topUpCents,
      chargeCents: charge.chargeCents,
      phoneE164: row.phone,
      quotedAt: now,
      newEndDate: quote.newEndDate,
    },
  };
  const payment = await prisma.transaction.create({
    data: {
      userId: row.userId,
      type: EPOINT_CART_PAYMENT_TYPE,
      status: "PENDING",
      amountAznCents: charge.chargeCents,
      orderCode,
      metadata: JSON.stringify(metadata),
    },
  });
  await prisma.crmAutoRenew.update({ where: { id: row.id }, data: { lastPaymentId: payment.id } });

  const amountAzn = Number((charge.chargeCents / 100).toFixed(2));
  let res: { ok: true; body: EpointResultData } | { ok: false; error: string };
  if (epointMock()) {
    res = { ok: true, body: { status: "success", code: "000", transaction: `mock-${payment.id}`, amount: amountAzn, order_id: payment.id } };
  } else {
    const config = getEpointConfig();
    if (!config) {
      res = { ok: false, error: "EPOINT_NOT_CONFIGURED" };
    } else {
      const r = await chargeEpointSavedCard(
        {
          public_key: config.publicKey,
          language: "az",
          card_id: card.epointCardId,
          order_id: payment.id,
          amount: amountAzn,
          currency: "AZN",
          description: `Honsell avtomatik uzatma ${orderCode}: ${quote.title} — ${quote.months} ay`,
        },
        config.privateKey,
        { useRecurring: (await getSavedCardsConfig()).recurring },
      );
      res = r.ok ? { ok: true, body: r.body } : { ok: false, error: r.error };
    }
  }

  if (!res.ok) {
    // Nəticə bilinmir — PENDING qalır, claim açıq qalmır (lastPaymentId) → yeni cəhd yoxdur.
    await prisma.transaction.update({ where: { id: payment.id }, data: { metadata: JSON.stringify({ ...metadata, transportError: res.error }) } });
    await setState(row.id, { lastError: "CARD_PENDING" });
    stats.errors.push(`card-charge ${row.id}: nəticə bilinmir (${res.error}) — ödəniş ${payment.id} PENDING`);
    return;
  }

  const body = res.body;
  const withEpoint = { ...metadata, epoint: { transaction: body.transaction ?? null, status: body.status ?? null, code: body.code ?? null } };
  await prisma.transaction.update({ where: { id: payment.id }, data: { metadata: JSON.stringify(withEpoint) } });

  if (epointResultIsSuccess(body)) {
    const paid = readEpointAmountCents(body);
    if (paid != null && paid !== charge.chargeCents) {
      await setState(row.id, { lastError: "CARD_PENDING" });
      stats.errors.push(`card-charge ${row.id}: MƏBLƏĞ FƏRQİ (gözlənilən ${charge.chargeCents}, Epoint ${paid}) — ödəniş ${payment.id} admin yoxlamalıdır`);
      return;
    }
    const fresh = await prisma.transaction.findUniqueOrThrow({ where: { id: payment.id } });
    const fin = await finalizeEpointCheckoutPayment(fresh, body);
    if (!fin.ok && fin.reason !== "ALREADY_PROCESSED") {
      stats.errors.push(`card-finalize ${row.id}: ${fin.reason}`);
      return;
    }
    await prisma.crmAutoRenew.update({
      where: { id: row.id },
      data: { lastPaymentId: null, lastError: null, lastOrderId: await orderIdForPayment(payment.id), months: quote.months },
    });
    await prisma.savedCard.update({ where: { id: card.id }, data: { lastUsedAt: new Date(), lastError: null } });
    stats.charged += 1;
    const sent = await sendAutoRenewWhatsApp(
      row.phone,
      cardReceiptText({
        phone: row.phone,
        ref: row.ref,
        title: quote.title,
        card: label,
        months: quote.months,
        chargeCents: charge.chargeCents,
        orderCode,
        newEndDate: quote.newEndDate ?? null,
      }),
    );
    if (!sent.ok) stats.errors.push(`card-receipt ${row.id}: ${sent.error}`);
    return "RENEWED";
  }

  // ── Rədd ──
  await prisma.transaction.updateMany({
    where: { id: payment.id, status: "PENDING" },
    data: { status: "FAILED", metadata: JSON.stringify({ ...withEpoint, result: body, resultReceivedAt: new Date().toISOString() }) },
  });
  await prisma.crmAutoRenew.update({
    where: { id: row.id },
    data: { lastPaymentId: null, renewedForEnd: row.renewedForEnd },
  });
  stats.failed += 1;
  const kind = classifyCardDecline(body.code, body.message);
  const reason = declineReasonAz(body.code);
  if (kind === "HARD") {
    // Kart sxemləri qəti rəddən sonra təkrar cəhdi qadağan edir — kart söndürülür, avtomatik uzatmalar bağlanır.
    await retireCard(card.id, "DECLINED", String(body.code ?? body.message ?? "DECLINED").slice(0, 120));
    await alertOnce(row, `declined:${endDate}`, cardFailedText({ phone: row.phone, ref: row.ref, title: item.title, card: label, endDate, reason, willRetry: false }), stats);
    return;
  }
  if (kind === "MERCHANT") {
    stats.errors.push(`card-charge ${row.id}: tacir tərəfi rədd (${String(body.code ?? "")} ${String(body.message ?? "")}) — Epoint ayarlarını yoxla`);
  }
  await setState(row.id, { lastError: "CARD_FAILED" });
  const willRetry = (item.daysLeft ?? 0) - 1 >= -AUTO_RENEW_GRACE_DAYS;
  await alertOnce(row, `failed:${endDate}`, cardFailedText({ phone: row.phone, ref: row.ref, title: item.title, card: label, endDate, reason, willRetry }), stats);
}
