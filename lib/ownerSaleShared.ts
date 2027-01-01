/**
 * Sahibə alış bildirişi — CRM-ə gedən məlumatın qurulması (saf, `npm run test:ownersale`). Göndəriş: lib/ownerSale.ts.
 * Mesajın mətni CRM-dədir (psCustomer/lib/store-sales/notice-text.ts) — sahə dəyişəndə orada da dəyiş.
 */
export type OwnerSale = {
  /** Təkrar göndərişdə sabit qalan açar: sifariş kodu və ya əməliyyat id-si */
  key: string;
  orderCode: string | null;
  userId: string;
  /** Avtomatik uzatma (cron) */
  auto?: boolean;
  /** Məbləğ — sətrin cəmi (say daxil), haqqsız və kuponsuz */
  items: { title: string; qty: number; amountCents: number }[];
  /** Alışa görə ödənilən: endirimdən sonra + 3% haqq. Taksit komissiyası və 5 ₼ minimumunun artığı DAXİL DEYİL. */
  totalCents: number;
  feeCents: number;
  discountCents?: number;
  paid:
    | { source: "WALLET"; /** CRM uzatması — öz "balans + kart" yükləməsini tapmaq üçün */ crmRenewalOrderId?: string }
    | { source: "REFERRAL" }
    | {
        source: "EPOINT";
        /** Kartdan faktiki çəkilən */
        cardChargedCents: number;
        /** Epoint-in 5 ₼ minimumuna görə balansa yazılan artıq */
        toBalanceCents?: number;
        installment?: { months: number; feeCents: number } | null;
      };
};

export type OwnerSalePayload = {
  key: string;
  orderCode: string | null;
  auto: boolean;
  customer: { name: string | null; phone: string | null };
  items: { title: string; qty: number; amountCents: number }[];
  totalCents: number;
  feeCents: number;
  discountCents: number;
  balanceCents: number;
  referralCents: number;
  epointCents: number;
  cardChargedCents: number;
  toBalanceCents: number;
  installment: { months: number; feeCents: number } | null;
  balanceLeftCents: number;
};

/** CRM ən çox bu qədər sətir qəbul edir */
const MAX_ITEMS = 50;

/**
 * `split` — balansdan ödənilən alışın kart hissəsi (`splitPurchaseParts`): pul kartla indicə balansa yüklənibsə, həmin
 * hissə "öz balansı" yox, Epoint sayılır. `balance + referral + epoint` həmişə `totalCents`-ə bərabərdir.
 */
export function ownerSalePayload(
  sale: OwnerSale,
  customer: { name: string | null; phone: string | null; walletBalanceCents: number },
  split: { balanceCents: number; cardCents: number; cardChargedCents: number } | null,
): OwnerSalePayload {
  const { paid } = sale;
  const viaSplit = paid.source === "WALLET" ? split : null;
  const epointCents = paid.source === "EPOINT" ? sale.totalCents : (viaSplit?.cardCents ?? 0);
  const cardChargedCents = paid.source === "EPOINT" ? paid.cardChargedCents : (viaSplit?.cardChargedCents ?? 0);
  return {
    key: sale.key,
    orderCode: sale.orderCode,
    auto: sale.auto === true,
    customer: { name: customer.name, phone: customer.phone },
    items: sale.items.slice(0, MAX_ITEMS).map((i) => ({ ...i, title: i.title.trim() || "Məhsul" })),
    totalCents: sale.totalCents,
    feeCents: sale.feeCents,
    discountCents: sale.discountCents ?? 0,
    balanceCents: paid.source === "WALLET" ? sale.totalCents - epointCents : 0,
    referralCents: paid.source === "REFERRAL" ? sale.totalCents : 0,
    epointCents,
    cardChargedCents,
    toBalanceCents: paid.source === "EPOINT" ? (paid.toBalanceCents ?? 0) : cardChargedCents - epointCents,
    installment: paid.source === "EPOINT" ? (paid.installment ?? null) : null,
    balanceLeftCents: Math.max(0, customer.walletBalanceCents),
  };
}

/** Cəhdlər arası gözləmə: CRM deploy-u 13–25 dəqiqə çəkir, bildiriş itməsin (cəmi ~1 saat). */
export const OWNER_SALE_RETRY_MS = [0, 30_000, 2 * 60_000, 5 * 60_000, 10 * 60_000, 15 * 60_000, 30 * 60_000];

/** CRM sorğunu qəbul etmirsə (səhv məlumat, açar, admin nömrəsi yoxdur) təkrar mənasızdır; şəbəkə / 5xx — təkrarla. */
export function shouldRetryOwnerSale(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}
