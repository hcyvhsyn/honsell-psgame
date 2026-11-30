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
 * **Qiymət store admin-də HEÇ VAXT yazılmır** (2026-11-30, sahibin qərarı — "qiymətləri CRM-dən təyin edək"):
 * bütün CRM-ə aid paketlər (`isCrmPriceablePackage` — STREAMING + music PLATFORM) kilidlidir, CRM qiyməti
 * hələ gəlməyibsə də (`isAdminPriceLocked`). Əvvəl kilid yalnız `crmPrice` olan paketdə idi və bağlanmamış
 * planlar (HBO Max, Prime…) saytda əl ilə qiymətlənirdi. `isActive` store admin-in qərarı olaraq qalır.
 * Qiyməti olmayan paket satışa çıxa bilməz: admin onu "aç"anda `crmActivateOnPrice` qoyulur və CRM ilk
 * qiyməti göndərəndə paket özü satışa çıxır (`/api/partner/subscription-prices`).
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

/** Admin "satışa çıxar" dedi, amma CRM qiyməti hələ yoxdur — CRM ilk qiyməti yazanda paket aktivləşir. */
export const CRM_ACTIVATE_ON_PRICE_KEY = "crmActivateOnPrice";

/** Admin-də qiyməti hələ gəlməmiş xananın izahı. */
export const CRM_PRICE_PENDING_NOTE = "CRM qiyməti gözlənilir — CRM /pricing → Sayt qiymətləri-ndə planı bağla";

/** Qiyməti store admin-də yazılmır — CRM-ə aid hər paket (CRM qiyməti gəlib-gəlməməsindən asılı olmayaraq). */
export function isAdminPriceLocked(type: string, metadata: unknown): boolean {
  return isCrmPriceablePackage(type, metadata);
}

export function waitsCrmPrice(metadata: unknown): boolean {
  return metaObject(metadata)?.[CRM_ACTIVATE_ON_PRICE_KEY] === true;
}

/**
 * Admin yazma yolunda kilidli paketin qiyməti və aktivliyi: qiymət həmişə mövcud olandır (yeni paket — 0);
 * qiyməti olmayan paket aktiv ola bilməz — admin aktiv istəyibsə `waitForCrm` (CRM qiyməti gələndə aktivləşir).
 */
export function lockedAdminPrice(
  existing: { priceAznCents: number } | null | undefined,
  wantActive: boolean,
): { priceAznCents: number; isActive: boolean; waitForCrm: boolean } {
  const cents = existing && existing.priceAznCents > 0 ? existing.priceAznCents : 0;
  if (cents > 0) return { priceAznCents: cents, isActive: wantActive, waitForCrm: false };
  return { priceAznCents: 0, isActive: false, waitForCrm: wantActive };
}

/** `crmActivateOnPrice` bayrağını qoyur / silir (metadata-nın surəti). */
export function withCrmActivation<T extends Record<string, unknown>>(metadata: T, waitForCrm: boolean): T {
  const next: Record<string, unknown> = { ...metadata };
  if (waitForCrm) next[CRM_ACTIVATE_ON_PRICE_KEY] = true;
  else delete next[CRM_ACTIVATE_ON_PRICE_KEY];
  return next as T;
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
