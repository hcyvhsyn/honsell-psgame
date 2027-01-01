import "server-only";
import { prisma } from "@/lib/prisma";
import type { EpointResultData } from "@/lib/epoint";
import { EPOINT_CART_PAYMENT_TYPE } from "@/lib/epointCartCheckout";
import { EPOINT_MIN_CHARGE_AZN_CENTS } from "@/lib/cartLimits";
import { sendAdminOrderNotification } from "@/lib/resend";
import { notifyOwnerSale } from "@/lib/ownerSale";
import { adventExpiresAt, type AdventDraft } from "@/lib/adventShared";
import {
  insertAdventCalendar,
  insertAdventPurchaseRow,
  newAdventOrderCode,
  newAdventToken,
  type AdventQuote,
} from "@/lib/advent";

/**
 * Advent təqviminin KART ödənişi: `Transaction` (type CHECKOUT_PAYMENT, metadata.flow = "advent-checkout").
 * `/result` və admin reconcile lib/epointCheckoutDispatch.ts vasitəsilə `finalizeAdventPayment`-ə gəlir.
 *
 * Başlanğıcda təqvim PENDING_PAYMENT yaranır (qutular və qiymətlər artıq dondurulub). Uğurlu callback:
 * ödəniş PENDING→SUCCESS (dəqiq bir dəfə), təqvim → ACTIVE (paidAt, expiresAt), alıcının sifariş sətri,
 * min 5 AZN round-up fərqi cüzdana. Cron 24 saatdan sonra ödənilməmiş təqvimi CANCELLED edir — gec gələn
 * uğurlu callback onu yenə aktivləşdirir (pul alınıbsa təqvim mütləq açılmalıdır).
 */
export const ADVENT_CHECKOUT_FLOW = "advent-checkout";

export type AdventPaymentMetadata = {
  gateway: "epoint";
  flow: typeof ADVENT_CHECKOUT_FLOW;
  orderCode: string;
  createdAt: string;
  advent: {
    calendarId: string;
    token: string;
    boxCount: number;
    subtotalCents: number;
    serviceFeeCents: number;
    chargeCents: number;
    topUpCents: number;
  };
  epoint?: Record<string, unknown>;
};

export function parseAdventPaymentMetadata(value: string | null): AdventPaymentMetadata | null {
  if (!value) return null;
  try {
    const p = JSON.parse(value) as Partial<AdventPaymentMetadata>;
    if (p.flow !== ADVENT_CHECKOUT_FLOW || !p.advent || typeof p.orderCode !== "string") return null;
    if (typeof p.advent.calendarId !== "string" || !Number.isInteger(p.advent.chargeCents)) return null;
    return p as AdventPaymentMetadata;
  } catch {
    return null;
  }
}

export function isAdventPayment(metadata: string | null): boolean {
  return parseAdventPaymentMetadata(metadata) != null;
}

/** Kartdan tutulan: cəm + haqq, Epoint minimumundan (5 ₼) azdırsa 5 ₼ — fərq cüzdana. */
export function adventCardCharge(totalCents: number) {
  const chargeCents = Math.max(totalCents, EPOINT_MIN_CHARGE_AZN_CENTS);
  return { chargeCents, topUpCents: chargeCents - totalCents };
}

/** PENDING_PAYMENT təqvim + PENDING ödəniş sətri, bir tranzaksiyada. Epoint sorğusunu route edir. */
export async function startAdventCardPayment(
  buyer: { id: string; name: string | null },
  draft: AdventDraft,
  quote: AdventQuote,
) {
  const { subtotalCents, serviceFeeCents, totalCents } = quote.totals;
  const { chargeCents, topUpCents } = adventCardCharge(totalCents);
  const token = newAdventToken();
  const orderCode = newAdventOrderCode();

  return prisma.$transaction(async (tx) => {
    const cal = await insertAdventCalendar(tx, {
      draft,
      quote,
      buyer,
      token,
      orderCode,
      status: "PENDING_PAYMENT",
      paymentSource: "EPOINT",
      chargedCents: chargeCents,
      paidAt: null,
    });
    const metadata: AdventPaymentMetadata = {
      gateway: "epoint",
      flow: ADVENT_CHECKOUT_FLOW,
      orderCode,
      createdAt: new Date().toISOString(),
      advent: {
        calendarId: cal.id,
        token: cal.token,
        boxCount: quote.lines.length,
        subtotalCents,
        serviceFeeCents,
        chargeCents,
        topUpCents,
      },
    };
    const payment = await tx.transaction.create({
      data: {
        userId: buyer.id,
        type: EPOINT_CART_PAYMENT_TYPE,
        status: "PENDING",
        amountAznCents: chargeCents,
        orderCode,
        metadata: JSON.stringify(metadata),
      },
      select: { id: true },
    });
    await tx.adventCalendar.update({ where: { id: cal.id }, data: { paymentTransactionId: payment.id } });
    return { paymentId: payment.id, calendarId: cal.id, token: cal.token, orderCode, chargeCents, metadata };
  });
}

type PaymentTx = { id: string; userId: string; type: string; amountAznCents: number; metadata: string | null };

export async function finalizeAdventPayment(
  payment: PaymentTx,
  resultPayload: EpointResultData,
): Promise<{ ok: true; orderCode: string } | { ok: false; reason: string }> {
  const meta = parseAdventPaymentMetadata(payment.metadata);
  if (!meta) return { ok: false, reason: "ADVENT_METADATA_INVALID" };
  const a = meta.advent;
  const now = new Date();

  const done = await prisma.$transaction(async (tx) => {
    const upd = await tx.transaction.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: {
        status: "SUCCESS",
        metadata: JSON.stringify({ ...meta, result: resultPayload, resultReceivedAt: now.toISOString() }),
      },
    });
    if (upd.count !== 1) return false;

    const act = await tx.adventCalendar.updateMany({
      where: { id: a.calendarId, status: { in: ["PENDING_PAYMENT", "CANCELLED"] } },
      data: { status: "ACTIVE", paidAt: now, expiresAt: adventExpiresAt(now) },
    });
    if (act.count !== 1) {
      // Təqvim gözlənilməz vəziyyətdədir — pul alınıb, admin görməlidir (ödəniş SUCCESS qalır).
      console.error("[advent] finalize: calendar not activatable", a.calendarId);
    }

    await insertAdventPurchaseRow(tx, {
      userId: payment.userId,
      calendarId: a.calendarId,
      orderCode: meta.orderCode,
      subtotalCents: a.subtotalCents,
      boxCount: a.boxCount,
      paymentSource: "EPOINT",
    });

    if (a.topUpCents > 0) {
      await tx.user.update({ where: { id: payment.userId }, data: { walletBalance: { increment: a.topUpCents } } });
      await tx.transaction.create({
        data: {
          userId: payment.userId,
          type: "DEPOSIT",
          status: "SUCCESS",
          amountAznCents: a.topUpCents,
          metadata: JSON.stringify({
            kind: "ADVENT_MIN_ROUNDUP",
            paymentSource: "EPOINT",
            orderCode: meta.orderCode,
            epointPaymentId: payment.id,
            chargedCents: a.chargeCents,
          }),
        },
      });
    }
    return true;
  });
  if (!done) return { ok: false, reason: "ALREADY_PROCESSED" };

  void notifyAdminAdventPurchase(payment.userId, meta.orderCode, a.calendarId, "epoint");
  return { ok: true, orderCode: meta.orderCode };
}

/** Admin e-poçtu — qutuların siyahısı ilə. Heç vaxt throw etmir. */
export async function notifyAdminAdventPurchase(
  userId: string,
  orderCode: string,
  calendarId: string,
  paymentSource: "wallet" | "epoint",
) {
  try {
    const [user, cal] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } }),
      prisma.adventCalendar.findUnique({
        where: { id: calendarId },
        select: {
          chargedCents: true,
          serviceFeeCents: true,
          boxes: { orderBy: { position: "asc" }, select: { position: true, kind: true, titleSnap: true, priceAznCents: true } },
        },
      }),
    ]);
    if (!cal) return;
    // `chargedCents` kartda 5 ₼ minimumunu da daşıyır — alışın özü qutular + haqqdır
    const totalCents = cal.boxes.reduce((sum, b) => sum + b.priceAznCents, 0) + cal.serviceFeeCents;
    notifyOwnerSale({
      key: orderCode,
      orderCode,
      userId,
      items: cal.boxes
        .filter((b) => b.kind !== "MESSAGE")
        .map((b) => ({ title: `Advent #${b.position} ${b.titleSnap}`, qty: 1, amountCents: b.priceAznCents })),
      totalCents,
      feeCents: cal.serviceFeeCents,
      paid:
        paymentSource === "epoint"
          ? { source: "EPOINT", cardChargedCents: cal.chargedCents, toBalanceCents: Math.max(0, cal.chargedCents - totalCents) }
          : { source: "WALLET" },
    });
    await sendAdminOrderNotification({
      orderCode,
      userEmail: user?.email ?? "—",
      userName: user?.name ?? null,
      totalAzn: cal.chargedCents / 100,
      paymentSource,
      items: [
        ...cal.boxes
          .filter((b) => b.kind !== "MESSAGE")
          .map((b) => ({ kind: "ADVENT", title: `#${b.position} ${b.titleSnap}`, qty: 1, lineAzn: b.priceAznCents / 100 })),
        ...(cal.serviceFeeCents > 0
          ? [{ kind: "SERVICE_FEE", title: "Xidmət haqqı (3%)", qty: 1, lineAzn: cal.serviceFeeCents / 100 }]
          : []),
      ],
    });
  } catch (e) {
    console.error("[advent] admin bildirişi", e);
  }
}
