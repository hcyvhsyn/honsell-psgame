import "server-only";
import { prisma } from "@/lib/prisma";
import { ensureCrmAccounts } from "@/lib/crmAccounts";

/**
 * CRM "Geri ödənişlər" (bağlanan Netflix hesabları) → müştərinin honsell.site balansı.
 *
 *   credit  — nömrənin sayt hesabı tapılır (yoxdursa CRM telefon hesabı yaranır), `walletBalance` artır, cüzdan
 *             əməliyyatı (`Transaction` DEPOSIT, metadata.kind CRM_ACCOUNT_REFUND) yazılır. `externalRef` üzrə bir dəfə:
 *             təkrar sorğu eyni nəticəni qaytarır, balans ikinci dəfə artmır.
 *   reverse — CRM işçisi səhvən basıbsa: balansda o qədər pul varsa çıxılır (REVERSED). Müştəri xərcləyibsə 409
 *             INSUFFICIENT — mənfi balans yaranmır.
 * Sonra "qaytar" yenidən basılsa REVERSED sətir yenidən CREDITED olur.
 */

export class RefundCreditError extends Error {
  constructor(
    message: string,
    readonly code: "INVALID_PHONE" | "INSUFFICIENT" | "AMOUNT_CHANGED",
    readonly balanceCents?: number,
  ) {
    super(message);
  }
}

export type RefundCreditResult = {
  externalRef: string;
  userId: string;
  amountAznCents: number;
  status: "CREDITED" | "REVERSED";
  balanceCents: number;
  /** Bu sorğu ilə dəyişdimi (false = artıq belə idi, təkrar sorğu) */
  changed: boolean;
};

const azn = (c: number) => (c / 100).toFixed(2);

export async function creditCrmRefund(input: {
  externalRef: string;
  phone: string;
  name: string | null;
  amountAznCents: number;
  label: string | null;
}): Promise<RefundCreditResult> {
  const [acc] = await ensureCrmAccounts([{ phone: input.phone, name: input.name }]);
  if (!acc?.userId) throw new RefundCreditError("Nömrə ilə sayt hesabı tapılmadı / yaradılmadı", "INVALID_PHONE");
  const userId = acc.userId;

  return prisma.$transaction(async (tx) => {
    // Eyni externalRef üçün paralel iki sorğu bir-birini gözləsin
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.externalRef}))`;
    const existing = await tx.crmRefundCredit.findUnique({ where: { externalRef: input.externalRef } });
    if (existing?.status === "CREDITED") {
      if (existing.amountAznCents !== input.amountAznCents) {
        throw new RefundCreditError(
          `Bu geri ödəniş artıq ${azn(existing.amountAznCents)} ₼ yazılıb — məbləği dəyişmək üçün əvvəl geri alın`,
          "AMOUNT_CHANGED",
        );
      }
      const u = await tx.user.findUniqueOrThrow({ where: { id: existing.userId }, select: { walletBalance: true } });
      return {
        externalRef: existing.externalRef,
        userId: existing.userId,
        amountAznCents: existing.amountAznCents,
        status: "CREDITED" as const,
        balanceCents: u.walletBalance,
        changed: false,
      };
    }
    const targetUser = existing?.userId ?? userId;
    const updated = await tx.user.update({
      where: { id: targetUser },
      data: { walletBalance: { increment: input.amountAznCents } },
      select: { walletBalance: true },
    });
    const t = await tx.transaction.create({
      data: {
        userId: targetUser,
        type: "DEPOSIT",
        status: "SUCCESS",
        amountAznCents: input.amountAznCents,
        metadata: JSON.stringify({ kind: "CRM_ACCOUNT_REFUND", externalRef: input.externalRef, label: input.label }),
      },
      select: { id: true },
    });
    if (existing) {
      await tx.crmRefundCredit.update({
        where: { id: existing.id },
        data: { status: "CREDITED", amountAznCents: input.amountAznCents, label: input.label, creditTransactionId: t.id, reversedAt: null },
      });
    } else {
      await tx.crmRefundCredit.create({
        data: {
          externalRef: input.externalRef,
          userId: targetUser,
          amountAznCents: input.amountAznCents,
          label: input.label,
          creditTransactionId: t.id,
        },
      });
    }
    return {
      externalRef: input.externalRef,
      userId: targetUser,
      amountAznCents: input.amountAznCents,
      status: "CREDITED" as const,
      balanceCents: updated.walletBalance,
      changed: true,
    };
  });
}

export async function reverseCrmRefund(externalRef: string): Promise<RefundCreditResult | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${externalRef}))`;
    const c = await tx.crmRefundCredit.findUnique({ where: { externalRef } });
    if (!c) return null; // heç vaxt yazılmayıb — geri alınacaq bir şey yoxdur
    if (c.status === "REVERSED") {
      const u = await tx.user.findUniqueOrThrow({ where: { id: c.userId }, select: { walletBalance: true } });
      return { externalRef, userId: c.userId, amountAznCents: c.amountAznCents, status: "REVERSED" as const, balanceCents: u.walletBalance, changed: false };
    }
    // Balans yalnız kifayət edirsə çıxılır (şərtli update — paralel xərclə yarışda mənfiyə düşmür)
    const dec = await tx.user.updateMany({
      where: { id: c.userId, walletBalance: { gte: c.amountAznCents } },
      data: { walletBalance: { decrement: c.amountAznCents } },
    });
    if (dec.count !== 1) {
      const u = await tx.user.findUniqueOrThrow({ where: { id: c.userId }, select: { walletBalance: true } });
      throw new RefundCreditError(
        `Müştəri balansı xərcləyib: balansda ${azn(u.walletBalance)} ₼ var, geri almaq üçün ${azn(c.amountAznCents)} ₼ lazımdır`,
        "INSUFFICIENT",
        u.walletBalance,
      );
    }
    const t = await tx.transaction.create({
      data: {
        userId: c.userId,
        type: "DEPOSIT",
        status: "SUCCESS",
        amountAznCents: -c.amountAznCents,
        metadata: JSON.stringify({ kind: "CRM_ACCOUNT_REFUND_REVERSAL", externalRef, label: c.label }),
      },
      select: { id: true },
    });
    await tx.crmRefundCredit.update({
      where: { id: c.id },
      data: { status: "REVERSED", reverseTransactionId: t.id, reversedAt: new Date() },
    });
    const u = await tx.user.findUniqueOrThrow({ where: { id: c.userId }, select: { walletBalance: true } });
    return { externalRef, userId: c.userId, amountAznCents: c.amountAznCents, status: "REVERSED" as const, balanceCents: u.walletBalance, changed: true };
  });
}

/** Profil → Balans: müştərinin balansına yazılmış geri ödənişlər (geri alınanlar görünmür). */
export function listUserRefundCredits(userId: string) {
  return prisma.crmRefundCredit.findMany({
    where: { userId, status: "CREDITED" },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, amountAznCents: true, label: true, createdAt: true, updatedAt: true },
  });
}
