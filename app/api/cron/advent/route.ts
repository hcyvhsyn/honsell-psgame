import { NextResponse } from "next/server";
import { runAdventMaintenance } from "@/lib/advent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * SAATLIQ cron — advent təqvimləri (lib/advent.ts → runAdventMaintenance):
 *  1. qoruması bitmək üzrə olan endirimli qutuların sifarişini yaradır (alan PSN hesabını bağlayıbsa),
 *  2. müddəti bitmiş təqvimlərin bağlı qutularını balansa keçirir,
 *  3. 24 saatdan köhnə ödənilməmiş kart sifarişlərini ləğv edir.
 * ⚠️ Saatlıq olmalıdır: qoruma pəncərəsi ADVENT_SECURE_LEAD_HOURS (6 saat) — günlük cron onu buraxar.
 * Auth: Authorization: Bearer <CRON_SECRET> (digər cron-lar kimi; serverin crontab-ı çağırır).
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const expected = process.env.CRON_SECRET;
  if (expected && auth !== `Bearer ${expected}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const now = new Date();
  try {
    const stats = await runAdventMaintenance(now);
    return NextResponse.json({ ok: true, runAt: now.toISOString(), stats });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "advent cron failed" }, { status: 500 });
  }
}
