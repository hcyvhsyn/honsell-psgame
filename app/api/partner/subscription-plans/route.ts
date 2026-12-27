import { NextResponse } from "next/server";
import { requirePartnerKey } from "@/lib/partnerAuth";
import { revalidateSubscriptionPrices } from "@/lib/revalidate";
import { parseSubscriptionPlanBody } from "@/lib/crmSubscriptionPackages";
import { upsertCrmPlan } from "@/lib/crmSubscriptionPlans";

export const dynamic = "force-dynamic";

/**
 * CRM → mağaza: yeni streaming paketi / paketin redaktəsi (2026-12, CRM /pricing → «Yeni paket»).
 *
 * `POST /api/partner/subscription-plans`
 *   body:  { planKey? | serviceCode? | serviceName?, name, mode?: "SHARED" | "PERSONAL", features?, legacyName?,
 *            cells?: [{ months, seats, on }], openService?: boolean }
 *   cavab: { ok: true, planKey, serviceCode, created, legacyPlanKey }
 *
 * - Yeni xanalar QİYMƏTSİZ və passiv yaranır (`crmActivateOnPrice`) — CRM ardınca `subscription-prices` göndərir və
 *   paket həmin qiymətlə satışa çıxır. Yəni qiymət göndərilməsə müştəri heç nə görmür.
 * - Xidmətin plansız köhnə paketləri varsa `legacyName` məcburidir (409 `LEGACY_NAME_REQUIRED`): vitrin plan olan kimi
 *   yalnız planları göstərir. Məntiq: [lib/crmSubscriptionPlans.ts](../../../../lib/crmSubscriptionPlans.ts).
 * - Netflix planları kodda qurulub — rədd olunur.
 */
export async function POST(req: Request) {
  const denied = requirePartnerKey(req);
  if (denied) return denied;

  const parsed = parseSubscriptionPlanBody(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const r = await upsertCrmPlan(parsed.plan);
    if (!r.ok) return NextResponse.json({ error: r.error, ...(r.code ? { code: r.code } : {}) }, { status: r.status });
    revalidateSubscriptionPrices();
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[partner/subscription-plans]", err);
    return NextResponse.json({ error: "Paket saytda yaradılmadı." }, { status: 500 });
  }
}
