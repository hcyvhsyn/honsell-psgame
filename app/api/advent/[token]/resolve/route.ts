import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { consumeRateLimit } from "@/lib/rateLimit";
import { resolveAdventBox } from "@/lib/advent";
import { adventErrorResponse, parsePosition } from "@/lib/adventHttp";

export const runtime = "nodejs";

/**
 * POST /api/advent/<token>/resolve  { position, psnAccountId?, details?, choice? }
 * Açılmış, amma gözləyən qutunu tamamlayır:
 *   PSN_ACCOUNT   → psnAccountId (və ya profilə hesab əlavə edib boş göndər — default götürülür)
 *   DETAILS       → details (Netflix: { gmail, password, hasAccount }, Spotify: { accounts[], hasAccount })
 *   PRICE_CHANGED → choice: "BALANCE" (ödənilən dəyər balansa) | "PAY_DIFFERENCE" (fərq + 3% balansdan)
 */
export async function POST(req: Request, { params }: { params: { token: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Davam etmək üçün daxil ol.", code: "UNAUTHORIZED" }, { status: 401 });
  if (user.disabled) return NextResponse.json({ error: "Bu hesab bloklanıb." }, { status: 403 });

  const rl = await consumeRateLimit({ key: `advent-resolve:${user.id}`, scope: "advent-resolve", windowSeconds: 60, max: 20 });
  if (!rl.ok) return NextResponse.json({ error: "Bir az yavaş — bir dəqiqə sonra yenidən yoxla." }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const position = parsePosition(body.position);
  if (!position) return NextResponse.json({ error: "Qutu seçilməyib.", code: "POSITION" }, { status: 400 });
  const choice = body.choice === "BALANCE" || body.choice === "PAY_DIFFERENCE" ? body.choice : null;
  try {
    const view = await resolveAdventBox({
      token: params.token,
      user: { id: user.id },
      position,
      psnAccountId: typeof body.psnAccountId === "string" && body.psnAccountId ? body.psnAccountId : null,
      details: body.details ?? null,
      choice,
    });
    return NextResponse.json({ ok: true, position, ...view });
  } catch (e) {
    return adventErrorResponse(e, "resolve");
  }
}
