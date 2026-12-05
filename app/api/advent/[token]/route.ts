import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getAdventView } from "@/lib/advent";
import { adventErrorResponse } from "@/lib/adventHttp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/advent/<token> — təqvimin görünüşü. Rol (BUYER / RECIPIENT / GUEST) giriş edən istifadəçiyə görədir.
 * Bağlı qutunun içi alana və qonağa göndərilmir (lib/advent.ts → getAdventView).
 */
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  try {
    const user = await getCurrentUser();
    const view = await getAdventView(params.token, user ? { id: user.id } : null);
    if (!view) return NextResponse.json({ error: "Təqvim tapılmadı.", code: "NOT_FOUND" }, { status: 404 });
    return NextResponse.json({ ok: true, ...view }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return adventErrorResponse(e, "view");
  }
}
