import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { addMonthsClamped, readRenewalMonths } from "@/lib/subscriptions";
import { cartServiceFeeCents, withServiceFeeCents } from "@/lib/cartServiceFee";
import {
  sendAdminSubscriptionDigest,
  sendSubscriptionExpiringIn3DaysEmail,
  sendSubscriptionExpiringTomorrowEmail,
  sendSubscriptionRenewalFailedEmail,
  sendSubscriptionRenewedEmail,
} from "@/lib/resend";
import {
  recordPurchaseSpend,
  recordSuccessfulInvite,
} from "@/lib/referralCycle";
import { awardStreamingReferralCommission } from "@/lib/streamingReferral";
import { runCrmAutoRenewals, type CrmAutoRenewStats } from "@/lib/abunelik/autoRenew";
import { notifyOwnerSale } from "@/lib/ownerSale";
import { serviceProductTitle } from "@/lib/serviceProductTitle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Daily cron — runs every day. Three jobs in one pass:
 *
 *  1. Mark already-expired ACTIVE subscriptions → EXPIRED.
 *  2. For ACTIVE+autoRenew subscriptions whose expiresAt is today/tomorrow:
 *     debit wallet, create a renewal Transaction, push expiresAt forward by
 *     `durationMonths`. If wallet is short, send renewal-failed email and let
 *     the row expire.
 *  3. Send "expiring in 3 days" and "expiring tomorrow" notifications (with
 *     low-balance warning if applicable). Email is de-duped via remind*SentAt
 *     fields keyed off the current expiry date.
 *
 * Auth: shared CRON_SECRET via Authorization: Bearer <secret> header.
 * Vercel Cron sets this via the cron config; for AWS / manual invocation,
 * any HTTPS scheduler that can attach a header works.
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const expected = process.env.CRON_SECRET;
  if (expected && auth !== `Bearer ${expected}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrowStart = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);
  const dayAfterTomorrowStart = new Date(startOfDay.getTime() + 2 * 24 * 60 * 60 * 1000);
  const in3DaysEnd = new Date(startOfDay.getTime() + 4 * 24 * 60 * 60 * 1000);

  const stats = {
    expired: 0,
    renewed: 0,
    renewalFailed: 0,
    remind3Sent: 0,
    remind1Sent: 0,
    errors: [] as string[],
  };

  // ── 1. Expire past-due rows ──────────────────────────────────────────────
  const expiredResult = await prisma.subscription.updateMany({
    where: {
      status: "ACTIVE",
      expiresAt: { lt: startOfDay },
    },
    data: { status: "EXPIRED" },
  });
  stats.expired = expiredResult.count;

  // ── 2. Auto-renew rows expiring today or tomorrow ────────────────────────
  const renewCandidates = await prisma.subscription.findMany({
    where: {
      status: "ACTIVE",
      autoRenew: true,
      expiresAt: { gte: startOfDay, lt: dayAfterTomorrowStart },
    },
    include: {
      user: { select: { id: true, email: true, name: true, walletBalance: true } },
      serviceProduct: { select: { id: true, title: true, type: true, metadata: true, priceAznCents: true } },
    },
  });

  for (const sub of renewCandidates) {
    try {
      const productType = sub.serviceProduct.type;
      const isPlatform = productType === "PLATFORM";
      const isEaPlay = productType === "EA_PLAY";
      const durationMonths = readRenewalMonths(
        productType,
        sub.serviceProduct.metadata,
        sub.durationMonths
      );
      const renewalCost = sub.serviceProduct.priceAznCents ?? sub.priceAznCents;
      // 3% xidmət haqqı (lib/cartServiceFee.ts) — cüzdandan qiymət + haqq tutulur. Sifariş sətri, komissiya,
      // referal xərci və Subscription.priceAznCents haqqsız qiymətlədir (səbətdəki kimi).
      const serviceFeeCents = cartServiceFeeCents(renewalCost);
      const debitCents = renewalCost + serviceFeeCents;
      // Komissiya faizi artıq mərkəzi resolver-dən (referrer tier × target)
      // gəlir — köhnə manual `referralPct` ötürülmür.
      const commissionKind: "PS_PLUS" | "PLATFORM" | "EA_PLAY" = isPlatform
        ? "PLATFORM"
        : isEaPlay
          ? "EA_PLAY"
          : "PS_PLUS";

      if (sub.user.walletBalance < debitCents) {
        // Insufficient balance — fail the renewal and notify.
        await sendSubscriptionRenewalFailedEmail({
          email: sub.user.email,
          userName: sub.user.name ?? sub.user.email.split("@")[0],
          productTitle: sub.serviceProduct.title,
          priceAznCents: debitCents,
          walletBalanceCents: sub.user.walletBalance,
        }).catch((err) => stats.errors.push(`renewal-failed-email ${sub.id}: ${err}`));

        await prisma.subscription.update({
          where: { id: sub.id },
          data: { status: "EXPIRED" },
        });
        stats.renewalFailed += 1;
        continue;
      }

      // Atomic: debit wallet, log transaction, extend subscription.
      const newExpiresAt = addMonthsClamped(sub.expiresAt, durationMonths);

      const renewalTxId = await prisma.$transaction(async (ptx) => {
        await ptx.user.update({
          where: { id: sub.userId },
          data: { walletBalance: { decrement: debitCents } },
        });

        if (serviceFeeCents > 0) {
          await ptx.transaction.create({
            data: {
              userId: sub.userId,
              type: "SERVICE_FEE",
              status: "SUCCESS",
              amountAznCents: -serviceFeeCents,
              metadata: JSON.stringify({
                paymentSource: "WALLET",
                autoRenew: true,
                subscriptionId: sub.id,
                baseCents: renewalCost,
              }),
            },
          });
        }

        const renewalTx = await ptx.transaction.create({
          data: {
            userId: sub.userId,
            type: "SERVICE_PURCHASE",
            status: "SUCCESS",
            amountAznCents: -renewalCost,
            serviceProductId: sub.serviceProductId,
            psnAccountId: sub.psnAccountId,
            metadata: JSON.stringify({
              kind: commissionKind,
              autoRenew: true,
              subscriptionId: sub.id,
            }),
          },
        });

        const cm = await awardStreamingReferralCommission(ptx, {
          sourceTransactionId: renewalTx.id,
          buyerUserId: sub.userId,
          serviceProductId: sub.serviceProductId,
          lineCents: renewalCost,
          target: isPlatform
            ? { type: "SERVICE_PRODUCT", serviceProductId: sub.serviceProductId ?? "" }
            : { type: "PS_PLUS" },
          kind: commissionKind,
        });

        try {
          await recordPurchaseSpend(ptx, sub.userId, renewalCost);
          if (cm?.referredById) {
            await recordSuccessfulInvite(ptx, cm.referredById, sub.userId);
          }
        } catch (err) {
          stats.errors.push(`referral-cycle ${sub.id}: ${err}`);
        }

        await ptx.subscription.update({
          where: { id: sub.id },
          data: {
            expiresAt: newExpiresAt,
            priceAznCents: renewalCost,
            durationMonths,
            lastRenewedAt: now,
            lastRenewalTxId: renewalTx.id,
            // Reset reminder cycle for the new expiry.
            remind3SentAt: null,
            remind1SentAt: null,
            lowBalanceSentAt: null,
          },
        });
        return renewalTx.id;
      });

      notifyOwnerSale({
        key: renewalTxId,
        orderCode: null,
        userId: sub.userId,
        auto: true,
        items: [
          {
            title: `${serviceProductTitle(sub.serviceProduct) || sub.serviceProduct.title} — ${durationMonths} ay uzatma`,
            qty: 1,
            amountCents: renewalCost,
          },
        ],
        totalCents: debitCents,
        feeCents: serviceFeeCents,
        paid: { source: "WALLET" },
      });

      await sendSubscriptionRenewedEmail({
        email: sub.user.email,
        userName: sub.user.name ?? sub.user.email.split("@")[0],
        productTitle: sub.serviceProduct.title,
        newExpiresAt,
        amountAznCents: debitCents,
      }).catch((err) => stats.errors.push(`renewed-email ${sub.id}: ${err}`));

      stats.renewed += 1;
    } catch (err) {
      stats.errors.push(`renew ${sub.id}: ${(err as Error).message}`);
    }
  }

  // ── 3. Reminders for ACTIVE rows still in window (NOT renewed above) ─────
  const activeUpcoming = await prisma.subscription.findMany({
    where: {
      status: "ACTIVE",
      expiresAt: { gte: startOfDay, lt: in3DaysEnd },
    },
    include: {
      user: { select: { id: true, email: true, name: true, walletBalance: true } },
      serviceProduct: { select: { title: true, priceAznCents: true } },
    },
  });

  const adminDigest: Array<{
    productTitle: string;
    userEmail: string;
    expiresAt: Date;
    autoRenew: boolean;
    balanceShortfallCents: number | null;
  }> = [];

  for (const sub of activeUpcoming) {
    const expiresAtDay = new Date(sub.expiresAt);
    expiresAtDay.setHours(0, 0, 0, 0);
    const isTomorrow = expiresAtDay.getTime() === tomorrowStart.getTime();
    // Cüzdandan qiymət + 3% haqq tutulacaq — xatırlatma və çatışmazlıq bu cəmlə.
    const renewalCost = withServiceFeeCents(sub.serviceProduct.priceAznCents ?? sub.priceAznCents);
    const shortfall =
      sub.user.walletBalance < renewalCost
        ? renewalCost - sub.user.walletBalance
        : null;

    adminDigest.push({
      productTitle: sub.serviceProduct.title,
      userEmail: sub.user.email,
      expiresAt: sub.expiresAt,
      autoRenew: sub.autoRenew,
      balanceShortfallCents: shortfall,
    });

    // De-dup: only send once per current expiry date.
    const remind3AlreadyForThisExpiry =
      sub.remind3SentAt && sub.remind3SentAt > sub.updatedAt
        ? false
        : !!sub.remind3SentAt &&
          sub.remind3SentAt.getTime() > sub.expiresAt.getTime() - 5 * 24 * 60 * 60 * 1000;

    if (!isTomorrow && !sub.remind3SentAt) {
      try {
        await sendSubscriptionExpiringIn3DaysEmail({
          email: sub.user.email,
          userName: sub.user.name ?? sub.user.email.split("@")[0],
          productTitle: sub.serviceProduct.title,
          expiresAt: sub.expiresAt,
          autoRenew: sub.autoRenew,
          priceAznCents: renewalCost,
          walletBalanceCents: sub.user.walletBalance,
        });
        await prisma.subscription.update({
          where: { id: sub.id },
          data: { remind3SentAt: now },
        });
        stats.remind3Sent += 1;
      } catch (err) {
        stats.errors.push(`remind3 ${sub.id}: ${(err as Error).message}`);
      }
    } else if (isTomorrow && !sub.remind1SentAt) {
      try {
        await sendSubscriptionExpiringTomorrowEmail({
          email: sub.user.email,
          userName: sub.user.name ?? sub.user.email.split("@")[0],
          productTitle: sub.serviceProduct.title,
          expiresAt: sub.expiresAt,
          autoRenew: sub.autoRenew,
          priceAznCents: renewalCost,
          walletBalanceCents: sub.user.walletBalance,
        });
        await prisma.subscription.update({
          where: { id: sub.id },
          data: { remind1SentAt: now },
        });
        stats.remind1Sent += 1;
      } catch (err) {
        stats.errors.push(`remind1 ${sub.id}: ${(err as Error).message}`);
      }
    }

    void remind3AlreadyForThisExpiry; // reserved for future stricter check
  }

  // ── 4. CRM abunəlikləri (Netflix kabineti, Spotify/YouTube Family, Individual) balansdan avtomatik uzatma ──
  // Profil → Abunəliklərim-də açılır; bitməyə 4 gün qalmış (lib/abunelik/autoRenewShared.ts). Ayrıca cron
  // yaratmırıq — serverin crontab-ında yalnız bu route var.
  let crmAutoRenew: CrmAutoRenewStats | null = null;
  try {
    crmAutoRenew = await runCrmAutoRenewals();
  } catch (err) {
    stats.errors.push(`crm-auto-renew: ${(err as Error).message}`);
  }

  // Admin digest (idempotent only by frequency — once per cron run; fine daily).
  if (adminDigest.length > 0) {
    try {
      await sendAdminSubscriptionDigest({ expiringSoon: adminDigest });
    } catch (err) {
      stats.errors.push(`admin-digest: ${(err as Error).message}`);
    }
  }

  return NextResponse.json({ ok: true, runAt: now.toISOString(), stats, crmAutoRenew });
}
