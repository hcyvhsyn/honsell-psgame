import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { crmRenewalExternalRef, type CrmQuote } from "@/lib/crmRenewals";
import { CRM_RENEWAL_FLOW, type CrmRenewalPaymentMetadata } from "@/lib/crmRenewalCheckout";
import { walletRenewalCharge } from "@/lib/abunelik/autoRenewShared";

/** Balansdan CRM yeniləməsi — Transaction.type (mağaza alışı deyil: PURCHASE/SERVICE_PURCHASE statistikasına düşmür). */
export const CRM_RENEWAL_WALLET_TX_TYPE = "CRM_RENEWAL";

export type WalletRenewalResult =
  | { ok: true; orderId: string; paymentTransactionId: string; orderCode: string; chargeCents: number }
  /**
   * BALANCE — balans çatmır; OPEN_RENEWAL — bu abunəliyin emal olunan yeniləməsi var (ikinci dəfə tutulmur);
   * RECENT_RENEWAL — (yalnız cron) son 24 saatda uğurlu yeniləmə olub, cron-un CRM datası köhnə ola bilər.
   */
  | { ok: false; reason: "BALANCE" | "OPEN_RENEWAL" | "RECENT_RENEWAL"; chargeCents: number };

/** Cron bu müddətdə uğurlu yeniləməsi olan abunəliyə toxunmur — sabah CRM yeni bitmə tarixini göstərir. */
const AUTO_RECENT_RENEWAL_MS = 24 * 60 * 60 * 1000;

/**
 * CRM abunəliyini balansdan ödə — profildəki "Balansdan ödə" (POST /api/abunelik/renew `payWith: "wallet"`) və
 * balansdan avtomatik uzatma (cron, `autoRenewId`) EYNİ funksiyanı işlədir. Qiymət çağıranın CRM-dən aldığı quote-dur.
 *
 * Bir tranzaksiyada: istifadəçi sətri kilidlənir (`FOR UPDATE` — iki paralel klik / klik + cron növbəyə düşür) →
 * bu nömrə + abunəlik üçün açıq (PENDING) sifariş yoxdursa → balans `walletBalance >= məbləğ` şərti ilə azalır →
 * `Transaction` CRM_RENEWAL (mənfi, haqq daxil) + `CrmRenewalOrder` paymentSource WALLET. CRM-ə göndərmək
 * (`pushCrmRenewalToCrm`) çağıranın işidir; uğursuz nəticədə pul balansa özü qayıdır (`autoRefundWalletOrder`).
 */
export async function chargeWalletForCrmRenewal(input: {
  userId: string;
  phone: string;
  ref: string;
  quote: CrmQuote;
  /** Cron: hansı avtomatik uzatma sətrindən gəlib (metadata) */
  autoRenewId?: string;
}): Promise<WalletRenewalResult> {
  const { userId, phone, ref, quote } = input;
  const charge = walletRenewalCharge(quote.priceAzn);
  const orderCode = `HON-${randomBytes(3).toString("hex").toUpperCase()}`;
  const now = new Date().toISOString();
  const metadata: CrmRenewalPaymentMetadata & { autoRenewId?: string; trigger: "manual" | "auto" } = {
    gateway: "wallet",
    flow: CRM_RENEWAL_FLOW,
    orderCode,
    createdAt: now,
    trigger: input.autoRenewId ? "auto" : "manual",
    ...(input.autoRenewId ? { autoRenewId: input.autoRenewId } : {}),
    renewal: {
      ref,
      kind: quote.kind,
      title: quote.title,
      months: quote.months,
      priceCents: charge.priceCents,
      serviceFeeCents: charge.serviceFeeCents,
      topUpCents: 0,
      chargeCents: charge.chargeCents,
      phoneE164: phone,
      quotedAt: now,
      newEndDate: quote.newEndDate,
    },
  };

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const open = await tx.crmRenewalOrder.findFirst({ where: { phone, ref, status: "PENDING" }, select: { id: true } });
    if (open) return { ok: false as const, reason: "OPEN_RENEWAL" as const, chargeCents: charge.chargeCents };
    // Cron abunəlikləri CRM-dən bir az əvvəl oxuyub: müştəri bu arada profildən özü ödəyibsə (kabinet/Family dərhal
    // SUCCESS olur, PENDING yoxlaması tutmur) köhnə bitmə tarixi ilə ikinci dəfə tutulmasın.
    if (input.autoRenewId) {
      const recent = await tx.crmRenewalOrder.findFirst({
        where: { phone, ref, status: "SUCCESS", createdAt: { gte: new Date(Date.now() - AUTO_RECENT_RENEWAL_MS) } },
        select: { id: true },
      });
      if (recent) return { ok: false as const, reason: "RECENT_RENEWAL" as const, chargeCents: charge.chargeCents };
    }

    // Balans yoxlaması və tutma bir sorğuda — paralel alış balansı mənfiyə sala bilməz.
    const debit = await tx.user.updateMany({
      where: { id: userId, walletBalance: { gte: charge.chargeCents } },
      data: { walletBalance: { decrement: charge.chargeCents } },
    });
    if (debit.count !== 1) return { ok: false as const, reason: "BALANCE" as const, chargeCents: charge.chargeCents };

    const payment = await tx.transaction.create({
      data: {
        userId,
        type: CRM_RENEWAL_WALLET_TX_TYPE,
        status: "SUCCESS",
        amountAznCents: -charge.chargeCents,
        orderCode,
        metadata: JSON.stringify(metadata),
      },
      select: { id: true },
    });
    const order = await tx.crmRenewalOrder.create({
      data: {
        paymentTransactionId: payment.id,
        externalRef: crmRenewalExternalRef(payment.id),
        orderCode,
        userId,
        phone,
        ref,
        kind: quote.kind,
        title: quote.title,
        months: quote.months,
        amountAznCents: charge.priceCents,
        chargedAznCents: charge.chargeCents,
        paymentSource: "WALLET",
      },
      select: { id: true },
    });
    return { ok: true as const, orderId: order.id, paymentTransactionId: payment.id, orderCode, chargeCents: charge.chargeCents };
  });
}
