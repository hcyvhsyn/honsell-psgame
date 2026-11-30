import "server-only";
import { prisma } from "@/lib/prisma";
import { fetchCrmStreamingStock } from "@/lib/crmRenewals";
import {
  computeStreamingAvailability,
  type CrmStreamingStock,
  type StreamingAvailability,
} from "@/lib/streamingStockShared";

/**
 * Streaming stoku server tərəfi (2026-11-30): CRM boş slotları − saytda gözləyən sifarişlər.
 * Qayda və hesablama: lib/streamingStockShared.ts.
 *
 * - Vitrin (`loadStreamingAvailability()`) CRM cavabını prosesdə 60 san. keşləyir — hər səhifə açılışı CRM-ə getməsin.
 * - Checkout (`{ fresh: true }`) CRM-i təzə oxuyur.
 * - CRM əlçatmazdırsa (timeout / xəta) `crm = null` → hər şey limitsiz: satış dayanmır, HBO/Prime sifarişləri
 *   onsuz da admin təsdiqindən keçir. Xəta 15 san. keşlənir ki, hər sorğu timeout gözləməsin.
 */

const TTL_MS = 60_000;
const ERROR_TTL_MS = 15_000;
const FETCH_TIMEOUT_MS = 3_000;
/** Bu qədər köhnə gözləyən sifariş yer tutmur (unudulmuş / ləğv edilməmiş sətirlər stoku həmişəlik bağlamasın). */
const RESERVE_WINDOW_DAYS = 7;

declare global {
  // eslint-disable-next-line no-var
  var __crmStreamingStock: { at: number; ttl: number; data: CrmStreamingStock | null } | undefined;
}

async function loadCrm(fresh: boolean): Promise<CrmStreamingStock | null> {
  const cached = globalThis.__crmStreamingStock;
  if (!fresh && cached && Date.now() - cached.at < cached.ttl) return cached.data;
  try {
    const res = await Promise.race([
      fetchCrmStreamingStock(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), FETCH_TIMEOUT_MS)),
    ]);
    const data = res.plans ?? {};
    globalThis.__crmStreamingStock = { at: Date.now(), ttl: TTL_MS, data };
    return data;
  } catch (e) {
    console.error("[streaming-stock] CRM oxunmadı — stok limitsiz sayılır:", e instanceof Error ? e.message : e);
    globalThis.__crmStreamingStock = { at: Date.now(), ttl: ERROR_TTL_MS, data: null };
    return null;
  }
}

/** planKey → saytda ödənilib hələ təsdiqlənməmiş streaming sifarişlərinin nəfər cəmi */
async function loadReserved(): Promise<Record<string, number>> {
  const since = new Date(Date.now() - RESERVE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const rows = await prisma.transaction.findMany({
    where: {
      type: "SERVICE_PURCHASE",
      status: "PENDING",
      createdAt: { gte: since },
      serviceProduct: { type: "STREAMING" },
    },
    select: { serviceProduct: { select: { metadata: true } } },
  });
  const out: Record<string, number> = {};
  for (const r of rows) {
    const m = (r.serviceProduct?.metadata ?? {}) as Record<string, unknown>;
    const planKey = String(m.service ?? "").trim().toUpperCase();
    if (!planKey) continue;
    const seats = Math.max(1, Math.floor(Number(m.seats) || 1));
    out[planKey] = (out[planKey] ?? 0) + seats;
  }
  return out;
}

export async function loadStreamingAvailability(opts: { fresh?: boolean } = {}): Promise<{
  crm: CrmStreamingStock | null;
  availability: StreamingAvailability;
}> {
  const crm = await loadCrm(Boolean(opts.fresh));
  if (!crm || Object.keys(crm).length === 0) return { crm, availability: {} };
  const reserved = await loadReserved();
  return { crm, availability: computeStreamingAvailability(crm, reserved) };
}
