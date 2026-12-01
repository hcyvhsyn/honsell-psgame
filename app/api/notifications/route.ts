import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { consumeRateLimit } from "@/lib/rateLimit";
import { loadNotifications } from "@/lib/notifications/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/notifications — header 🔔: Netflix kodları, abunəlik bitir/bitdi, şifrə dəyişdi, yeniləmə nəticəsi
 * (lib/notifications). Client görünən tabda sorğulayır (Netflix otağı olana 15 san., panel açıqkən 5 san.).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.disabled) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = await consumeRateLimit({ key: `notifications:${user.id}`, scope: "notifications", windowSeconds: 10 * 60, max: 300 });
  if (!rl.ok) return NextResponse.json({ error: "Çox tez-tez." }, { status: 429 });

  try {
    const data = await loadNotifications(user);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[notifications]", e);
    return NextResponse.json({ error: "Bildirişlər yüklənmədi." }, { status: 503 });
  }
}
