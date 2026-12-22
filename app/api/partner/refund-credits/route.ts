import { NextResponse } from "next/server";
import { requirePartnerKey } from "@/lib/partnerAuth";
import { creditCrmRefund, RefundCreditError, reverseCrmRefund } from "@/lib/crmRefundCredit";
import { parseRefundCreditBody } from "@/lib/crmRefundCreditRules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * CRM → mağaza: "Geri ödənişlər"-də işçi «Balansa qaytar» / «Geri al» basanda.
 * Body: { action: "credit", externalRef: "crm-refund:<abunəlik id>", phone, name?, amountAznCents, label? }
 *     | { action: "reverse", externalRef }
 * Hər iki əməliyyat externalRef üzrə idempotentdir (təkrar sorğu eyni nəticə). Geri almada balans çatmırsa 409
 * `INSUFFICIENT` (müştəri pulu xərcləyib — mənfi balans yaranmır).
 */
export async function POST(req: Request) {
  const denied = requirePartnerKey(req);
  if (denied) return denied;
  const parsed = parseRefundCreditBody(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = parsed.value;
  try {
    if (input.action === "reverse") {
      const r = await reverseCrmRefund(input.externalRef);
      return NextResponse.json({ ok: true, result: r }, { headers: { "Cache-Control": "no-store" } });
    }
    const r = await creditCrmRefund(input);
    return NextResponse.json({ ok: true, result: r }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof RefundCreditError) {
      return NextResponse.json(
        { error: e.message, code: e.code, balanceCents: e.balanceCents ?? null },
        { status: e.code === "INVALID_PHONE" ? 400 : 409 },
      );
    }
    console.error("[partner/refund-credits]", e);
    return NextResponse.json({ error: "Mağaza xətası" }, { status: 500 });
  }
}
