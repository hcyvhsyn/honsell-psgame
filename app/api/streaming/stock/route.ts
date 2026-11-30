import { NextResponse } from "next/server";
import { loadStreamingAvailability } from "@/lib/crmStreamingStock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/streaming/stock — vitrin üçün streaming stoku: `{ availability: { [planKey]: yer } }`.
 * Cavabda olmayan plan limitsizdir (Netflix, music, CRM-də bağlanmamış). Alış səhifələri ISR ilə keşlənir —
 * stok ona görə client-də buradan oxunur (lib/crmStreamingStock.ts, 60 san. proses keşi). Checkout təzə yoxlayır.
 */
export async function GET() {
  const { availability } = await loadStreamingAvailability();
  return NextResponse.json(
    { availability },
    { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" } },
  );
}
