/**
 * Abunəlik paketinin CRM qiyməti (2026-11) — `ServiceProduct.metadata.crmPrice`.
 *
 * CRM `/pricing` streaming / music paketlərinin satış qiymətinin TƏK mənbəyidir. CRM hər paket üçün
 * iki qiymət hesablayıb `POST /api/partner/subscription-prices` ilə göndərir:
 *   - `newAznCents`    — ilk dəfə alan müştəri. Saytın göstərdiyi və tutduğu qiymət budur
 *                        (`priceAznCents`-ə yazılır, vitrin/səbət/checkout onu oxuyur).
 *   - `activeAznCents` — aktiv abunəçi profildən uzadanda ödədiyi qiymət. Saytda YALNIZ ipucudur
 *                        (alış səhifəsində "Aktiv abunəçilər uzadanda: X ₼").
 *
 * `crmPrice` olan paketin qiyməti store admin-də KİLİDLİDİR (read-only, server də gələn qiyməti yox
 * sayır). `isActive` isə store admin-in qərarı olaraq qalır — CRM ona toxunmur.
 *
 * ⚠️ Paket metadata-sını yenidən quran HƏR admin yolu `crmPrice`-ı saxlamalıdır (`keepCrmPrice`) —
 * yoxsa kilid səssizcə itir və növbəti CRM sinxronuna qədər admin qiyməti satılır.
 *
 * Client-safe SAF modul — prisma import ETMƏ (admin UI və alış səhifələri də oxuyur).
 */
import { isNetflixProduct, isSpotifyProduct } from "@/lib/storeScope";

export const CRM_PRICE_META_KEY = "crmPrice";

/** Admin-də kilidli qiymət xanasının izahı (tooltip / hint). */
export const CRM_PRICE_LOCK_NOTE = "Qiymət CRM /pricing-dən gəlir";

export type CrmPriceMeta = {
  /** CRM-in qiymət açarı (plan + müddət + nəfər) — mağaza onu şərh etmir, yalnız saxlayır. */
  key: string;
  newAznCents: number;
  activeAznCents: number | null;
  /** ISO vaxt — son CRM yazısı. */
  syncedAt: string;
};

function metaObject(metadata: unknown): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  return metadata as Record<string, unknown>;
}

function positiveInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** `metadata.crmPrice` — yoxdursa / pozuqdursa null. */
export function readCrmPrice(metadata: unknown): CrmPriceMeta | null {
  const raw = metaObject(metaObject(metadata)?.[CRM_PRICE_META_KEY]);
  if (!raw) return null;
  const newAznCents = positiveInt(raw.newAznCents);
  if (newAznCents == null) return null;
  return {
    key: typeof raw.key === "string" ? raw.key : "",
    newAznCents,
    activeAznCents: positiveInt(raw.activeAznCents),
    syncedAt: typeof raw.syncedAt === "string" ? raw.syncedAt : "",
  };
}

/** Paketin qiyməti CRM-dən gəlir → admin qiyməti dəyişə bilməz. */
export function isCrmPriced(metadata: unknown): boolean {
  return readCrmPrice(metadata) !== null;
}

/**
 * Yenidən qurulmuş metadata-ya köhnə `crmPrice`-ı qaytarır (admin yazma yolları üçün).
 * Köhnədə yoxdursa `next` olduğu kimi qayıdır.
 */
export function keepCrmPrice<T extends Record<string, unknown>>(next: T, previous: unknown): T {
  const prev = metaObject(previous)?.[CRM_PRICE_META_KEY];
  if (prev === undefined) return next;
  return { ...next, [CRM_PRICE_META_KEY]: prev };
}

/**
 * CRM qiymətinin aid olduğu paket: bütün `STREAMING` + music `PLATFORM` (`category = MUSIC` və ya
 * `musicBrand` dolu). WORK / AI platformaları (LinkedIn və s.) DAXİL DEYİL.
 */
export function isCrmPriceablePackage(type: string, metadata: unknown): boolean {
  if (type === "STREAMING") return true;
  if (type !== "PLATFORM") return false;
  const m = metaObject(metadata) ?? {};
  const category = String(m.category ?? "").trim().toUpperCase();
  if (category === "WORK" || category === "AI") return false;
  return category === "MUSIC" || String(m.musicBrand ?? "").trim() !== "";
}

/**
 * Alış səhifəsindəki "Aktiv abunəçilər uzadanda: X ₼" ipucu. Yalnız Netflix və Spotify — onların
 * sayt sifarişi CRM-ə gedir və profildən CRM qiyməti ilə uzadılır; qalan xidmətlərdə null.
 * CRM-in aktiv qiyməti saytın qiymətindən aşağı deyilsə də null (ipucunun mənası yoxdur).
 */
export function crmRenewalHintCents(p: { type: string; priceAznCents: number; metadata: unknown }): number | null {
  if (!isNetflixProduct(p.type, p.metadata) && !isSpotifyProduct(p.type, p.metadata)) return null;
  const active = readCrmPrice(p.metadata)?.activeAznCents ?? null;
  return active != null && active < p.priceAznCents ? active : null;
}
