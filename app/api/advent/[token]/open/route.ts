import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { consumeRateLimit } from "@/lib/rateLimit";
import { openAdventBox } from "@/lib/advent";
import { adventErrorResponse, parsePosition } from "@/lib/adventHttp";

export const runtime = "nodejs";

/**
 * POST /api/advent/<token>/open  { position, psnAccountId?, details? }
 * Növbəti qutunu açır (sırayla). Çatdırılma üçün nə isə çatmırsa qutu yenə AÇILIR, amma
 * `content.pendingAction` = PSN_ACCOUNT | DETAILS | PRICE_CHANGED olur → /resolve ilə tamamlanır.
 * `details` (Netflix/Spotify) verilib səhvdirsə 400 DETAILS_INVALID və qutu açılmır.
 */
export async function POST(req: Request, { params }: { params: { token: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Qutunu açmaq üçün daxil ol.", code: "UNAUTHORIZED" }, { status: 401 });
  if (user.disabled) return NextResponse.json({ error: "Bu hesab bloklanıb." }, { status: 403 });

  const rl = await consumeRateLimit({ key: `advent-open:${user.id}`, scope: "advent-open", windowSeconds: 60, max: 20 });
  if (!rl.ok) return NextResponse.json({ error: "Bir az yavaş — bir dəqiqə sonra yenidən yoxla." }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const position = parsePosition(body.position);
  if (!position) return NextResponse.json({ error: "Qutu seçilməyib.", code: "POSITION" }, { status: 400 });
  try {
    const view = await openAdventBox({
      token: params.token,
      user: { id: user.id },
      position,
      psnAccountId: typeof body.psnAccountId === "string" && body.psnAccountId ? body.psnAccountId : null,
      details: body.details ?? null,
    });
    return NextResponse.json({ ok: true, position, ...view });
  } catch (e) {
    return adventErrorResponse(e, "open");
  }
}
