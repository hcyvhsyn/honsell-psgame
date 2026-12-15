import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import type { Platform } from "@/lib/scrapers/config";
import { runStreamingScrape } from "@/lib/scrapers/orchestrator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Bundan təzə RUNNING run varsa yenisi başlamır. Çökmüş run sətri əbədi RUNNING
 *  qalır — ona görə pəncərə məhduddur (tam rejim ~10 dəqiqə çəkir). */
const RUNNING_WINDOW_MS = 30 * 60 * 1000;

/** JustWatch-dan çəkilən platformalar. HBO Max burada YOXDUR — AZ üçün JustWatch-da yoxdur,
 *  Mac kollektoru ilə gəlir (CLAUDE.md → "HBO Max kollektoru"). */
const PLATFORMS: Platform[] = ["PRIME", "NETFLIX"];

/**
 * GÜNDƏLİK cron — Prime Video + Netflix AZ kataloqu (JustWatch → TMDB → ContentAvailability).
 *
 *   GET /api/cron/streaming          gündəlik: yalnız yeni başlıqlar TMDB-yə gedir (~75 s)
 *   GET /api/cron/streaming?full=1   həftəlik: bütün TMDB reytinq/populyarlıq təzələnir (~10 dəq)
 *
 * Netflix-in İLK run-u (~8k yeni başlıq TMDB-yə) gündəlik rejimdə də ~6–7 dəqiqə çəkir.
 *
 * ⚠️ İş FONDA gedir, cavab dərhal 202 qayıdır: nginx/Cloudflare uzun sorğunu
 * (60–100 s) kəsir, cron isə nəticəni gözləməli deyil. Nəticə `ScrapeRun`-a yazılır —
 * admin → Streaming → Scrape səhifəsi son run-u göstərir.
 *
 * Auth: Authorization: Bearer <CRON_SECRET> (serverin crontab-ı çağırır).
 * Gizli açar təyin olunmayıbsa route BAĞLIDIR (ağır iş — açıq qala bilməz).
 */
export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!expected || auth !== `Bearer ${expected}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const running = await prisma.scrapeRun.findFirst({
    where: {
      kind: "STREAMING",
      status: "RUNNING",
      startedAt: { gte: new Date(Date.now() - RUNNING_WINDOW_MS) },
    },
    select: { id: true, startedAt: true },
  });
  if (running) {
    return NextResponse.json(
      { ok: false, skipped: "already-running", scrapeRunId: running.id, startedAt: running.startedAt },
      { status: 409 }
    );
  }

  const full = new URL(req.url).searchParams.get("full") === "1";
  const startedAt = Date.now();

  // Kataloq indeksini orchestrator özü sıfırlayır (`invalidateStreamingCatalog`).
  void runStreamingScrape({ platforms: PLATFORMS, tmdbRefresh: full ? "all" : "missing" })
    .then((result) => {
      const perPlatform = PLATFORMS.map((p) => {
        const s = result.perPlatform[p];
        if (!s) return `${p}: —`;
        return (
          `${p} ${s.status} +${s.added} ~${s.updated} -${s.removed}` +
          (s.tmdb ? ` tmdb ${s.tmdb.queried}/${s.tmdb.reused}` : "") +
          (s.warnings.length ? ` ${s.warnings.length} xəbərdarlıq` : "")
        );
      });
      console.log(
        `[cron/streaming] ${result.status} ${((Date.now() - startedAt) / 1000).toFixed(0)}s — ${perPlatform.join(" | ")}`
      );
      try {
        revalidatePath("/streaming", "layout");
        revalidateTag("streaming-catalog"); // ana səhifə karuseli
      } catch (err) {
        // Detal səhifələri ISR ilə (`revalidate = 600`), karusel 30 dəqiqəyə özü yenilənir.
        console.warn("[cron/streaming] revalidate alınmadı:", err);
      }
    })
    .catch((err) => console.error("[cron/streaming] uğursuz:", err));

  return NextResponse.json({ ok: true, started: true, mode: full ? "full" : "daily" }, { status: 202 });
}
