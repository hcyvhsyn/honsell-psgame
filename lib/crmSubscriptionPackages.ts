/**
 * CRM ↔ mağaza abunəlik paketləri (2026-11) — partner API-nin SAF hissəsi.
 *
 *   GET  /api/partner/subscription-packages → `StorePackage[]` (CRM `/pricing` bunu oxuyub hər paketə qiymət hesablayır)
 *   POST /api/partner/subscription-prices   → `parseSubscriptionPricesBody` (CRM qiymətləri geri yazır)
 *   POST /api/partner/subscription-availability → `parseSubscriptionAvailabilityBody` (satışı aç / bağla)
 *   POST /api/partner/subscription-plans    → `parseSubscriptionPlanBody` (CRM-dən yeni paket / plan redaktəsi)
 *
 * Cavab / body formasını dəyişəndə CRM tərəfini də yenilə — CRM bu müqaviləyə görə yazılıb.
 * Qiymət metadata-sı: [lib/crmSubscriptionPrice.ts](crmSubscriptionPrice.ts).
 *
 * SAF modul — prisma import ETMƏ (test: `npm run test:crmprice`).
 */
import { isSellableServiceProduct, isSpotifyMusicBrand } from "@/lib/storeScope";
import {
  ACCESS_MODE_META,
  STREAMING_DURATION_OPTIONS,
  STREAMING_SEAT_OPTIONS,
  isLockedStreamingGroup,
  isStreamingAccessMode,
  productAccessMode,
  resolvePlatformGroup,
  type StreamingAccessMode,
} from "@/lib/streamingAccess";
import { getServiceVariant } from "@/lib/streamingVariants";
import { SPOTIFY_PLAN_LABELS, isValidSpotifyPlanTier } from "@/lib/platformSubscriptions";
import {
  CRM_AVAILABILITY_ACTIONS,
  availabilityState,
  readCrmPrice,
  regularPriceCents,
  type CrmAvailabilityAction,
  type CrmAvailabilityState,
} from "@/lib/crmSubscriptionPrice";

export type StorePackage = {
  id: string;
  type: "STREAMING" | "PLATFORM";
  title: string;
  isActive: boolean;
  /** priceAznCents / 100 — saytın hazırkı qiyməti. */
  priceAzn: number;
  /** Kampaniya: üstündən xətlənən adi qiymət (satış qiymətindən bahadırsa), yoxsa null. */
  regularAzn: number | null;
  /** metadata.durationMonths, default 1. */
  months: number;
  /** STREAMING metadata.seats (default 1); PLATFORM həmişə 1. */
  seats: number;
  /** STREAMING: metadata.service; PLATFORM: `${brand}:${planTier ?? ""}` (Spotify brendi → "SPOTIFY"). */
  planKey: string;
  /** Admin üçün oxunaqlı ad: "HBO Max · Paylaşımlı · Standart", "Netflix · Otaq · Evimdə", "Spotify · Individual". */
  planLabel: string;
  /** STREAMING: üst xidmət kodu (NETFLIX, HBO_MAX); PLATFORM: brend. */
  groupCode: string | null;
  accessMode: StreamingAccessMode | null;
  /** Netflix öz hesab planı: basic | standart | premium. */
  variantSlug: string | null;
  /** PLATFORM: INDIVIDUAL | DUO | FAMILY. */
  planTier: string | null;
  /** `isSellableServiceProduct` — saytda satış əhatəsindədirmi (aktivlikdən asılı deyil). */
  sellable: boolean;
  /** metadata.crmPrice — CRM-in son yazdığı qiymət (yoxdursa null → admin qiyməti). */
  crm: { key: string; newAzn: number; activeAzn: number | null; syncedAt: string } | null;
  /**
   * Satış vəziyyəti (2026-12, CRM-dən aç / bağla): `on` satışdadır, `off` bağlıdır, `waiting` açılıb amma CRM
   * qiymətini gözləyir (`crmActivateOnPrice`), `paused` CRM planı dayandırıb (`crmPaused` — «Satışa qaytar» açır).
   */
  availability: CrmAvailabilityState;
};

/** `StreamingPlatform`-dan ad qurmaq üçün lazım olan sahələr. */
export type PackagePlatformRow = {
  code: string;
  label: string;
  parentCode: string | null;
  accessMode: string | null;
  tierName: string;
};

export type PackageProductRow = {
  id: string;
  type: string;
  title: string;
  isActive: boolean;
  priceAznCents: number;
  metadata: unknown;
};

function metaObject(metadata: unknown): Record<string, unknown> {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return {};
  return metadata as Record<string, unknown>;
}

function positiveInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function upperOrNull(value: unknown): string | null {
  const s = typeof value === "string" ? value.trim().toUpperCase() : "";
  return s || null;
}

/** Netflix otaq kodu → `STREAMING_VARIANTS.NETFLIX` slug-ı (DB-də `tierName` boş ola bilər). */
const NETFLIX_CABINET_VARIANT_BY_CODE: Record<string, string> = {
  NETFLIX_YANIMDA: "yanimda",
  NETFLIX_EVIMD: "evimde",
  NETFLIX_EVIMD_VIP: "evimdevip",
};

/** Netflix rejimləri müştəriyə "öz hesab / otaq" kimi tanışdır; admin xidmətləri "Şəxsi / Paylaşımlı". */
function modeWord(mode: StreamingAccessMode, groupCode: string | null): string {
  if (isLockedStreamingGroup(groupCode)) return mode === "PERSONAL" ? "Öz hesab" : "Otaq";
  return ACCESS_MODE_META[mode].label.replace(/ hesab$/, "");
}

function joinLabel(parts: Array<string | null | undefined>, fallback: string): string {
  const out: string[] = [];
  for (const raw of parts) {
    const part = raw?.trim();
    if (part && !out.includes(part)) out.push(part);
  }
  return out.length ? out.join(" · ") : fallback;
}

export function buildStorePackage(
  p: PackageProductRow,
  platformsByCode: ReadonlyMap<string, PackagePlatformRow>,
): StorePackage {
  const m = metaObject(p.metadata);
  const crm = readCrmPrice(m);
  const regular = regularPriceCents(m, p.priceAznCents);
  const base = {
    id: p.id,
    title: p.title,
    isActive: p.isActive,
    priceAzn: p.priceAznCents / 100,
    regularAzn: regular != null ? regular / 100 : null,
    months: positiveInt(m.durationMonths) ?? 1,
    sellable: isSellableServiceProduct({ type: p.type, metadata: p.metadata }),
    availability: availabilityState(p),
    crm: crm
      ? {
          key: crm.key,
          newAzn: crm.newAznCents / 100,
          activeAzn: crm.activeAznCents != null ? crm.activeAznCents / 100 : null,
          syncedAt: crm.syncedAt,
        }
      : null,
  };

  if (p.type === "STREAMING") {
    const service = String(m.service ?? "").trim().toUpperCase();
    const row = service ? platformsByCode.get(service) : undefined;
    const group = resolvePlatformGroup(row ?? { code: service });
    const accessMode = productAccessMode(m) ?? group.accessMode;
    // Köhnə (rejimsiz) paketin `service`-i üst xidmətin özüdür — qrupu da odur.
    const groupCode = upperOrNull(m.groupCode) ?? group.parentCode ?? (service || null);
    const variantSlug = typeof m.variantSlug === "string" && m.variantSlug.trim() ? m.variantSlug.trim() : null;

    const groupLabel = groupCode
      ? platformsByCode.get(groupCode)?.label ?? (isLockedStreamingGroup(groupCode) ? "Netflix" : groupCode)
      : null;
    const cabinetSlug = NETFLIX_CABINET_VARIANT_BY_CODE[service];
    const tierName =
      (variantSlug ? getServiceVariant(service, variantSlug)?.name : null) ??
      (row?.tierName?.trim() ||
        (cabinetSlug ? getServiceVariant("NETFLIX", cabinetSlug)?.name : null) ||
        (row && group.parentCode ? row.label : null));

    return {
      ...base,
      type: "STREAMING",
      seats: positiveInt(m.seats) ?? 1,
      planKey: service,
      planLabel: joinLabel([groupLabel, accessMode ? modeWord(accessMode, groupCode) : null, tierName], p.title),
      groupCode,
      accessMode,
      variantSlug,
      planTier: null,
    };
  }

  const brandRaw = String(m.musicBrand ?? "").trim().toUpperCase();
  const brand = isSpotifyMusicBrand(brandRaw) ? "SPOTIFY" : brandRaw;
  const tierRaw = String(m.planTier ?? "").trim().toUpperCase();
  const planTier = isValidSpotifyPlanTier(tierRaw) ? tierRaw : null;
  const brandLabel = brand === "SPOTIFY" ? "Spotify" : platformsByCode.get(brandRaw)?.label ?? (brandRaw || null);

  return {
    ...base,
    type: "PLATFORM",
    seats: 1,
    planKey: `${brand}:${planTier ?? ""}`,
    planLabel: joinLabel([brandLabel, planTier ? SPOTIFY_PLAN_LABELS[planTier] : null], p.title),
    groupCode: brand || null,
    accessMode: null,
    variantSlug: null,
    planTier,
  };
}

/** Sabit sıra: STREAMING əvvəl, sonra qrup → plan → variant → nəfər → müddət. */
export function compareStorePackages(a: StorePackage, b: StorePackage): number {
  if (a.type !== b.type) return a.type === "STREAMING" ? -1 : 1;
  return (
    (a.groupCode ?? "").localeCompare(b.groupCode ?? "") ||
    a.planKey.localeCompare(b.planKey) ||
    (a.variantSlug ?? "").localeCompare(b.variantSlug ?? "") ||
    a.seats - b.seats ||
    a.months - b.months ||
    a.id.localeCompare(b.id)
  );
}

// ─── Xidmətlər (CRM-də "yeni paket" pəncərəsi üçün) ─────────────────────────

export type StoreServicePlan = {
  planKey: string;
  name: string;
  accessMode: StreamingAccessMode | null;
  isActive: boolean;
  /** Plan kartının bulletləri — admin mətni formatında olan sətirlər ("+ ", "- ", "! "). */
  featuresText: string;
};

/** Saytın üst streaming xidməti (HBO Max, Prime Video…) və planları. */
export type StoreService = {
  code: string;
  label: string;
  isActive: boolean;
  /** "Saytda satılır" açarı (Netflix koda görə həmişə açıqdır). */
  sellable: boolean;
  /** Netflix — planlar kodda qurulub, CRM-dən plan əlavə olunmur. */
  locked: boolean;
  plans: StoreServicePlan[];
  /**
   * Plansız köhnə paketlər (`metadata.service` = xidmətin özü). Xidmətə İLK plan əlavə olunanda vitrin yalnız planları
   * göstərir — bu paketlər itməsin deyə onlar da adlı plana çevrilir (`legacyName`).
   */
  legacyPackages: number;
};

export type StoreServiceRow = PackagePlatformRow & {
  category: string;
  isActive: boolean;
  storeSellable: boolean;
  featuresText: string;
};

export function buildStoreServices(rows: readonly StoreServiceRow[], packages: readonly StorePackage[]): StoreService[] {
  const plansByParent = new Map<string, StoreServicePlan[]>();
  for (const r of rows) {
    const g = resolvePlatformGroup(r);
    if (!g.parentCode) continue;
    const list = plansByParent.get(g.parentCode) ?? [];
    list.push({
      planKey: r.code.toUpperCase(),
      name: r.tierName.trim() || r.label,
      accessMode: g.accessMode,
      isActive: r.isActive,
      featuresText: r.featuresText,
    });
    plansByParent.set(g.parentCode, list);
  }
  return rows
    .filter((r) => r.category === "STREAMING" && !resolvePlatformGroup(r).parentCode)
    .map((r) => {
      const code = r.code.toUpperCase();
      const locked = isLockedStreamingGroup(code);
      return {
        code,
        label: r.label,
        isActive: r.isActive,
        sellable: locked || r.storeSellable,
        locked,
        plans: plansByParent.get(code) ?? [],
        legacyPackages: locked ? 0 : packages.filter((p) => p.type === "STREAMING" && p.planKey === code).length,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

// ─── POST /api/partner/subscription-prices body ─────────────────────────────

export const MAX_CRM_PRICE_ITEMS = 500;
export const MAX_CRM_PRICE_KEY_LENGTH = 200;
const MAX_ID_LENGTH = 100;
/** Ağlabatan yuxarı hədd (100 000 ₼) — admin qiymət cədvəli ilə eyni. */
const MAX_PRICE_CENTS = 10_000_000;

export type CrmPriceItem = {
  id: string;
  key: string;
  newAznCents: number;
  activeAznCents: number | null;
  /** Kampaniya: adi (xətlənən) qiymət. `null` — kampaniya yoxdur; sahə yoxdursa (köhnə CRM) toxunulmur. */
  regularAznCents?: number | null;
};

export type ParsedCrmPrices =
  | { ok: true; items: CrmPriceItem[]; release: string[] }
  | { ok: false; error: string };

function isCents(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_PRICE_CENTS;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH;
}

/**
 * `{ items: [{ id, key, newAznCents, activeAznCents, regularAznCents? }], release?: string[] }` — səhv body → `ok: false`
 * (route 400 qaytarır). Eyni id iki dəfə və ya həm `items`-də, həm `release`-də → səhv (qərar birmənalı olsun).
 */
export function parseSubscriptionPricesBody(body: unknown): ParsedCrmPrices {
  const fail = (error: string): ParsedCrmPrices => ({ ok: false, error });
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Body JSON obyekt olmalıdır.");
  const b = body as Record<string, unknown>;

  const rawItems = b.items === undefined ? [] : b.items;
  if (!Array.isArray(rawItems)) return fail("`items` massiv olmalıdır.");
  if (rawItems.length > MAX_CRM_PRICE_ITEMS) return fail(`\`items\` ən çox ${MAX_CRM_PRICE_ITEMS} sətir ola bilər.`);

  const rawRelease = b.release == null ? [] : b.release;
  if (!Array.isArray(rawRelease)) return fail("`release` id massivi olmalıdır.");
  if (rawRelease.length > MAX_CRM_PRICE_ITEMS) return fail(`\`release\` ən çox ${MAX_CRM_PRICE_ITEMS} id ola bilər.`);

  const seen = new Set<string>();
  const items: CrmPriceItem[] = [];
  for (const [i, raw] of rawItems.entries()) {
    const at = `items[${i}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail(`${at} obyekt olmalıdır.`);
    const r = raw as Record<string, unknown>;
    if (!isId(r.id)) return fail(`${at}.id boş olmayan string olmalıdır.`);
    if (seen.has(r.id)) return fail(`${at}.id təkrarlanır: ${r.id}`);
    const key = typeof r.key === "string" ? r.key.trim() : "";
    if (!key || key.length > MAX_CRM_PRICE_KEY_LENGTH) {
      return fail(`${at}.key boş olmayan string olmalıdır (ən çox ${MAX_CRM_PRICE_KEY_LENGTH} simvol).`);
    }
    if (!isCents(r.newAznCents)) return fail(`${at}.newAznCents müsbət tam ədəd (qəpik) olmalıdır.`);
    const active = r.activeAznCents ?? null;
    if (active !== null && !isCents(active)) return fail(`${at}.activeAznCents müsbət tam ədəd (qəpik) və ya null olmalıdır.`);
    const regular = r.regularAznCents;
    if (regular !== undefined && regular !== null && !isCents(regular)) {
      return fail(`${at}.regularAznCents müsbət tam ədəd (qəpik) və ya null olmalıdır.`);
    }
    seen.add(r.id);
    items.push({
      id: r.id,
      key,
      newAznCents: r.newAznCents,
      activeAznCents: active,
      ...(regular !== undefined ? { regularAznCents: regular } : {}),
    });
  }

  const release: string[] = [];
  for (const [i, id] of rawRelease.entries()) {
    if (!isId(id)) return fail(`release[${i}] boş olmayan string olmalıdır.`);
    if (seen.has(id)) return fail(`release[${i}] təkrarlanır və ya \`items\`-də də var: ${id}`);
    seen.add(id);
    release.push(id);
  }

  return { ok: true, items, release };
}

// ─── POST /api/partner/subscription-availability body ───────────────────────

export type CrmAvailabilityItem = { id: string; action: CrmAvailabilityAction };

export type ParsedCrmAvailability =
  | { ok: true; items: CrmAvailabilityItem[]; openService: boolean }
  | { ok: false; error: string };

/**
 * `{ items: [{ id, action: "on" | "off" | "pause" | "resume" }] }` — səhv body → `ok: false` (route 400).
 * Eyni id iki dəfə → səhv (qərar birmənalı olsun). Boş siyahı səhv deyil (heç nə dəyişmir).
 * `openService: true` — paket açılırsa, amma xidmətin "Saytda satılır" açarı bağlıdırsa, xidmət də açılır.
 */
export function parseSubscriptionAvailabilityBody(body: unknown): ParsedCrmAvailability {
  const fail = (error: string): ParsedCrmAvailability => ({ ok: false, error });
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Body JSON obyekt olmalıdır.");
  const raw = (body as Record<string, unknown>).items;
  if (!Array.isArray(raw)) return fail("`items` massiv olmalıdır.");
  if (raw.length > MAX_CRM_PRICE_ITEMS) return fail(`\`items\` ən çox ${MAX_CRM_PRICE_ITEMS} sətir ola bilər.`);
  const seen = new Set<string>();
  const items: CrmAvailabilityItem[] = [];
  for (const [i, entry] of raw.entries()) {
    const at = `items[${i}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return fail(`${at} obyekt olmalıdır.`);
    const r = entry as Record<string, unknown>;
    if (!isId(r.id)) return fail(`${at}.id boş olmayan string olmalıdır.`);
    if (seen.has(r.id)) return fail(`${at}.id təkrarlanır: ${r.id}`);
    if (!CRM_AVAILABILITY_ACTIONS.includes(r.action as CrmAvailabilityAction)) {
      return fail(`${at}.action on | off | pause | resume olmalıdır.`);
    }
    seen.add(r.id);
    items.push({ id: r.id, action: r.action as CrmAvailabilityAction });
  }
  return { ok: true, items, openService: (body as Record<string, unknown>).openService === true };
}

// ─── POST /api/partner/subscription-plans body ──────────────────────────────

export type CrmPlanCell = { months: number; seats: number; on: boolean };

export type CrmPlanInput = {
  /** Mövcud plan (redaktə) — boşdursa yeni plan yaranır. */
  planKey: string | null;
  /** Mövcud üst xidmətin kodu; boşdursa `serviceName` ilə yeni xidmət açılır. */
  serviceCode: string | null;
  serviceName: string;
  /** Planın adı ("Reklamlı"). Redaktədə boşdursa ad dəyişmir. */
  name: string;
  mode: StreamingAccessMode;
  /** Plan bulletləri (admin mətni). undefined — toxunulmur. */
  features?: string;
  cells: CrmPlanCell[];
  /** Xidmət saytda satılmırsa açılsın. */
  openService: boolean;
  /** Xidmətin plansız köhnə paketlərinə veriləcək plan adı (bax `StoreService.legacyPackages`). */
  legacyName: string;
};

export type ParsedCrmPlan = { ok: true; plan: CrmPlanInput } | { ok: false; error: string };

const MAX_PLAN_NAME = 60;

function shortText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

export function parseSubscriptionPlanBody(body: unknown): ParsedCrmPlan {
  const fail = (error: string): ParsedCrmPlan => ({ ok: false, error });
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Body JSON obyekt olmalıdır.");
  const b = body as Record<string, unknown>;

  const planKey = upperOrNull(b.planKey);
  const serviceCode = upperOrNull(b.serviceCode);
  const serviceName = shortText(b.serviceName, MAX_PLAN_NAME);
  const name = shortText(b.name, MAX_PLAN_NAME);
  if (!planKey && !serviceCode && !serviceName) return fail("Xidmət seçilməyib.");
  if (!planKey && !name) return fail("Paketin adı tələb olunur.");
  const mode = b.mode === undefined ? "SHARED" : b.mode;
  if (!isStreamingAccessMode(mode)) return fail("`mode` SHARED və ya PERSONAL olmalıdır.");
  if (b.features !== undefined && typeof b.features !== "string") return fail("`features` mətn olmalıdır.");

  const rawCells = b.cells === undefined ? [] : b.cells;
  if (!Array.isArray(rawCells) || rawCells.length > 40) return fail("`cells` massiv olmalıdır (ən çox 40).");
  const cells: CrmPlanCell[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of rawCells.entries()) {
    const c = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const months = Number(c.months);
    const seats = Number(c.seats ?? 1);
    if (!STREAMING_DURATION_OPTIONS.includes(months)) return fail(`cells[${i}].months 1/2/3/6/12 olmalıdır.`);
    if (!STREAMING_SEAT_OPTIONS.includes(seats)) return fail(`cells[${i}].seats 1 və ya 2 olmalıdır.`);
    if (mode === "PERSONAL" && seats !== 1) return fail("Şəxsi hesab planı yalnız 1 nəfərlikdir.");
    if (typeof c.on !== "boolean") return fail(`cells[${i}].on true / false olmalıdır.`);
    const k = `${months}:${seats}`;
    if (seen.has(k)) return fail(`cells[${i}] təkrarlanır: ${k}`);
    seen.add(k);
    cells.push({ months, seats, on: c.on });
  }

  return {
    ok: true,
    plan: {
      planKey,
      serviceCode,
      serviceName,
      name,
      mode,
      ...(b.features !== undefined ? { features: (b.features as string).slice(0, 3000) } : {}),
      cells,
      openService: b.openService === true,
      legacyName: shortText(b.legacyName, MAX_PLAN_NAME),
    },
  };
}
