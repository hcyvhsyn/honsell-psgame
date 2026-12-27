import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma/client";
import { getStreamingPlatformByCode } from "@/lib/streamingPlatforms";
import { getServiceVariantConfig, getServiceVariantSlugs } from "@/lib/streamingVariants";
import { streamingUsesCustomerEmail } from "@/lib/streamingCart";
import { NETFLIX_SERVICE_CODES, STORE_SELLABLE_META_KEY, isNetflixProduct } from "@/lib/storeScope";
import { serviceProductTitle } from "@/lib/serviceProductTitle";
import {
  STREAMING_DURATION_OPTIONS,
  STREAMING_SEAT_OPTIONS,
  isLockedStreamingGroup,
  resolvePlatformGroup,
} from "@/lib/streamingAccess";
import { CRM_PAUSED_KEY, isCrmPaused, lockedAdminPrice, waitsCrmPrice, withCrmActivation } from "@/lib/crmSubscriptionPrice";

/**
 * Streaming plan / paket yazma məntiqi — store admin (`/api/admin/streaming`) və CRM
 * (`/api/partner/subscription-plans`) EYNİ funksiyalardan keçir ki, cihaz / VPN / şəkil / referal / qrup sahələri
 * və "qiymətsiz paket CRM qiymətini gözləyir" qaydası bir yerdə qalsın.
 */

export const VALID_DURATIONS = new Set(STREAMING_DURATION_OPTIONS);
export const VALID_SEATS = new Set(STREAMING_SEAT_OPTIONS);
const ALLOWED_DEVICES = new Set(["computer", "tv", "phone", "tablet"]);
export type PlatformRow = Awaited<ReturnType<typeof prisma.streamingPlatform.findMany>>[number];

export function metadataObject(metadata: unknown): Record<string, unknown> {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return {};
  return metadata as Record<string, unknown>;
}

export function normalizeDevices(value: unknown) {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  return value
    .map((d) => String(d))
    .filter((d) => {
      if (!ALLOWED_DEVICES.has(d) || seen.has(d)) return false;
      seen.add(d);
      return true;
    });
}

export function productMeta(metadata: unknown) {
  const raw = metadataObject(metadata);
  const referralPct = Number(raw.referralPct);
  return {
    raw,
    service: String(raw.service ?? "").toUpperCase(),
    variantSlug: typeof raw.variantSlug === "string" ? raw.variantSlug.trim() : "",
    durationMonths: Number(raw.durationMonths ?? 0),
    seats: Number(raw.seats ?? 1) || 1,
    devices: normalizeDevices(raw.devices),
    vpnRequired: Boolean(raw.vpnRequired),
    referralEnabled: raw.referralEnabled !== false,
    referralPct: Number.isFinite(referralPct) && referralPct >= 0 ? Math.min(100, referralPct) : null,
  };
}

export function productService(metadata: unknown) {
  return productMeta(metadata).service;
}

// ─── Qrup (Şəxsi / Paylaşımlı) ────────────────────────────────────────────

export async function loadPlatformMap(): Promise<Map<string, PlatformRow>> {
  const rows = await prisma.streamingPlatform.findMany();
  return new Map(rows.map((r) => [r.code.toUpperCase(), r]));
}

/** Plan kodu + bütün qrup kodları (üst xidmət özü və planları). */
export function groupCodesOf(topCode: string, byCode: Map<string, PlatformRow>): string[] {
  const top = topCode.toUpperCase();
  const codes = [top];
  for (const row of byCode.values()) {
    if (resolvePlatformGroup(row).parentCode === top) codes.push(row.code.toUpperCase());
  }
  return codes;
}

/**
 * Plan məlumatından paket metadata-sına köçürülən sahələr — checkout / səbət / satış əhatəsi
 * bunları DB-yə getmədən sinxron oxuyur (lib/streamingAccess.ts başlığına bax).
 */
export function derivedFields(service: string, byCode: Map<string, PlatformRow>) {
  const code = service.toUpperCase();
  const row = byCode.get(code);
  const group = resolvePlatformGroup(row ?? { code });
  const top = group.parentCode ? byCode.get(group.parentCode) : row;
  const isNetflix = NETFLIX_SERVICE_CODES.includes(code);
  return {
    accessMode: group.accessMode,
    groupCode: group.parentCode,
    // Netflix koda görə satılır — bayraq yalnız admin-dən açılan xidmətlər üçündür.
    storeSellable: !isNetflix && Boolean(top?.storeSellable),
    deliveryMode:
      streamingUsesCustomerEmail(code) || group.accessMode === "PERSONAL" ? ("GMAIL" as const) : ("CODE" as const),
    groupImageUrl: top?.heroImageUrl?.trim() || null,
  };
}

export function applyDerived(meta: Record<string, unknown>, d: ReturnType<typeof derivedFields>) {
  const out: Record<string, unknown> = { ...meta, deliveryMode: d.deliveryMode };
  if (d.accessMode) out.accessMode = d.accessMode;
  else delete out.accessMode;
  if (d.groupCode) out.groupCode = d.groupCode;
  else delete out.groupCode;
  if (d.storeSellable) out[STORE_SELLABLE_META_KEY] = true;
  else delete out[STORE_SELLABLE_META_KEY];
  return out;
}

/** Plan / xidmət dəyişəndə həmin kodların bütün paketlərinə köçürülən sahələri yenidən yazır. */
export async function syncProductsForCodes(codes: string[], byCode: Map<string, PlatformRow>) {
  const set = new Set(codes.map((c) => c.toUpperCase()));
  const products = await prisma.serviceProduct.findMany({
    where: { type: "STREAMING" },
    select: { id: true, metadata: true },
  });
  const ops = products
    .filter((p) => set.has(productService(p.metadata)))
    .map((p) => {
      const raw = metadataObject(p.metadata);
      const next = applyDerived(raw, derivedFields(productService(p.metadata), byCode));
      return prisma.serviceProduct.update({
        where: { id: p.id },
        data: { metadata: next as Prisma.InputJsonValue },
      });
    });
  if (ops.length) await prisma.$transaction(ops);
  return ops.length;
}

export async function revalidateStreaming(service?: string) {
  // Ana səhifənin datası `unstable_cache`-dədir (tag "home") — kart qiyməti / satış açarı dərhal düşsün.
  revalidateTag("home");
  revalidatePath("/");
  revalidatePath("/streaming");
  revalidatePath("/music");
  revalidatePath("/qazan");
  if (!service) return;
  const meta = await getStreamingPlatformByCode(service);
  if (!meta) return;
  revalidatePath(meta.category === "MUSIC" ? `/music/${meta.slug}` : `/streaming/${meta.slug}`);
  // Plan səhifəsi üst xidmətə yönləndirir — alış ekranı üst xidmətin səhifəsidir.
  if (meta.parentCode) {
    const parent = await getStreamingPlatformByCode(meta.parentCode);
    if (parent) revalidatePath(`/streaming/${parent.slug}`);
  }
}

// Platforma şəkli (metadata.platformImageUrl) — xidmət üzrə bütün paketlərdə
// eyni saxlanılır. Hər hansı paketdən birinci tapılanı qaytarır.
export function servicePlatformImageFromProducts(
  products: Array<{ id?: string; metadata: unknown }>,
  service: string,
  excludedId?: string,
) {
  const normalized = service.toUpperCase();
  for (const p of products) {
    if (excludedId && p.id === excludedId) continue;
    if (productService(p.metadata) !== normalized) continue;
    const img = metadataObject(p.metadata).platformImageUrl;
    if (typeof img === "string" && img.trim()) return img.trim();
  }
  return null;
}

export function serviceImageFromProducts(
  products: Array<{ id: string; imageUrl: string | null; metadata: unknown }>,
  service: string,
  excludedId?: string,
) {
  const normalized = service.toUpperCase();
  return (
    products.find(
      (p) => p.id !== excludedId && productService(p.metadata) === normalized && p.imageUrl,
    )?.imageUrl ??
    products.find((p) => productService(p.metadata) === normalized && p.imageUrl)?.imageUrl ??
    null
  );
}

export function serviceAccessFromProducts(
  products: Array<{ metadata: unknown }>,
  service: string,
  platform?: PlatformRow | null,
) {
  const normalized = service.toUpperCase();
  const metas = products
    .map((p) => productMeta(p.metadata))
    .filter((m) => m.service === normalized);
  // Paket hələ yoxdursa plan yaradılanda seçilən cihaz/VPN götürülür.
  if (metas.length === 0 && platform) {
    return { devices: normalizeDevices(platform.devices), vpnRequired: platform.vpnRequired };
  }
  const devicesSource = metas.find((m) => m.devices.length > 0);

  return {
    devices: devicesSource?.devices ?? [],
    vpnRequired: metas.some((m) => m.vpnRequired),
  };
}

export function serviceReferralFromProducts(
  products: Array<{ id?: string; metadata: unknown }>,
  service: string,
  excludedId?: string,
) {
  const normalized = service.toUpperCase();
  const metas = products
    .filter((p) => p.id !== excludedId)
    .map((p) => productMeta(p.metadata))
    .filter((m) => m.service === normalized);
  const source = metas.find((m) => m.referralPct != null) ?? metas[0];

  return {
    hasOverride: Boolean(source && source.referralPct != null),
    referralEnabled: source?.referralEnabled ?? true,
    referralPct: source?.referralPct ?? null,
  };
}

/**
 * Yeni paketin metadata-sı. Qiymət cədvəli (SAVE_PRICE_GRID) və detallı redaktə (UPSERT_PRODUCT)
 * eyni funksiyadan keçir ki, cihaz/VPN/şəkil/referal/qrup sahələri bir yerdə qurulsun.
 */
export function buildProductMetadata(params: {
  service: string;
  variantSlug: string;
  durationMonths: number;
  seats: number;
  originalPriceAznCents: number | null;
  existing: Array<{ id: string; imageUrl: string | null; metadata: unknown }>;
  excludedId?: string;
  byCode: Map<string, PlatformRow>;
}) {
  const { service, variantSlug, durationMonths, seats, originalPriceAznCents, existing, excludedId, byCode } = params;
  const access = serviceAccessFromProducts(existing, service, byCode.get(service));
  const derived = derivedFields(service, byCode);
  const platformImage = servicePlatformImageFromProducts(existing, service) ?? derived.groupImageUrl;
  const referral = serviceReferralFromProducts(existing, service, excludedId);
  return applyDerived(
    {
      service,
      durationMonths,
      seats,
      devices: access.devices,
      vpnRequired: access.vpnRequired,
      ...(variantSlug ? { variantSlug } : {}),
      ...(platformImage ? { platformImageUrl: platformImage } : {}),
      ...(referral.hasOverride
        ? {
            referralEnabled: referral.referralEnabled,
            referralPct: referral.referralEnabled ? referral.referralPct ?? 0 : 0,
          }
        : {}),
      ...(originalPriceAznCents != null ? { originalPriceAznCents } : {}),
    },
    derived,
  );
}

/** Cədvəldən yaranan paketin adı: "HBO Max Standart · paylaşımlı · 3 ay · 2 nəfər". */
export function autoProductTitle(params: {
  service: string;
  variantSlug: string;
  durationMonths: number;
  seats: number;
  byCode: Map<string, PlatformRow>;
}) {
  const { service, variantSlug, durationMonths, seats, byCode } = params;
  // Netflix planları kodda kilidlidir: ad metadata-dan (StreamingPlatform sətri olmayanda "NETFLIX_VVIP 1 ay" yazılırdı)
  if (isNetflixProduct("STREAMING", { service })) {
    return serviceProductTitle({ type: "STREAMING", metadata: { service, variantSlug, durationMonths, seats } });
  }
  const row = byCode.get(service);
  const group = resolvePlatformGroup(row ?? { code: service });
  const variantName = getServiceVariantConfig(service)?.variants.find((v) => v.slug === variantSlug)?.name ?? "";
  const seatPart = seats > 1 ? ` · ${seats} nəfər` : "";
  // Netflix-in köhnə adlandırması saxlanılır (sifariş tarixçəsində eyni görünsün).
  if (!row || isLockedStreamingGroup(group.parentCode) || !group.parentCode || !group.accessMode) {
    const base = row?.label ?? service;
    return `${base}${variantName ? ` ${variantName}` : ""} ${durationMonths} ay${seats > 1 ? ` · ${seats} nəfərlik` : ""}`;
  }
  const parentLabel = byCode.get(group.parentCode)?.label ?? group.parentCode;
  const tier = row.tierName?.trim() || row.label;
  const modeWord = group.accessMode === "PERSONAL" ? "şəxsi hesab" : "paylaşımlı";
  return `${parentLabel} ${tier} · ${modeWord} · ${durationMonths} ay${seatPart}`;
}

/** Bu plan yalnız 1 nəfərlikdir? (şəxsi hesab, Netflix hesab planı) */
export function isSingleSeatService(service: string, byCode: Map<string, PlatformRow>) {
  if (getServiceVariantConfig(service)?.inlineVariantPicker) return true;
  const row = byCode.get(service);
  return resolvePlatformGroup(row ?? { code: service }).accessMode === "PERSONAL";
}

export function validateVariant(service: string, variantSlug: string): string | null {
  const variantCfg = getServiceVariantConfig(service);
  if (variantSlug && !getServiceVariantSlugs(service).includes(variantSlug)) return "Variant düzgün deyil.";
  if (variantCfg && !variantSlug) return `${service} üçün variant (tier) seçilməlidir.`;
  return null;
}

function legacyPriceFilled(value: unknown): boolean {
  if (value === "" || value == null) return false;
  return Number.isFinite(Number(String(value).replace(",", ".")));
}

export type SavePriceGridResult =
  | { ok: true; service: string; created: number; updated: number; disabled: number; waitingCrm: number }
  | { ok: false; error: string; status: number };

/**
 * Bir planın (+ Netflix hesab variantı) müddət × nəfər xanaları — "satışda / satışda deyil". Qiymət yazılmır
 * (CRM-dəndir): söndürülən xana satışdan çıxır (silinmir), açılan xana qiyməti varsa aktivləşir, yoxdursa
 * qiymətsiz və passiv yaranır + `crmActivateOnPrice` → CRM ilk qiyməti göndərəndə özü satışa çıxır.
 */
export async function savePriceGrid(input: {
  service: string;
  variantSlug?: string;
  cells: unknown[];
  byCode: Map<string, PlatformRow>;
}): Promise<SavePriceGridResult> {
  const fail = (error: string, status: number): SavePriceGridResult => ({ ok: false, error, status });
  const service = input.service.trim().toUpperCase();
  const variantSlug = String(input.variantSlug ?? "").trim();
  const cellsRaw = input.cells;
  const byCode = input.byCode;
  if (!service) return fail("Plan seçilməyib.", 400);
  const variantError = validateVariant(service, variantSlug);
  if (variantError) return fail(variantError, 400);
  if (cellsRaw.length === 0 || cellsRaw.length > 40) {
    return fail("Cədvəl boşdur.", 400);
  }

  if (!byCode.has(service)) {
    return fail("Plan tapılmadı.", 404);
  }
  const singleSeat = isSingleSeatService(service, byCode);

  type Cell = { durationMonths: number; seats: number; on: boolean };
  const cells: Cell[] = [];
  const seen = new Set<string>();
  for (const raw of cellsRaw) {
    const c = metadataObject(raw);
    const durationMonths = Number(c.durationMonths);
    const seats = Number(c.seats ?? 1);
    const on = typeof c.on === "boolean" ? c.on : legacyPriceFilled(c.priceAzn);
    if (!VALID_DURATIONS.has(durationMonths) || !VALID_SEATS.has(seats)) {
      return fail("Müddət və ya nəfər sayı düzgün deyil.", 400);
    }
    if (singleSeat && seats !== 1) {
      return fail("Şəxsi hesab planı yalnız 1 nəfərlikdir.", 400);
    }
    const key = `${durationMonths}:${seats}`;
    if (seen.has(key)) continue;
    seen.add(key);
    cells.push({ durationMonths, seats, on });
  }

  const existing = await prisma.serviceProduct.findMany({
    where: { type: "STREAMING" },
    select: { id: true, imageUrl: true, metadata: true, isActive: true, priceAznCents: true },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });
  const own = existing.filter((p) => {
    const m = productMeta(p.metadata);
    return m.service === service && m.variantSlug === variantSlug;
  });
  const derived = derivedFields(service, byCode);
  const defaultImage = serviceImageFromProducts(existing, service) ?? derived.groupImageUrl;

  const ops: Prisma.PrismaPromise<unknown>[] = [];
  let created = 0;
  let updated = 0;
  let disabled = 0;
  // Açılıb, amma CRM qiyməti hələ yoxdur — CRM qiyməti gələndə satışa çıxacaq.
  let waitingCrm = 0;
  for (const cell of cells) {
    const matches = own.filter((p) => {
      const m = productMeta(p.metadata);
      return m.durationMonths === cell.durationMonths && m.seats === cell.seats;
    });
    if (!cell.on) {
      for (const p of matches.filter((x) => x.isActive || waitsCrmPrice(x.metadata))) {
        const raw = withCrmActivation(metadataObject(p.metadata), false);
        ops.push(
          prisma.serviceProduct.update({
            where: { id: p.id },
            data: { isActive: false, metadata: raw as Prisma.InputJsonValue },
          }),
        );
        disabled += 1;
      }
      continue;
    }
    const target = matches.find((p) => p.priceAznCents > 0) ?? matches[0];
    if (target) {
      const priced = lockedAdminPrice(target, true);
      // `applyDerived` metadata-nı yayır — `crmPrice` qalır.
      const raw = withCrmActivation(applyDerived(metadataObject(target.metadata), derived), priced.waitForCrm);
      if (priced.waitForCrm) waitingCrm += 1;
      // Əl ilə açılan paket daha "CRM dayandırıb" sayılmır
      const wasPaused = isCrmPaused(target.metadata);
      delete (raw as Record<string, unknown>)[CRM_PAUSED_KEY];
      if (!wasPaused && target.isActive === priced.isActive && waitsCrmPrice(target.metadata) === priced.waitForCrm) continue;
      ops.push(
        prisma.serviceProduct.update({
          where: { id: target.id },
          data: { isActive: priced.isActive, metadata: raw as Prisma.InputJsonValue },
        }),
      );
      if (!priced.waitForCrm) updated += 1;
      continue;
    }
    const metadata = withCrmActivation(
      buildProductMetadata({
        service,
        variantSlug,
        durationMonths: cell.durationMonths,
        seats: cell.seats,
        originalPriceAznCents: null,
        existing,
        byCode,
      }),
      true,
    );
    ops.push(
      prisma.serviceProduct.create({
        data: {
          type: "STREAMING",
          title: autoProductTitle({ service, variantSlug, durationMonths: cell.durationMonths, seats: cell.seats, byCode }),
          description: null,
          imageUrl: defaultImage,
          // Qiymət CRM-dən gələnə qədər 0 və passiv — `crmActivateOnPrice` ilə CRM qiyməti gələndə satışa çıxır.
          priceAznCents: 0,
          isActive: false,
          // Müddət sırası: vitrin `sortOrder` → qiymət sırası ilə düzür.
          sortOrder: cell.durationMonths + (cell.seats - 1) * 100,
          metadata: metadata as Prisma.InputJsonValue,
        },
      }),
    );
    created += 1;
    waitingCrm += 1;
  }

  if (ops.length) await prisma.$transaction(ops);
  return { ok: true, service, created, updated, disabled, waitingCrm };
}
