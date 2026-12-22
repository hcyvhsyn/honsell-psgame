/**
 * CRM geri ödənişi → balans: saf yoxlamalar (test `npm run test:crmrefund`). Axın: lib/crmRefundCredit.ts.
 */

/** Bir geri ödənişin ən böyük məbləği (qəpik) — səhv rəqəm balansı şişirtməsin. */
export const MAX_REFUND_CENTS = 100_000; // 1000 ₼

export type RefundCreditInput = {
  action: "credit" | "reverse";
  externalRef: string;
  phone: string;
  name: string | null;
  amountAznCents: number;
  label: string | null;
};

/** CRM-in göndərdiyi body → yoxlanmış giriş, yoxsa xəta mətni. */
export function parseRefundCreditBody(body: unknown): { ok: true; value: RefundCreditInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const action = b.action === "reverse" ? "reverse" : b.action === "credit" ? "credit" : null;
  if (!action) return { ok: false, error: "action: credit | reverse" };
  const externalRef = typeof b.externalRef === "string" ? b.externalRef.trim() : "";
  if (!/^crm-refund:[A-Za-z0-9_-]{6,80}$/.test(externalRef)) return { ok: false, error: "externalRef düzgün deyil" };
  if (action === "reverse") {
    return { ok: true, value: { action, externalRef, phone: "", name: null, amountAznCents: 0, label: null } };
  }
  const phone = typeof b.phone === "string" ? b.phone.trim() : "";
  if (!phone) return { ok: false, error: "phone lazımdır" };
  const cents = typeof b.amountAznCents === "number" ? b.amountAznCents : NaN;
  if (!Number.isInteger(cents) || cents <= 0 || cents > MAX_REFUND_CENTS) {
    return { ok: false, error: `amountAznCents 1…${MAX_REFUND_CENTS} tam ədəd olmalıdır` };
  }
  const clean = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  return { ok: true, value: { action, externalRef, phone, name: clean(b.name, 120), amountAznCents: cents, label: clean(b.label, 160) } };
}
