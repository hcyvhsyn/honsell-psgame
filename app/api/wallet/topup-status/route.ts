import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { loadTopUpStatus } from "@/lib/splitTopUp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/wallet/topup-status?id=<deposit>  — balans + kart ödənişinin vəziyyəti (yalnız öz deposit-i):
 * deposit status (PENDING / SUCCESS / FAILED) + məqsəd (abunəlik uzatması: RUNNING / DONE / FAILED, sifariş).
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id")?.trim() ?? "";
  if (!id || id.length > 64) return NextResponse.json({ error: "id lazımdır" }, { status: 400 });
  const status = await loadTopUpStatus(id, user.id);
  if (!status) return NextResponse.json({ error: "Tapılmadı" }, { status: 404 });
  return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
}
