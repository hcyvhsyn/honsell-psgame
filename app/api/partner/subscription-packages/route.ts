import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePartnerKey } from "@/lib/partnerAuth";
import { isCrmPriceablePackage } from "@/lib/crmSubscriptionPrice";
import {
  buildStorePackage,
  buildStoreServices,
  compareStorePackages,
  type PackagePlatformRow,
} from "@/lib/crmSubscriptionPackages";
import { featuresToText, parseStreamingFeatures } from "@/lib/streamingAccess";

export const dynamic = "force-dynamic";

/**
 * CRM → mağaza: satış qiyməti CRM-dən gələn abunəlik paketləri.
 *
 * `GET /api/partner/subscription-packages` → `{ ok: true, packages: StorePackage[], services: StoreService[] }`
 *
 * CRM `/pricing` bunu oxuyur, hər paketə qiymət hesablayıb `POST /api/partner/subscription-prices`
 * ilə geri yazır. BÜTÜN `STREAMING` paketləri + music `PLATFORM` paketləri (WORK/AI yox), aktiv
 * olmayanlar da daxil — CRM satışdan çıxmış paketə də qiymət saxlaya bilsin. `services` — üst streaming xidmətləri
 * və planları (CRM-də "Yeni paket" pəncərəsi). Forma və sahələr:
 * [lib/crmSubscriptionPackages.ts](../../../../lib/crmSubscriptionPackages.ts).
 */
export async function GET(req: Request) {
  const denied = requirePartnerKey(req);
  if (denied) return denied;

  const [products, platforms] = await Promise.all([
    prisma.serviceProduct.findMany({
      where: { type: { in: ["STREAMING", "PLATFORM"] } },
      select: { id: true, type: true, title: true, isActive: true, priceAznCents: true, metadata: true },
    }),
    // Plan adları üçün (üst xidmət, rejim, plan adı) — kiçik cədvəldir, bir sorğu.
    prisma.streamingPlatform.findMany({
      select: {
        code: true,
        label: true,
        parentCode: true,
        accessMode: true,
        tierName: true,
        category: true,
        isActive: true,
        storeSellable: true,
        features: true,
      },
    }),
  ]);

  const byCode = new Map<string, PackagePlatformRow>(platforms.map((p) => [p.code.toUpperCase(), p]));
  const packages = products
    .filter((p) => isCrmPriceablePackage(p.type, p.metadata))
    .map((p) => buildStorePackage(p, byCode))
    .sort(compareStorePackages);

  const services = buildStoreServices(
    platforms.map(({ features, ...p }) => ({ ...p, featuresText: featuresToText(parseStreamingFeatures(features)) })),
    packages,
  );

  return NextResponse.json({ ok: true, packages, services }, { headers: { "Cache-Control": "no-store" } });
}
