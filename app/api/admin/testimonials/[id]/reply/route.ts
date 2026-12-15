import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REPLY_MAX = 1000;

/**
 * POST /api/admin/testimonials/[id]/reply — müştəri rəyinə (Testimonial) "Honsell cavabı" yazır / yeniləyir / silir.
 * Body: { reply: string, imageUrl: string | null }. Boş mətn + şəkilsiz → cavab silinir.
 * Cavab ana səhifədəki rəy kartında və /reyler-də rəyin altında görünür (yalnız aktiv rəylərdə).
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));

  const reply = typeof body.reply === "string" ? body.reply.trim() : "";
  const imageUrl = typeof body.imageUrl === "string" && body.imageUrl.trim() ? body.imageUrl.trim() : null;

  if (reply.length > REPLY_MAX) {
    return NextResponse.json({ error: `Cavab çox uzundur (max ${REPLY_MAX} simvol).` }, { status: 400 });
  }

  const existing = await prisma.testimonial.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!existing) {
    return NextResponse.json({ error: "Rəy tapılmadı." }, { status: 404 });
  }

  const hasContent = reply.length > 0 || imageUrl != null;
  const updated = await prisma.testimonial.update({
    where: { id: params.id },
    data: {
      adminReply: reply.length > 0 ? reply : null,
      adminReplyImageUrl: imageUrl,
      adminReplyAt: hasContent ? new Date() : null,
    },
    select: { adminReply: true, adminReplyImageUrl: true, adminReplyAt: true },
  });

  // Ana səhifənin rəy bölməsi "home" keşindədir; /reyler dinamikdir
  revalidateTag("home");

  return NextResponse.json({
    ok: true,
    adminReply: updated.adminReply,
    adminReplyImageUrl: updated.adminReplyImageUrl,
    adminReplyAt: updated.adminReplyAt?.toISOString() ?? null,
  });
}
