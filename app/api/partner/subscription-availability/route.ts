import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePartnerKey } from "@/lib/partnerAuth";
import { revalidateSubscriptionPrices } from "@/lib/revalidate";
import { decideAvailability, isCrmPriceablePackage, type CrmAvailabilityState } from "@/lib/crmSubscriptionPrice";
import { parseSubscriptionAvailabilityBody } from "@/lib/crmSubscriptionPackages";
import { Prisma } from "@/lib/generated/prisma/client";

export const dynamic = "force-dynamic";

/**
 * CRM → mağaza: abunəlik paketini satışa çıxar / satışdan çıxar (2026-12, CRM /pricing → honsell.site).
 *
 * `POST /api/partner/subscription-availability`
 *   body:  { items: [{ id, action: "on" | "off" | "pause" | "resume" }] }
 *   cavab: { ok: true, changed, results: [{ id, state }], skipped: [{ id, reason }] }
 *
 * - `on` / `off` — tək paket (store admin cədvəlindəki xana ilə eyni). Qiymətsiz paket aktiv OLMUR — CRM qiymətini
 *   gözləməyə qoyulur (`crmActivateOnPrice`), qiymət gələndə `/api/partner/subscription-prices` özü satışa çıxarır.
 * - `pause` / `resume` — planın hamısı: `pause` yalnız satışda olanları bağlayır və `crmPaused` qoyur, `resume` YALNIZ
 *   onları açır — qəsdən bağlanmış müddətlər / köhnə dublikat paketlər açılmır. Qayda: `decideAvailability` (saf).
 * - Yalnız `STREAMING` + music `PLATFORM` (`isCrmPriceablePackage`); qalanı `skipped`. Qiymətə toxunulmur.
 * - Bir tranzaksiyada; nə isə dəyişibsə vitrin keşləri təmizlənir (`revalidateSubscriptionPrices`).
 */

type Skip = { id: string; reason: "NOT_FOUND" | "NOT_SUBSCRIPTION_PACKAGE" };

export async function POST(req: Request) {
  const denied = requirePartnerKey(req);
  if (denied) return denied;

  const parsed = parseSubscriptionAvailabilityBody(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { items } = parsed;

  let result: { changed: number; results: Array<{ id: string; state: CrmAvailabilityState }>; skipped: Skip[] };
  try {
    result = await prisma.$transaction(
      async (db) => {
        const rows = items.length
          ? await db.serviceProduct.findMany({
              where: { id: { in: items.map((i) => i.id) } },
              select: { id: true, type: true, isActive: true, priceAznCents: true, metadata: true },
            })
          : [];
        const byId = new Map(rows.map((r) => [r.id, r]));
        const skipped: Skip[] = [];
        const results: Array<{ id: string; state: CrmAvailabilityState }> = [];
        const now = new Date();
        let changed = 0;
        for (const item of items) {
          const row = byId.get(item.id);
          if (!row) {
            skipped.push({ id: item.id, reason: "NOT_FOUND" });
            continue;
          }
          if (!isCrmPriceablePackage(row.type, row.metadata)) {
            skipped.push({ id: item.id, reason: "NOT_SUBSCRIPTION_PACKAGE" });
            continue;
          }
          const next = decideAvailability(row, item.action, now);
          results.push({ id: item.id, state: next.state });
          if (!next.changed) continue;
          await db.serviceProduct.update({
            where: { id: item.id },
            data: { isActive: next.isActive, metadata: next.metadata as Prisma.InputJsonValue },
          });
          changed += 1;
        }
        return { changed, results, skipped };
      },
      { timeout: 30_000 },
    );
  } catch (err) {
    console.error("[partner/subscription-availability]", err);
    return NextResponse.json({ error: "Satış vəziyyəti yazılmadı — heç nə dəyişmədi." }, { status: 500 });
  }

  if (result.changed) revalidateSubscriptionPrices();

  return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}
