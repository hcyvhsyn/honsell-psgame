import "server-only";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma/client";
import type { CrmPlanInput } from "@/lib/crmSubscriptionPackages";
import {
  CRM_ACTIVATE_ON_PRICE_KEY,
  CRM_PAUSED_KEY,
  waitsCrmPrice,
} from "@/lib/crmSubscriptionPrice";
import { streamingUsesCustomerEmail } from "@/lib/streamingCart";
import {
  childPlatformCode,
  childPlatformSlug,
  featuresFromText,
  isLockedStreamingGroup,
  resolvePlatformGroup,
  streamingCode,
  streamingSlug,
  type StreamingAccessMode,
} from "@/lib/streamingAccess";
import {
  applyDerived,
  autoProductTitle,
  derivedFields,
  groupCodesOf,
  loadPlatformMap,
  metadataObject,
  productMeta,
  revalidateStreaming,
  savePriceGrid,
  syncProductsForCodes,
  type PlatformRow,
} from "@/lib/streamingAdminCore";

/**
 * CRM-dən streaming paketi (plan) yaratma / redaktə (2026-12, `POST /api/partner/subscription-plans`).
 *
 * Store admin-in "yeni plan + qiymət cədvəli" yolu ilə eyni nəticə, bir sorğuda: xidmət (lazımdırsa) → plan → müddət ×
 * nəfər xanaları. Xanalar qiymətsiz yaranır (`crmActivateOnPrice`) — CRM dərhal ardınca `subscription-prices` göndərir
 * və paket həmin qiymətlə satışa çıxır. Təkrar sorğu eyni nəticəni verir (kod plan adından qurulur).
 */

export type CrmPlanResult =
  | { ok: true; planKey: string; serviceCode: string; created: boolean; legacyPlanKey: string | null }
  | { ok: false; error: string; code?: string; status: number };

const fail = (error: string, status = 400, code?: string): CrmPlanResult => ({ ok: false, error, status, code });

type LegacyProduct = { id: string; metadata: unknown; isActive: boolean };

async function legacyProducts(topCode: string): Promise<LegacyProduct[]> {
  const rows = await prisma.serviceProduct.findMany({
    where: { type: "STREAMING" },
    select: { id: true, metadata: true, isActive: true },
  });
  return rows.filter((p) => productMeta(p.metadata).service === topCode);
}

async function uniqueSlug(base: string, code: string): Promise<string> {
  const slug = base || code.toLowerCase().replace(/_/g, "-");
  const owner = await prisma.streamingPlatform.findUnique({ where: { slug }, select: { code: true } });
  return owner && owner.code !== code ? `${slug}-${code.toLowerCase().replace(/_/g, "-")}` : slug;
}

async function createChild(
  parent: PlatformRow,
  mode: StreamingAccessMode,
  tierName: string,
  sortOrder: number,
  features?: string,
): Promise<PlatformRow> {
  const code = childPlatformCode(parent.code, mode, tierName);
  const data = {
    slug: await uniqueSlug(childPlatformSlug(parent.slug, mode, tierName), code),
    label: `${parent.label} ${tierName}`,
    category: parent.category,
    parentCode: parent.code,
    accessMode: mode,
    tierName,
    isActive: true,
    sortOrder,
    devices: parent.devices,
    vpnRequired: parent.vpnRequired,
    ...(features !== undefined ? { features: featuresFromText(features) as Prisma.InputJsonValue } : {}),
  };
  return prisma.streamingPlatform.create({ data: { code, ...data } });
}

/**
 * Plansız köhnə paketləri adlı plana köçürür: paketlərin id-si, qiyməti və satış vəziyyəti dəyişmir (səbətlər və
 * abunəliklər eyni məhsula baxır), yalnız `metadata.service` + qrup sahələri + başlıq. Köhnə stok da plana keçir.
 */
async function adoptLegacy(products: LegacyProduct[], topCode: string, child: PlatformRow, byCode: Map<string, PlatformRow>) {
  const derived = derivedFields(child.code, byCode);
  await prisma.$transaction([
    ...products.map((p) => {
      const m = productMeta(p.metadata);
      return prisma.serviceProduct.update({
        where: { id: p.id },
        data: {
          title: autoProductTitle({
            service: child.code,
            variantSlug: "",
            durationMonths: m.durationMonths || 1,
            seats: m.seats,
            byCode,
          }),
          metadata: applyDerived({ ...metadataObject(p.metadata), service: child.code }, derived) as Prisma.InputJsonValue,
        },
      });
    }),
    prisma.streamingStock.updateMany({ where: { platformCode: topCode }, data: { platformCode: child.code } }),
  ]);
}

/**
 * Xidmətin "Saytda satılır" açarını açır. Bağlı xidmətdə "aktiv" qalmış paketlər açılışla birdən satışa çıxmasın:
 * `keepIds`-də olmayanlar CRM-dən dayandırılmış sayılır — CRM-də ayrıca açılır.
 */
export async function openStreamingService(topCode: string, byCode: Map<string, PlatformRow>, keepIds: ReadonlySet<string>) {
  const top = byCode.get(topCode);
  if (!top || top.storeSellable || isLockedStreamingGroup(topCode)) return false;
  const codes = new Set(groupCodesOf(topCode, byCode));
  const products = await prisma.serviceProduct.findMany({
    where: { type: "STREAMING" },
    select: { id: true, metadata: true, isActive: true },
  });
  const at = new Date().toISOString();
  const hidden = products.filter(
    (p) => codes.has(productMeta(p.metadata).service) && !keepIds.has(p.id) && (p.isActive || waitsCrmPrice(p.metadata)),
  );
  await prisma.$transaction(
    hidden.map((p) => {
      const { [CRM_ACTIVATE_ON_PRICE_KEY]: _flag, ...meta } = metadataObject(p.metadata);
      void _flag;
      return prisma.serviceProduct.update({
        where: { id: p.id },
        data: {
          isActive: false,
          metadata: { ...meta, [CRM_PAUSED_KEY]: { at, waiting: !p.isActive } } as Prisma.InputJsonValue,
        },
      });
    }),
  );
  const updated = await prisma.streamingPlatform.update({
    where: { code: top.code },
    data: { storeSellable: true, isActive: true },
  });
  byCode.set(topCode, updated);
  await syncProductsForCodes([...codes], byCode);
  return true;
}

export async function upsertCrmPlan(input: CrmPlanInput): Promise<CrmPlanResult> {
  const byCode = await loadPlatformMap();

  let plan: PlatformRow | null = null;
  let top: PlatformRow | null = null;
  let created = false;
  let legacyPlanKey: string | null = null;

  if (input.planKey) {
    plan = byCode.get(input.planKey) ?? null;
    if (!plan) return fail("Plan saytda tapılmadı.", 404);
    const parentCode = resolvePlatformGroup(plan).parentCode;
    if (isLockedStreamingGroup(plan.code) || isLockedStreamingGroup(parentCode)) {
      return fail("Netflix planları kodda qurulub — CRM-dən redaktə olunmur.");
    }
    top = parentCode ? byCode.get(parentCode) ?? null : plan;
    if (!top) return fail("Üst xidmət tapılmadı.", 404);
  } else {
    const topCode = input.serviceCode ?? streamingCode(input.serviceName);
    if (!/^[A-Z][A-Z0-9_]*$/.test(topCode)) return fail("Xidmətin adı düzgün deyil.");
    if (isLockedStreamingGroup(topCode)) return fail("Netflix planları kodda qurulub — yeni plan koddan əlavə olunur.");
    top = byCode.get(topCode) ?? null;
    if (!top && input.serviceCode) return fail("Xidmət saytda tapılmadı.", 404);
    if (top && resolvePlatformGroup(top).parentCode) return fail("Paket yalnız üst xidmətə əlavə oluna bilər.");
    if (top && top.category !== "STREAMING") return fail("Bu xidmət streaming deyil.");

    const planCode = childPlatformCode(topCode, input.mode, input.name);
    const legacy = top ? await legacyProducts(topCode) : [];
    // Vitrin plan olan kimi yalnız planları göstərir — satışda olan adsız paketlər itməsin
    const legacyLive = legacy.some((p) => p.isActive || waitsCrmPrice(p.metadata) || metadataObject(p.metadata)[CRM_PAUSED_KEY]);
    if (legacyLive && !input.legacyName) {
      return fail(
        `${top!.label}: saytda ${legacy.length} adsız paket var — onlara da ad verin (məs. "Standart").`,
        409,
        "LEGACY_NAME_REQUIRED",
      );
    }

    if (!top) {
      top = await prisma.streamingPlatform.create({
        data: {
          code: topCode,
          slug: await uniqueSlug(streamingSlug(input.serviceName), topCode),
          label: input.serviceName,
          category: "STREAMING",
          sortOrder: byCode.size,
          isActive: true,
        },
      });
      byCode.set(topCode, top);
    }

    if (legacy.length && input.legacyName) {
      const legacyMode: StreamingAccessMode = streamingUsesCustomerEmail(topCode) ? "PERSONAL" : "SHARED";
      const legacyCode = childPlatformCode(topCode, legacyMode, input.legacyName);
      // Köhnə paketlərin adı yeni paketin adı ilə eynidirsə ayrıca plan yaranmır — onlar həmin planın paketləridir
      let child = byCode.get(legacyCode) ?? null;
      if (!child) {
        child = await createChild(top, legacyMode, input.legacyName, 0);
        byCode.set(legacyCode, child);
      }
      await adoptLegacy(legacy, topCode, child, byCode);
      legacyPlanKey = legacyCode;
    }

    plan = byCode.get(planCode) ?? null;
    if (!plan) {
      const siblings = groupCodesOf(topCode, byCode).length - 1;
      plan = await createChild(top, input.mode, input.name, siblings + 1, input.features);
      byCode.set(planCode, plan);
      created = true;
    }
  }

  const planCode = plan.code.toUpperCase();
  const topCode = top.code.toUpperCase();
  const isChild = planCode !== topCode;

  // Redaktə: vitrində görünən ad və bulletlər (kod / slug dəyişmir — paketlər, stok və CRM bağı ona görədir)
  if (!created && isChild) {
    const patch: Prisma.StreamingPlatformUpdateInput = {};
    if (input.name && input.name !== plan.tierName) {
      patch.tierName = input.name;
      patch.label = `${top.label} ${input.name}`;
    }
    if (input.features !== undefined) patch.features = featuresFromText(input.features) as Prisma.InputJsonValue;
    if (!plan.isActive && input.cells.some((c) => c.on)) patch.isActive = true;
    if (Object.keys(patch).length) {
      plan = await prisma.streamingPlatform.update({ where: { code: plan.code }, data: patch });
      byCode.set(planCode, plan);
    }
  }

  if (input.cells.length) {
    const grid = await savePriceGrid({
      service: planCode,
      cells: input.cells.map((c) => ({ durationMonths: c.months, seats: c.seats, on: c.on })),
      byCode,
    });
    if (!grid.ok) return fail(grid.error, grid.status);
  }

  if (input.openService && !top.storeSellable) {
    const own = await prisma.serviceProduct.findMany({ where: { type: "STREAMING" }, select: { id: true, metadata: true } });
    await openStreamingService(
      topCode,
      byCode,
      new Set(own.filter((p) => productMeta(p.metadata).service === planCode).map((p) => p.id)),
    );
  }

  await revalidateStreaming(planCode);
  if (isChild) await revalidateStreaming(topCode);
  return { ok: true, planKey: planCode, serviceCode: topCode, created, legacyPlanKey };
}
