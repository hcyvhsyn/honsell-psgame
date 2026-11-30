/**
 * Streaming stoku (2026-11-30) — SAF, client-safe (test: `npm run test:streamingstock`).
 *
 * Stok CRM-dəki boş slotlardır (`GET {CRM}/api/partner/streaming-stock`, lib/crmStreamingStock.ts): plan →
 * provayder qrupu (HBO Max, Prime Video…) + qrupun boş slotları. Bir qrupun slotlarını onun BÜTÜN planları
 * bölüşür, ona görə saytda ödənilib hələ təsdiqlənməmiş (CRM-də slot təyin olunmamış) sifarişlər qrup üzrə
 * çıxılır. **CRM cavabında olmayan plan limitsizdir** — Netflix (stoksuz satılır), music, bağlanmamış planlar.
 */

export type CrmStreamingStock = Record<string, { group: string; free: number }>;

/** planKey → satıla bilən yer sayı (boş slot − gözləyən sifarişlər); planı olmayan = limitsiz */
export type StreamingAvailability = Record<string, number>;

/**
 * @param crm      CRM cavabı (plan → qrup + boş slot); null = CRM əlçatmaz → hər şey limitsiz
 * @param reserved planKey → saytda gözləyən sifarişlərin yer (nəfər) cəmi
 */
export function computeStreamingAvailability(
  crm: CrmStreamingStock | null,
  reserved: Record<string, number>,
): StreamingAvailability {
  if (!crm) return {};
  const reservedByGroup = new Map<string, number>();
  for (const [planKey, seats] of Object.entries(reserved)) {
    const group = crm[planKey]?.group;
    if (!group) continue;
    reservedByGroup.set(group, (reservedByGroup.get(group) ?? 0) + Math.max(0, seats));
  }
  const out: StreamingAvailability = {};
  for (const [planKey, { group, free }] of Object.entries(crm)) {
    out[planKey] = Math.max(0, Math.floor(free) - (reservedByGroup.get(group) ?? 0));
  }
  return out;
}

/** Plan üçün yer sayı; null = limitsiz. */
export function availableFor(availability: StreamingAvailability | null | undefined, planKey: string): number | null {
  if (!availability || !planKey) return null;
  const v = availability[planKey];
  return typeof v === "number" ? v : null;
}

/** Bu qədər nəfərlik paket satıla bilərmi (null stok = limitsiz). */
export function canSellSeats(available: number | null | undefined, seats: number): boolean {
  return available == null || available >= Math.max(1, Math.floor(seats || 1));
}

/**
 * Səbət ehtiyacı (planKey → lazım olan yer) qrup üzrə yoxlanılır — iki plan eyni qrupdadırsa ikisi birlikdə
 * qrupun yerinə sığmalıdır. Çatışmayan planları qaytarır.
 */
export function stockShortages(
  crm: CrmStreamingStock | null,
  availability: StreamingAvailability,
  needs: Record<string, number>,
): Array<{ planKey: string; need: number; available: number }> {
  if (!crm) return [];
  const needByGroup = new Map<string, number>();
  for (const [planKey, need] of Object.entries(needs)) {
    const group = crm[planKey]?.group;
    if (group) needByGroup.set(group, (needByGroup.get(group) ?? 0) + need);
  }
  const out: Array<{ planKey: string; need: number; available: number }> = [];
  for (const [planKey, need] of Object.entries(needs)) {
    const info = crm[planKey];
    if (!info) continue;
    const available = availability[planKey] ?? 0;
    if ((needByGroup.get(info.group) ?? need) > available) out.push({ planKey, need, available });
  }
  return out;
}
