import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/notifications/read — panel açılanda: indiyə qədərki bildirişlər oxunmuş sayılır. */
export async function POST() {
  const user = await getCurrentUser();
  if (!user || user.disabled) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const readAt = new Date();
  await prisma.user.update({ where: { id: user.id }, data: { notificationsReadAt: readAt } });
  return NextResponse.json({ ok: true, readAt: readAt.toISOString() });
}
