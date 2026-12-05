import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { claimAdvent, getAdventView } from "@/lib/advent";
import { adventErrorResponse } from "@/lib/adventHttp";

export const runtime = "nodejs";

/**
 * POST /api/advent/<token>/claim  { psnAccountId? }
 * Təqvimi giriş edən istifadəçiyə bağlayır (və ya çatdırılma PSN hesabını dəyişir). Alıcı bağlaya bilməz.
 * PSN hesabı bağlanandan sonra cron endirimli qutuların sifarişini son tarixdən əvvəl özü yarada bilir.
 */
export async function POST(req: Request, { params }: { params: { token: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Davam etmək üçün daxil ol.", code: "UNAUTHORIZED" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { psnAccountId?: unknown };
  const psnAccountId = typeof body.psnAccountId === "string" && body.psnAccountId ? body.psnAccountId : null;
  try {
    await claimAdvent(params.token, { id: user.id }, psnAccountId);
    return NextResponse.json({ ok: true, ...(await getAdventView(params.token, { id: user.id })) });
  } catch (e) {
    return adventErrorResponse(e, "claim");
  }
}
