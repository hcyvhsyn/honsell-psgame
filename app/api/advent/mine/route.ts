import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { listAdventsForUser } from "@/lib/advent";
import { adventErrorResponse } from "@/lib/adventHttp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/advent/mine — profil: aldığım (`bought`) və mənə gələn (`received`) təqvimlər. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Daxil ol.", code: "UNAUTHORIZED" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await listAdventsForUser(user.id)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return adventErrorResponse(e, "mine");
  }
}
