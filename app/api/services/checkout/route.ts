import { countsTowardMinOrder, meetsMinOrder, minOrderMessage } from "@/lib/cartLimits";
import { cartServiceFeeCents } from "@/lib/cartServiceFee";
import { isSellableServiceType } from "@/lib/storeScope";
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getEffectiveTier } from "@/lib/customerTier";
import {
  applyCashbackToBalance,
  getLifetimeSpendAznForLoyalty,
} from "@/lib/loyaltyCashback";
import {
  recordPurchaseSpend,
  recordSuccessfulInvite,
} from "@/lib/referralCycle";
import { awardStreamingReferralCommission } from "@/lib/streamingReferral";
import { notifyOwnerSale } from "@/lib/ownerSale";
import { serviceProductTitle } from "@/lib/serviceProductTitle";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const { serviceProductId, psnAccountId, metadata } = body;

  const paymentSource: "wallet" | "referral" =
    body.paymentSource === "referral" ? "referral" : "wallet";
  const payTag = paymentSource === "referral" ? "REFERRAL" : "WALLET";

  if (!serviceProductId) return NextResponse.json({ error: "Xidmət seçilməyib." }, { status: 400 });

  const sp = await prisma.serviceProduct.findUnique({ where: { id: serviceProductId } });
  if (!sp || !sp.isActive || !isSellableServiceType(sp.type)) return NextResponse.json({ error: "Xidmət tapılmadı və ya aktiv deyil." }, { status: 404 });

  const price = sp.priceAznCents;
  // Birbaşa alış səbətin minimum məbləğ qaydasını keçməsin (lib/cartLimits.ts) —
  // yalnız PlayStation xidmətlərində; abunəliklər (STREAMING/PLATFORM) azaddır.
  const minOrderCents = countsTowardMinOrder(sp.type) ? price : 0;
  if (!meetsMinOrder(minOrderCents)) {
    return NextResponse.json({ error: minOrderMessage(minOrderCents), code: "MIN_ORDER" }, { status: 400 });
  }
  // 3% xidmət haqqı — səbətdəki kimi cüzdan/referal ödənişinə də gəlir (lib/cartServiceFee.ts).
  // Sifariş sətri, komissiya və cashback haqqsız qiymətlədir.
  const serviceFeeCents = cartServiceFeeCents(price);
  const debitCents = price + serviceFeeCents;
  if (paymentSource === "referral") {
    if (user.referralBalanceCents < debitCents) {
      return NextResponse.json({ error: "Referal balansı kifayət etmir." }, { status: 400 });
    }
  } else if (user.walletBalance < debitCents) {
    return NextResponse.json({ error: "Balans kifayət etmir." }, { status: 400 });
  }

  const debitPayload =
    paymentSource === "referral"
      ? { referralBalanceCents: { decrement: debitCents } }
      : { walletBalance: { decrement: debitCents } };

  const baseMeta =
    typeof metadata === "object" && metadata !== null && !Array.isArray(metadata)
      ? (metadata as Record<string, unknown>)
      : {};

  const orderCode = `HON-${randomBytes(3).toString("hex").toUpperCase()}`;

  const spentAzn = await getLifetimeSpendAznForLoyalty(prisma, user.id);
  const effTier = await getEffectiveTier(user.id, spentAzn);
  const loyalty = {
    label: effTier?.displayName ?? effTier?.name ?? "",
    cashbackPct: effTier?.cashbackPct ?? 0,
  };
  const loyaltyCashbackCents =
    loyalty.cashbackPct > 0 ? Math.round((price * loyalty.cashbackPct) / 100) : 0;
  const prevCashback = user.cashbackBalanceCents ?? 0;

  // Haqqın audit sətri (səbətdəki kimi) — balansdan sifariş sətrindən artıq tutulan hissə.
  type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
  const recordServiceFee = async (tx: Tx) => {
    if (serviceFeeCents <= 0) return;
    await tx.transaction.create({
      data: {
        userId: user.id,
        type: "SERVICE_FEE",
        status: "SUCCESS",
        amountAznCents: -serviceFeeCents,
        metadata: JSON.stringify({ paymentSource: payTag, orderCode, baseCents: price }),
      },
    });
  };

  const notifyOwner = () =>
    notifyOwnerSale({
      key: orderCode,
      orderCode,
      userId: user.id,
      items: [{ title: serviceProductTitle(sp) || sp.title, qty: 1, amountCents: price }],
      totalCents: debitCents,
      feeCents: serviceFeeCents,
      paid: { source: payTag },
    });

  // TRY_BALANCE -> instant fulfilment və ya gözləmə
  if (sp.type === "TRY_BALANCE") {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const sc = await tx.serviceCode.findFirst({
          where: { serviceProductId: sp.id, isUsed: false },
          orderBy: { createdAt: "asc" },
        });

        await tx.user.update({
          where: { id: user.id },
          data: debitPayload,
        });
        await recordServiceFee(tx);

        if (!sc) {
          const svcRow = await tx.transaction.create({
            data: {
              userId: user.id,
              type: "SERVICE_PURCHASE",
              status: "PENDING",
              amountAznCents: -price,
              serviceProductId: sp.id,
              psnAccountId: psnAccountId || null,
              metadata: JSON.stringify({
                ...baseMeta,
                kind: "TRY_BALANCE",
                reason: "OUT_OF_STOCK",
                paymentSource: payTag,
                orderCode,
              }),
            },
          });
          if (loyaltyCashbackCents > 0) {
            await applyCashbackToBalance(tx, {
              userId: user.id,
              cashbackCents: loyaltyCashbackCents,
              tierLabel: loyalty.label,
              cashbackPct: loyalty.cashbackPct,
              sourcePurchaseIds: [],
              sourceServiceOrderIds: [svcRow.id],
              orderCode,
            });
          }
          return {
            pending: true as const,
            code: null as string | null,
            orderCode,
            cashbackCents: loyaltyCashbackCents,
          };
        }

        await tx.serviceCode.update({
          where: { id: sc.id },
          data: { isUsed: true },
        });

        const svcRow = await tx.transaction.create({
          data: {
            userId: user.id,
            type: "SERVICE_PURCHASE",
            status: "SUCCESS",
            amountAznCents: -price,
            serviceProductId: sp.id,
            serviceCodeId: sc.id,
            psnAccountId: psnAccountId || null,
            metadata: JSON.stringify({
              ...baseMeta,
              tryAmount: (sp.metadata as Record<string, unknown>)?.tryAmount,
              kind: "TRY_BALANCE",
              paymentSource: payTag,
              orderCode,
            }),
          },
        });

        const cm = await awardStreamingReferralCommission(tx, {
          sourceTransactionId: svcRow.id,
          buyerUserId: user.id,
          serviceProductId: sp.id,
          lineCents: price,
          target: { type: "GIFT_CARDS" },
          kind: "TRY_BALANCE",
        });

        try {
          await recordPurchaseSpend(tx, user.id, price);
          if (cm?.referredById) {
            await recordSuccessfulInvite(tx, cm.referredById, user.id);
          }
        } catch (err) {
          console.error("referral cycle bookkeeping failed", err);
        }

        if (loyaltyCashbackCents > 0) {
          await applyCashbackToBalance(tx, {
            userId: user.id,
            cashbackCents: loyaltyCashbackCents,
            tierLabel: loyalty.label,
            cashbackPct: loyalty.cashbackPct,
            sourcePurchaseIds: [],
            sourceServiceOrderIds: [svcRow.id],
            orderCode,
          });
        }

        return {
          pending: false as const,
          code: sc.code,
          orderCode,
          cashbackCents: loyaltyCashbackCents,
        };
      });

      notifyOwner();
      return NextResponse.json({
        ok: true,
        ...result,
        paymentSourceUsed: paymentSource,
        cashbackPct: loyalty.cashbackPct,
        cashbackAzn: result.cashbackCents / 100,
        newCashbackBalanceAzn: (prevCashback + result.cashbackCents) / 100,
      });
    } catch {
      return NextResponse.json({ error: "Gözlənilməz xəta baş verdi." }, { status: 500 });
    }
  }

  try {
    let earnedCashback = 0;
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: debitPayload,
      });
      await recordServiceFee(tx);

      const svcRow = await tx.transaction.create({
        data: {
          userId: user.id,
          type: "SERVICE_PURCHASE",
          status: "PENDING",
          amountAznCents: -price,
          serviceProductId: sp.id,
          psnAccountId: psnAccountId || null,
          metadata: JSON.stringify({
            ...baseMeta,
            paymentSource: payTag,
            orderCode,
          }),
        },
      });
      earnedCashback = loyaltyCashbackCents;
      if (loyaltyCashbackCents > 0) {
        await applyCashbackToBalance(tx, {
          userId: user.id,
          cashbackCents: loyaltyCashbackCents,
          tierLabel: loyalty.label,
          cashbackPct: loyalty.cashbackPct,
          sourcePurchaseIds: [],
          sourceServiceOrderIds: [svcRow.id],
          orderCode,
        });
      }
    });

    notifyOwner();
    return NextResponse.json({
      ok: true,
      orderCode,
      paymentSourceUsed: paymentSource,
      cashbackPct: loyalty.cashbackPct,
      cashbackAzn: earnedCashback / 100,
      newCashbackBalanceAzn: (prevCashback + earnedCashback) / 100,
    });
  } catch {
    return NextResponse.json({ error: "Sifariş yaradıla bilmədi." }, { status: 500 });
  }
}
