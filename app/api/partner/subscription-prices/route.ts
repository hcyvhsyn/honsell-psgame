import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePartnerKey } from "@/lib/partnerAuth";
import { revalidateSubscriptionPrices } from "@/lib/revalidate";
import {
  CRM_ACTIVATE_ON_PRICE_KEY,
  CRM_PRICE_META_KEY,
  isCrmPriceablePackage,
  readCrmPrice,
  waitsCrmPrice,
  withRegularPrice,
} from "@/lib/crmSubscriptionPrice";
import { parseSubscriptionPricesBody } from "@/lib/crmSubscriptionPackages";
import { Prisma } from "@/lib/generated/prisma/client";

export const dynamic = "force-dynamic";

/**
 * CRM → mağaza: abunəlik paketlərinin satış qiyməti (CRM `/pricing` tək mənbədir).
 *
 * `POST /api/partner/subscription-prices`
 *   body:  { items: [{ id, key, newAznCents, activeAznCents | null, regularAznCents? | null }], release?: [id] }
 *   cavab: { ok: true, updated, changed, released, skipped: [{ id, reason }] }
 *
 * - `items`: `priceAznCents = newAznCents` (saytın qiyməti) + `metadata.crmPrice = { key, newAznCents,
 *   activeAznCents, syncedAt }`; qalan metadata açarlarına TOXUNULMUR. `isActive` dəyişmir — satışa
 *   çıxarmaq store admin-in qərarıdır; YALNIZ admin xananı açıb CRM qiymətini gözləyirdisə
 *   (`crmActivateOnPrice`) paket ilk qiymətlə satışa çıxır və bayraq silinir.
 * - `regularAznCents` (kampaniya, 2026-12): adi qiymət — vitrin üstündən xətləyir (`metadata.originalPriceAznCents`);
 *   `null` onu silir (kampaniya bitib), sahə göndərilməyibsə toxunulmur.
 * - `release`: `metadata.crmPrice` silinir (qiymət olduğu kimi qalır). Admin onsuz da qiyməti yaza bilmir
 *   (2026-11-30-dan bütün CRM paketləri kilidlidir — `isAdminPriceLocked`), yəni qiymət donur.
 * - Yalnız `STREAMING` + music `PLATFORM` (`isCrmPriceablePackage`); qalanı `skipped`.
 * - Hamısı bir tranzaksiyada. Material dəyişiklik varsa (qiymət / CRM qiyməti / release) qiyməti
 *   göstərən bütün keşlər təmizlənir (`revalidateSubscriptionPrices`) — eyni dəyərlə təkrar sinxron keşi pozmur.
 */

type Skip = { id: string; reason: "NOT_FOUND" | "NOT_SUBSCRIPTION_PACKAGE" | "NOT_CRM_PRICED" };

function metaObject(metadata: unknown): Record<string, unknown> {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return {};
  return metadata as Record<string, unknown>;
}

export async function POST(req: Request) {
  const denied = requirePartnerKey(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const parsed = parseSubscriptionPricesBody(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { items, release } = parsed;

  const ids = [...items.map((i) => i.id), ...release];
  const syncedAt = new Date().toISOString();

  let result: { updated: number; changed: number; released: number; skipped: Skip[]; dirty: boolean };
  try {
    result = await prisma.$transaction(
      async (db) => {
        const rows = ids.length
          ? await db.serviceProduct.findMany({
              where: { id: { in: ids } },
              select: { id: true, type: true, priceAznCents: true, metadata: true, isActive: true },
            })
          : [];
        const byId = new Map(rows.map((r) => [r.id, r]));
        const skipped: Skip[] = [];
        let updated = 0;
        let changed = 0;
        let released = 0;
        let dirty = false;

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
          const prev = readCrmPrice(row.metadata);
          const priceChanged = row.priceAznCents !== item.newAznCents;
          // Admin xananı açıb, CRM qiyməti gözlənilirdi — ilk qiymətlə paket satışa çıxır.
          const activate = waitsCrmPrice(row.metadata);
          const prevMeta = metaObject(row.metadata);
          const nextMeta = withRegularPrice(prevMeta, item.regularAznCents, item.newAznCents);
          const regularChanged = nextMeta.originalPriceAznCents !== prevMeta.originalPriceAznCents;
          const rowDirty =
            activate ||
            regularChanged ||
            priceChanged ||
            !prev ||
            prev.key !== item.key ||
            prev.newAznCents !== item.newAznCents ||
            prev.activeAznCents !== item.activeAznCents;
          // Eyni dəyərlə təkrar göndəriş (worker hər 2 saatdan bir) sətri yenidən yazmır — `syncedAt` son dəyişiklikdir
          if (!rowDirty) {
            updated += 1;
            continue;
          }
          dirty = true;
          const crmPrice = {
            key: item.key,
            newAznCents: item.newAznCents,
            activeAznCents: item.activeAznCents,
            syncedAt,
          };
          const { [CRM_ACTIVATE_ON_PRICE_KEY]: _flag, ...meta } = nextMeta;
          void _flag;
          await db.serviceProduct.update({
            where: { id: item.id },
            data: {
              priceAznCents: item.newAznCents,
              ...(activate ? { isActive: true } : {}),
              metadata: { ...meta, [CRM_PRICE_META_KEY]: crmPrice } as Prisma.InputJsonValue,
            },
          });
          updated += 1;
          if (priceChanged) changed += 1;
        }

        for (const id of release) {
          const row = byId.get(id);
          if (!row) {
            skipped.push({ id, reason: "NOT_FOUND" });
            continue;
          }
          if (!isCrmPriceablePackage(row.type, row.metadata)) {
            skipped.push({ id, reason: "NOT_SUBSCRIPTION_PACKAGE" });
            continue;
          }
          const meta = metaObject(row.metadata);
          if (!(CRM_PRICE_META_KEY in meta)) {
            skipped.push({ id, reason: "NOT_CRM_PRICED" });
            continue;
          }
          const { [CRM_PRICE_META_KEY]: _removed, ...rest } = meta;
          void _removed;
          await db.serviceProduct.update({
            where: { id },
            data: { metadata: rest as Prisma.InputJsonValue },
          });
          released += 1;
          dirty = true;
        }

        return { updated, changed, released, skipped, dirty };
      },
      // 500 sətrə qədər ardıcıl UPDATE — default 5 san. kifayət etməyə bilər.
      { timeout: 30_000 },
    );
  } catch (err) {
    console.error("[partner/subscription-prices]", err);
    return NextResponse.json({ error: "Qiymətlər yazılmadı — heç nə dəyişmədi." }, { status: 500 });
  }

  if (result.dirty) revalidateSubscriptionPrices();

  return NextResponse.json(
    {
      ok: true,
      updated: result.updated,
      changed: result.changed,
      released: result.released,
      skipped: result.skipped,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
