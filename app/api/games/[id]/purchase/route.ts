import { meetsMinOrder, minOrderMessage } from "@/lib/cartLimits";
import { cartServiceFeeCents } from "@/lib/cartServiceFee";
import { isSellableGameStore } from "@/lib/storeScope";
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { computeDisplayPrice, getSettings } from "@/lib/pricing";
import { applyFlashDeal, getFlashDealOverrides } from "@/lib/flashDeals";
import { getEffectiveTier } from "@/lib/customerTier";
import {
  applyCashbackToBalance,
  getLifetimeSpendAznForLoyalty,
} from "@/lib/loyaltyCashback";
import { notifyOwnerSale } from "@/lib/ownerSale";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({})) as {
    paymentSource?: string;
    psnAccountId?: string | null;
  };
  const paymentSource: "wallet" | "referral" =
    body.paymentSource === "referral" ? "referral" : "wallet";

  const game = await prisma.game.findUnique({ where: { id: params.id } });
  if (!game || !game.isActive || !isSellableGameStore(game.store)) {
    return NextResponse.json({ error: "Game not found" }, { status: 404 });
  }

  const settings = await getSettings();
  // Ana səhifədəki kampaniya (flash deal) qiyməti varsa, birbaşa alışda da o tutulur.
  const flashDeals = await getFlashDealOverrides([game.id]);
  const price = applyFlashDeal(computeDisplayPrice(game, settings), flashDeals.get(game.id));
  const priceCents = Math.round(price.finalAzn * 100);
  // Birbaşa alış səbətin minimum məbləğ qaydasını keçməsin (lib/cartLimits.ts).
  if (!meetsMinOrder(priceCents)) {
    return NextResponse.json({ error: minOrderMessage(priceCents), code: "MIN_ORDER" }, { status: 400 });
  }
  // 3% xidmət haqqı — səbətdəki kimi cüzdan/referal ödənişinə də gəlir (lib/cartServiceFee.ts).
  // Fulfillment, cashback və PURCHASE sətri haqqsız qiymətlədir.
  const serviceFeeCents = cartServiceFeeCents(priceCents);
  const debitCents = priceCents + serviceFeeCents;
  const savingsCents =
    price.originalAzn != null
      ? Math.max(0, Math.round(price.originalAzn * 100) - priceCents)
      : 0;

  if (paymentSource === "referral") {
    if (user.referralBalanceCents < debitCents) {
      return NextResponse.json({ error: "Referal balansı kifayət etmir." }, { status: 402 });
    }
  } else if (user.walletBalance < debitCents) {
    return NextResponse.json({ error: "Cüzdan balansı kifayət etmir." }, { status: 402 });
  }

  const payTag = paymentSource === "referral" ? "REFERRAL" : "WALLET";

  const psnId =
    typeof body.psnAccountId === "string" && body.psnAccountId.trim() !== ""
      ? body.psnAccountId.trim()
      : null;
  if (!psnId) {
    return NextResponse.json(
      { error: "PSN hesabını seçin (psnAccountId)." },
      { status: 400 }
    );
  }
  const psnBelongs = await prisma.psnAccount.findFirst({
    where: { id: psnId, userId: user.id },
    select: { id: true },
  });
  if (!psnBelongs) {
    return NextResponse.json({ error: "PSN hesabı tapılmadı." }, { status: 400 });
  }

  const orderCode = `HON-${randomBytes(3).toString("hex").toUpperCase()}`;

  const spentAzn = await getLifetimeSpendAznForLoyalty(prisma, user.id);
  const effTier = await getEffectiveTier(user.id, spentAzn);
  const loyalty = {
    label: effTier?.displayName ?? effTier?.name ?? "",
    cashbackPct: effTier?.cashbackPct ?? 0,
  };
  const loyaltyCashbackCents =
    loyalty.cashbackPct > 0 ? Math.round((priceCents * loyalty.cashbackPct) / 100) : 0;

  const result = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data:
        paymentSource === "referral"
          ? { referralBalanceCents: { decrement: debitCents } }
          : { walletBalance: { decrement: debitCents } },
    });
    if (serviceFeeCents > 0) {
      await tx.transaction.create({
        data: {
          userId: user.id,
          type: "SERVICE_FEE",
          status: "SUCCESS",
          amountAznCents: -serviceFeeCents,
          metadata: JSON.stringify({ paymentSource: payTag, orderCode, baseCents: priceCents }),
        },
      });
    }
    const purchase = await tx.transaction.create({
      data: {
        userId: user.id,
        type: "PURCHASE",
        status: "PENDING",
        amountAznCents: -priceCents,
        savingsAznCents: savingsCents,
        gameId: game.id,
        psnAccountId: psnId,
        metadata: JSON.stringify({
          paymentSource: payTag,
          manualDelivery: true,
          fulfillmentStage: "NEW",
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
        sourcePurchaseIds: [purchase.id],
        sourceServiceOrderIds: [],
        orderCode,
      });
    }

    return { purchase, commissionCents: 0, loyaltyCashbackCents, cashbackPct: loyalty.cashbackPct };
  });

  notifyOwnerSale({
    key: orderCode,
    orderCode,
    userId: user.id,
    items: [{ title: game.title, qty: 1, amountCents: priceCents }],
    totalCents: debitCents,
    feeCents: serviceFeeCents,
    paid: { source: payTag },
  });

  let newWalletCents = user.walletBalance;
  let newReferralCents = user.referralBalanceCents;
  if (paymentSource === "referral") {
    newWalletCents = user.walletBalance;
    newReferralCents = user.referralBalanceCents - debitCents;
  } else {
    newWalletCents = user.walletBalance - debitCents;
    newReferralCents = user.referralBalanceCents;
  }

  const prevCb = user.cashbackBalanceCents ?? 0;

  return NextResponse.json({
    ok: true,
    orderCode,
    pendingFulfillment: true,
    paymentSourceUsed: paymentSource,
    purchaseId: result.purchase.id,
    paidAzn: debitCents / 100,
    serviceFeeAzn: serviceFeeCents / 100,
    commissionPaidAzn: result.commissionCents / 100,
    newWalletBalanceAzn: newWalletCents / 100,
    newReferralBalanceAzn: newReferralCents / 100,
    cashbackAzn: result.loyaltyCashbackCents / 100,
    cashbackPct: result.cashbackPct,
    newCashbackBalanceAzn: (prevCb + result.loyaltyCashbackCents) / 100,
  });
}
