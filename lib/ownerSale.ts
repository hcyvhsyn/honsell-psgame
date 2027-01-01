import "server-only";
import { prisma } from "@/lib/prisma";
import { CrmRenewalError, isCrmConfigured, pushStoreSaleToCrm } from "@/lib/crmRenewals";
import { splitPurchaseParts } from "@/lib/splitPayment";
import { OWNER_SALE_RETRY_MS, ownerSalePayload, shouldRetryOwnerSale, type OwnerSale } from "@/lib/ownerSaleShared";

/**
 * Sahibə alış bildirişi (2027-01-01, sahibin istəyi): saytda kimsə nəsə alan / uzadan kimi CRM onun WhatsApp-ına yazır —
 * nə alınıb, nə qədəri müştərinin ÖZ balansından, nə qədəri Epoint ilə ödənilib.
 *
 * ⚠️ Pul tutulan HƏR yol ödənişdən sonra `notifyOwnerSale` (CRM abunəlik uzatmasında `notifyOwnerRenewal`) çağırmalıdır.
 * Mesaj birbaşa `lib/wasender.ts` ilə GETMİR: nömrə və WhatsApp limitləri CRM-dədir. Fonda işləyir, heç vaxt throw
 * etmir və ödənişi gecikdirmir. Balans artırma alış deyil — bildiriş getmir.
 */

/** "Balans + kart" yükləməsi bu müddətdə alışa çevrilməyibsə pul artıq adi balans sayılır. */
const SPLIT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Lokal dev default olaraq CANLI CRM-ə bağlıdır — sınaq alışı sahibə mesaj göndərməsin. */
function enabled(): boolean {
  return (process.env.NODE_ENV === "production" || process.env.OWNER_SALE_NOTICE === "1") && isCrmConfigured();
}

export function notifyOwnerSale(sale: OwnerSale): void {
  if (!enabled()) return;
  void deliver(sale).catch((e) => console.error("[owner-sale]", sale.key, e));
}

/** CRM abunəliyinin uzadılması — balans, kart, avtomatik (hamısı `CrmRenewalOrder` yaradır). CRM-ə ötürüləndən sonra çağır. */
export function notifyOwnerRenewal(orderId: string): void {
  if (!enabled()) return;
  void (async () => {
    const order = await prisma.crmRenewalOrder.findUnique({ where: { id: orderId } });
    if (!order) return;
    const fromWallet = order.paymentSource === "WALLET";
    // CRM uzatmadı → pul balansa özü qayıdıb (`autoRefundWalletOrder`): alış olmayıb
    if (fromWallet && order.status === "FAILED") return;

    const payment = await prisma.transaction.findUnique({
      where: { id: order.paymentTransactionId },
      select: { metadata: true },
    });
    const meta = parseJson(payment?.metadata) as {
      gateway?: string;
      trigger?: string;
      renewal?: { serviceFeeCents?: number; topUpCents?: number };
    } | null;
    const toBalanceCents = meta?.renewal?.topUpCents ?? 0;
    await deliver({
      key: order.orderCode,
      orderCode: order.orderCode,
      userId: order.userId,
      auto: meta?.gateway === "epoint-card" || meta?.trigger === "auto",
      items: [{ title: `${order.title} — ${order.months} ay uzatma`, qty: 1, amountCents: order.amountAznCents }],
      totalCents: order.chargedAznCents - toBalanceCents,
      feeCents: meta?.renewal?.serviceFeeCents ?? 0,
      paid: fromWallet
        ? { source: "WALLET", crmRenewalOrderId: order.id }
        : { source: "EPOINT", cardChargedCents: order.chargedAznCents, toBalanceCents },
    });
  })().catch((e) => console.error("[owner-sale] uzatma", orderId, e));
}

async function deliver(sale: OwnerSale): Promise<void> {
  const split = sale.paid.source === "WALLET" ? await claimSplitDeposits(sale, sale.paid.crmRenewalOrderId) : null;
  const user = await prisma.user.findUnique({
    where: { id: sale.userId },
    select: { name: true, phone: true, verifiedPhone: true, walletBalance: true },
  });
  const payload = ownerSalePayload(
    sale,
    { name: user?.name ?? null, phone: user?.verifiedPhone ?? user?.phone ?? null, walletBalanceCents: user?.walletBalance ?? 0 },
    split,
  );

  for (const [attempt, wait] of OWNER_SALE_RETRY_MS.entries()) {
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      await pushStoreSaleToCrm(payload);
      return;
    } catch (e) {
      const last = attempt === OWNER_SALE_RETRY_MS.length - 1;
      const retry = !last && (!(e instanceof CrmRenewalError) || shouldRetryOwnerSale(e.status));
      console.error(`[owner-sale] ${sale.key} göndərilmədi (cəhd ${attempt + 1}${retry ? ", təkrar olunacaq" : ""})`, e instanceof Error ? e.message : e);
      if (!retry) return;
    }
  }
}

type SplitDepositMeta = {
  channel?: string;
  purpose?: { kind?: string };
  purposeState?: string;
  purposeResult?: { orderId?: string };
  split?: { fromBalanceCents?: number };
  /** Hansı alışa sayılıb — eyni yükləmə iki bildirişə düşməsin */
  usedFor?: string;
};

function parseJson(value: string | null | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/**
 * Balansdan ödənilən alışın kart hissəsi (lib/splitTopUp.ts): son 24 saatda "balans + kart" ilə yüklənib hələ heç bir
 * alışa sayılmamış deposit-lər. Səbəti brauzer tamamladığı üçün server alışın split olduğunu ayrıca bilmir — buradan
 * tapır. Uzatma üçün yüklənən pul yalnız öz uzatmasına və ya o alınmayıbsa (`FAILED`) başqa alışa sayılır.
 */
async function claimSplitDeposits(sale: OwnerSale, renewalOrderId?: string) {
  const rows = await prisma.transaction.findMany({
    where: {
      userId: sale.userId,
      type: "DEPOSIT",
      status: "SUCCESS",
      createdAt: { gte: new Date(Date.now() - SPLIT_WINDOW_MS) },
      metadata: { contains: '"channel":"split"' },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (rows.length === 0) return null;

  return prisma.$transaction(async (db) => {
    const found: { id: string; meta: SplitDepositMeta; topUpCents: number; fromBalanceCents: number }[] = [];
    for (const { id } of rows) {
      await db.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${id} FOR UPDATE`;
      const d = await db.transaction.findUnique({ where: { id }, select: { amountAznCents: true, metadata: true } });
      const meta = parseJson(d?.metadata) as SplitDepositMeta | null;
      if (!d || meta?.channel !== "split" || meta.usedFor) continue;
      const own =
        meta.purpose?.kind === "cart" ||
        meta.purposeState === "FAILED" ||
        (renewalOrderId != null && meta.purposeResult?.orderId === renewalOrderId);
      if (own) found.push({ id, meta, topUpCents: d.amountAznCents, fromBalanceCents: meta.split?.fromBalanceCents ?? 0 });
    }
    const parts = splitPurchaseParts(sale.totalCents, found);
    if (!parts) return null;
    for (const f of found) {
      await db.transaction.update({ where: { id: f.id }, data: { metadata: JSON.stringify({ ...f.meta, usedFor: sale.key }) } });
    }
    return parts;
  });
}
