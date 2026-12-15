import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { revalidateHelpArticles } from "@/lib/help/server";
import { DEFAULT_HELP_ARTICLES } from "@/lib/help/defaults";
import {
  isDirectVideo,
  isHelpAction,
  isHelpCategory,
  isHelpDevice,
  isHelpKind,
  isHelpService,
  slugifyHelp,
  youTubeId,
} from "@/lib/help/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin → Problem həlli (videolar). GET — bütün məqalələr + statistika (baxış, həll oldu / olmadı).
 * POST `action`: UPSERT | TOGGLE_ACTIVE | DELETE | SEED_DEFAULTS (hazır qaralamalar, PASSİV, mövcud slug-a toxunmur).
 */
export async function GET() {
  const admin = await requireAdmin().catch(() => null);
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [items, stats] = await Promise.all([
    prisma.helpArticle.findMany({ orderBy: [{ service: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.helpArticleFeedback.groupBy({ by: ["articleId", "solved"], _count: { _all: true } }),
  ]);
  const solved = new Map<string, number>();
  const unsolved = new Map<string, number>();
  for (const s of stats) (s.solved ? solved : unsolved).set(s.articleId, s._count._all);
  return NextResponse.json({
    items: items.map((a) => ({ ...a, solvedCount: solved.get(a.id) ?? 0, unsolvedCount: unsolved.get(a.id) ?? 0 })),
  });
}

function cleanUrl(v: unknown): string | null | "INVALID" {
  if (typeof v !== "string" || !v.trim()) return null;
  const s = v.trim();
  return /^https?:\/\//i.test(s) || s.startsWith("/cdn/") ? s : "INVALID";
}

function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function POST(req: Request) {
  const admin = await requireAdmin().catch(() => null);
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const action = body.action;

  try {
    if (action === "UPSERT") {
      const id = typeof body.id === "string" && body.id ? body.id : null;
      const title = cleanText(body.title, 160);
      if (!title) return NextResponse.json({ error: "Problemin adı tələb olunur" }, { status: 400 });
      if (!isHelpService(body.service)) return NextResponse.json({ error: "Xidmət seç" }, { status: 400 });
      const steps = Array.isArray(body.steps)
        ? body.steps.map((s: unknown) => cleanText(s, 500)).filter(Boolean).slice(0, 12)
        : [];
      if (steps.length === 0) return NextResponse.json({ error: "Ən azı bir addım yaz" }, { status: 400 });

      const videoUrl = cleanUrl(body.videoUrl);
      const screenshotUrl = cleanUrl(body.screenshotUrl);
      const videoPosterUrl = cleanUrl(body.videoPosterUrl);
      if (videoUrl === "INVALID" || screenshotUrl === "INVALID" || videoPosterUrl === "INVALID") {
        return NextResponse.json({ error: "Link http(s):// ilə başlamalıdır" }, { status: 400 });
      }
      if (videoUrl && !youTubeId(videoUrl) && !isDirectVideo(videoUrl)) {
        return NextResponse.json({ error: "Video YouTube linki və ya yüklənmiş fayl olmalıdır" }, { status: 400 });
      }

      let slug = slugifyHelp(cleanText(body.slug, 80) || title) || `problem-${Date.now().toString(36)}`;
      const clash = await prisma.helpArticle.findUnique({ where: { slug }, select: { id: true } });
      if (clash && clash.id !== id) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;

      const data = {
        slug,
        service: body.service,
        devices: Array.isArray(body.devices) ? [...new Set(body.devices.filter(isHelpDevice))] as string[] : [],
        kinds: Array.isArray(body.kinds) ? [...new Set(body.kinds.filter(isHelpKind))] as string[] : [],
        category: isHelpCategory(body.category) ? body.category : "OTHER",
        title,
        screenText: cleanText(body.screenText, 400) || null,
        screenshotUrl,
        videoUrl,
        videoPosterUrl: videoUrl ? videoPosterUrl : null,
        steps,
        // Sorğunun `action`-ı əməliyyatdır — məqalənin qısayolu `shortcut` adı ilə gəlir.
        action: isHelpAction(body.shortcut) ? body.shortcut : null,
        needsSupport: Boolean(body.needsSupport),
        isActive: body.isActive !== false,
        sortOrder: Number.isFinite(Number(body.sortOrder)) ? Math.round(Number(body.sortOrder)) : 0,
      };
      const item = id
        ? await prisma.helpArticle.update({ where: { id }, data })
        : await prisma.helpArticle.create({ data });
      revalidateHelpArticles();
      return NextResponse.json(item);
    }

    if (action === "TOGGLE_ACTIVE") {
      if (typeof body.id !== "string") return NextResponse.json({ error: "id tələb olunur" }, { status: 400 });
      const item = await prisma.helpArticle.update({ where: { id: body.id }, data: { isActive: Boolean(body.isActive) } });
      revalidateHelpArticles();
      return NextResponse.json(item);
    }

    if (action === "DELETE") {
      if (typeof body.id !== "string") return NextResponse.json({ error: "id tələb olunur" }, { status: 400 });
      await prisma.helpArticle.delete({ where: { id: body.id } });
      revalidateHelpArticles();
      return NextResponse.json({ ok: true });
    }

    if (action === "SEED_DEFAULTS") {
      const existing = new Set(
        (await prisma.helpArticle.findMany({ select: { slug: true } })).map((r) => r.slug),
      );
      const missing = DEFAULT_HELP_ARTICLES.filter((a) => !existing.has(a.slug));
      if (missing.length > 0) {
        await prisma.helpArticle.createMany({
          data: missing.map((a, i) => ({ ...a, isActive: false, sortOrder: (i + 1) * 10 })),
          skipDuplicates: true,
        });
        revalidateHelpArticles();
      }
      return NextResponse.json({ ok: true, created: missing.length });
    }

    return NextResponse.json({ error: "Bilinməyən action" }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Xəta baş verdi";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
