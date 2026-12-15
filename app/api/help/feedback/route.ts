import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { consumeRateLimit } from "@/lib/rateLimit";
import { isHelpDevice } from "@/lib/help/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/help/feedback — Profil → Kömək: `{ slug, event: "view" | "solved" | "unsolved", device? }`.
 * "view" baxış sayını artırır (client sessiyada bir dəfə göndərir), "solved"/"unsolved" istifadəçi başına bir
 * sətirdir (fikrini dəyişsə yenilənir). Admin həll faizinə baxıb pis videonu dəyişir.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Daxil ol" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const slug = typeof body.slug === "string" ? body.slug.slice(0, 80) : "";
  const event = body.event;
  const device = isHelpDevice(body.device) ? body.device : null;
  if (!slug || !["view", "solved", "unsolved"].includes(event)) {
    return NextResponse.json({ error: "Yanlış sorğu" }, { status: 400 });
  }

  const rl = await consumeRateLimit({ key: `help-feedback:${user.id}`, scope: "help-feedback", windowSeconds: 60 * 60, max: 120 });
  if (!rl.ok) return NextResponse.json({ ok: true, skipped: true });

  const article = await prisma.helpArticle.findFirst({ where: { slug, isActive: true }, select: { id: true } });
  if (!article) return NextResponse.json({ error: "Tapılmadı" }, { status: 404 });

  if (event === "view") {
    await prisma.helpArticle.update({ where: { id: article.id }, data: { views: { increment: 1 } } });
  } else {
    const solved = event === "solved";
    await prisma.helpArticleFeedback.upsert({
      where: { articleId_userId: { articleId: article.id, userId: user.id } },
      create: { articleId: article.id, userId: user.id, solved, device },
      update: { solved, device },
    });
  }
  return NextResponse.json({ ok: true });
}
