/**
 * Abunəliklərim → kartdakı ödəniş tarixçəsi (CRM `payments`). Saf, client-safe.
 *
 * CRM saytdan edilən yeniləməni HAQQSIZ qiymətlə saxlayır (mağaza ona `amountAznCents` göndərir), müştəri isə kartdan
 * qiymət + 3% (min 5 ₼ round-up daxil) ödəyib. Həmin ödənişlər burada kartdan tutulan məbləğlə əvəz olunur ki,
 * müştəri bank çıxarışındakı rəqəmi görsün. Uyğunlaşma dəqiqdir: mağaza CRM-ə `paidAt = CrmRenewalOrder.createdAt`
 * göndərir və CRM ödəniş qeydini məhz o anla yazır (lib/crmRenewals.ts → pushCrmRenewalToCrm).
 */

export type CrmPayment = { paidAt: string; amountAzn: number; months: number | null };
export type SubscriptionPayment = CrmPayment & { viaSite?: boolean };

export type SiteRenewalCharge = { ref: string; createdAt: Date | string; chargedAznCents: number };

const momentKey = (ref: string, at: Date | string) => {
  const t = new Date(at).getTime();
  return Number.isNaN(t) ? null : `${ref}|${t}`;
};

export function applySiteCharges<T extends { ref: string; payments?: CrmPayment[] }>(
  items: T[],
  orders: SiteRenewalCharge[],
): (T & { payments?: SubscriptionPayment[] })[] {
  const charged = new Map<string, number>();
  for (const o of orders) {
    const k = momentKey(o.ref, o.createdAt);
    if (k && o.chargedAznCents > 0) charged.set(k, o.chargedAznCents);
  }
  return items.map((item) => {
    if (!Array.isArray(item.payments)) return item;
    const payments: SubscriptionPayment[] = item.payments.map((p) => {
      const k = momentKey(item.ref, p.paidAt);
      const c = k ? charged.get(k) : undefined;
      return c != null ? { ...p, amountAzn: c / 100, viaSite: true } : p;
    });
    return { ...item, payments };
  });
}
