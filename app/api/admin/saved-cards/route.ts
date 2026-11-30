import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { getEpointConfig } from "@/lib/epoint";
import { pushStoreAutoRenewFlag } from "@/lib/crmRenewals";
import { getSavedCardsConfig, invalidateSavedCardsConfig } from "@/lib/savedCards/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function guard() {
  try {
    await requireAdmin();
    return null;
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}

async function snapshot() {
  const [config, activeCards, cardAutoRenews, pendingPayments] = await Promise.all([
    getSavedCardsConfig(),
    prisma.savedCard.count({ where: { status: "ACTIVE" } }),
    prisma.crmAutoRenew.count({ where: { fundingSource: "CARD", enabled: true } }),
    prisma.crmAutoRenew.count({ where: { fundingSource: "CARD", lastPaymentId: { not: null } } }),
  ]);
  return { ...config, epointConfigured: getEpointConfig() != null, activeCards, cardAutoRenews, pendingPayments };
}

/** GET /api/admin/saved-cards — kartla avtomatik uzatmanın açarları + qısa statistika. */
export async function GET() {
  const denied = await guard();
  if (denied) return denied;
  return NextResponse.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/admin/saved-cards  { enabled?, recurring? }
 * Söndürəndə kartla açıq avtomatik uzatmalar SİLİNMİR (müştərinin razılığı qalır), amma CRM-ə "avtomatik uzatma yoxdur"
 * bildirilir — CRM həmin abunəliklərə adi bitiş sualı / xəbərdarlıq göndərsin, abunəlik səssizcə bitməsin. Yenidən
 * açanda CRM-ə yenə bildirilir.
 */
export async function POST(req: Request) {
  const denied = await guard();
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { enabled?: unknown; recurring?: unknown } | null;
  const data: { savedCardsEnabled?: boolean; savedCardsRecurring?: boolean } = {};
  if (typeof body?.enabled === "boolean") data.savedCardsEnabled = body.enabled;
  if (typeof body?.recurring === "boolean") data.savedCardsRecurring = body.recurring;
  if (Object.keys(data).length === 0) return NextResponse.json({ error: "Dəyişiklik yoxdur." }, { status: 400 });

  const before = await getSavedCardsConfig();
  await prisma.settings.upsert({ where: { id: "global" }, create: { id: "global", ...data }, update: data });
  invalidateSavedCardsConfig();

  if (data.savedCardsEnabled !== undefined && data.savedCardsEnabled !== before.enabled) {
    const rows = await prisma.crmAutoRenew.findMany({
      where: { fundingSource: "CARD", enabled: true },
      select: { phone: true, ref: true },
    });
    for (const r of rows) await pushStoreAutoRenewFlag({ phone: r.phone, ref: r.ref, enabled: data.savedCardsEnabled });
  }
  return NextResponse.json(await snapshot());
}
