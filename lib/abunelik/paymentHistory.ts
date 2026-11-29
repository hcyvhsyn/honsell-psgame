/**
 * Abunəliklərim → kartdakı ödəniş tarixçəsi (CRM `payments`). Saf, client-safe.
 *
 * CRM saytdan edilən yeniləməni HAQQSIZ qiymətlə saxlayır (mağaza ona `amountAznCents` göndərir), müştəri isə kartdan
 * qiymət + 3% (min 5 ₼ round-up daxil) ödəyib. Həmin ödənişlər burada kartdan tutulan məbləğlə əvəz olunur ki,
 * müştəri bank çıxarışındakı rəqəmi görsün. Uyğunlaşma dəqiqdir: mağaza CRM-ə `paidAt = CrmRenewalOrder.createdAt`
 * göndərir və CRM ödəniş qeydini məhz o anla yazır (lib/crmRenewals.ts → pushCrmRenewalToCrm).
 *
 * Balansdan avtomatik uzatma (paymentSource WALLET): CRM bank sətri yazmır, Family/NI/PS-in isə öz ödəniş cədvəli
 * yoxdur (tarixçə bank sətrindən gəlir) — belə ödəniş CRM siyahısında olmaya bilər, onda buradan əlavə olunur.
 */

export type CrmPayment = { paidAt: string; amountAzn: number; months: number | null };
export type SubscriptionPayment = CrmPayment & { viaSite?: boolean; viaWallet?: boolean };

export type SiteRenewalCharge = {
  ref: string;
  createdAt: Date | string;
  chargedAznCents: number;
  months?: number;
  /** EPOINT (kart) | WALLET (balansdan avtomatik) */
  paymentSource?: string;
};

const MAX_PAYMENTS = 12;

const momentKey = (ref: string, at: Date | string) => {
  const t = new Date(at).getTime();
  return Number.isNaN(t) ? null : `${ref}|${t}`;
};

export function applySiteCharges<T extends { ref: string; payments?: CrmPayment[] }>(
  items: T[],
  orders: SiteRenewalCharge[],
): (T & { payments?: SubscriptionPayment[] })[] {
  const charged = new Map<string, SiteRenewalCharge>();
  for (const o of orders) {
    const k = momentKey(o.ref, o.createdAt);
    if (k && o.chargedAznCents > 0) charged.set(k, o);
  }
  return items.map((item) => {
    if (!Array.isArray(item.payments)) return item;
    const matched = new Set<string>();
    const payments: SubscriptionPayment[] = item.payments.map((p) => {
      const k = momentKey(item.ref, p.paidAt);
      const o = k ? charged.get(k) : undefined;
      if (!o || !k) return p;
      matched.add(k);
      return { ...p, amountAzn: o.chargedAznCents / 100, viaSite: true, ...(o.paymentSource === "WALLET" ? { viaWallet: true } : {}) };
    });
    for (const [k, o] of charged) {
      if (o.ref !== item.ref || matched.has(k) || o.paymentSource !== "WALLET") continue;
      payments.push({
        paidAt: new Date(o.createdAt).toISOString(),
        amountAzn: o.chargedAznCents / 100,
        months: o.months ?? null,
        viaSite: true,
        viaWallet: true,
      });
    }
    payments.sort((a, b) => Date.parse(b.paidAt) - Date.parse(a.paidAt));
    return { ...item, payments: payments.slice(0, MAX_PAYMENTS) };
  });
}
