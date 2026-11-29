import "server-only";
import { prisma } from "@/lib/prisma";

/** Ödənişin metadata-sındakı 3% haqq (köhnə kart ödənişlərində yoxdur → 0). */
function serviceFeeFromMetadata(metadata: string | null | undefined): number {
  if (!metadata) return 0;
  try {
    const fee = Number((JSON.parse(metadata) as { renewal?: { serviceFeeCents?: unknown } }).renewal?.serviceFeeCents);
    return Number.isFinite(fee) && fee > 0 ? Math.round(fee) : 0;
  } catch {
    return 0;
  }
}

/**
 * Uğursuz CRM yeniləməsinin pulunu cüzdana qaytar — DƏQİQ bir dəfə (`refundStatus` claim). Məbləğ = CRM qiyməti
 * (`amountAznCents`) + 3% xidmət haqqı (xidmət verilmədi). Kart ödənişində min 5 ₼ round-up fərqi ödəniş anında
 * onsuz da cüzdana yazılıb. Admin "Cüzdana qaytar" düyməsi və balansdan avtomatik uzatmanın uğursuz nəticəsi
 * (avtomatik qaytarılır — müştəri admini gözləməsin) bunu işlədir.
 */
export async function refundCrmRenewalToWallet(orderId: string, refundedBy: string): Promise<boolean> {
  const order = await prisma.crmRenewalOrder.findUnique({ where: { id: orderId } });
  if (!order || order.status !== "FAILED" || order.refundStatus) return false;
  const payment = await prisma.transaction.findUnique({
    where: { id: order.paymentTransactionId },
    select: { metadata: true },
  });
  const serviceFeeCents = serviceFeeFromMetadata(payment?.metadata);
  const refundCents = order.amountAznCents + serviceFeeCents;

  return prisma.$transaction(async (tx) => {
    const claim = await tx.crmRenewalOrder.updateMany({
      where: { id: order.id, status: "FAILED", refundStatus: null },
      data: { refundStatus: "WALLET" },
    });
    if (claim.count !== 1) return false;
    await tx.user.update({ where: { id: order.userId }, data: { walletBalance: { increment: refundCents } } });
    await tx.transaction.create({
      data: {
        userId: order.userId,
        type: "DEPOSIT",
        status: "SUCCESS",
        amountAznCents: refundCents,
        metadata: JSON.stringify({
          kind: "CRM_RENEWAL_REFUND",
          priceCents: order.amountAznCents,
          serviceFeeCents,
          orderCode: order.orderCode,
          crmRenewalOrderId: order.id,
          paymentSource: order.paymentSource,
          paymentTransactionId: order.paymentTransactionId,
          ...(order.paymentSource === "EPOINT" ? { epointPaymentId: order.paymentTransactionId } : {}),
          refundedBy,
        }),
      },
    });
    return true;
  });
}
