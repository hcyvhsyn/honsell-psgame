import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { revalidateServices } from "@/lib/revalidate";
import { LANDING_SERVICE_TYPES, LANDING_SERVICE_ORDER } from "@/lib/landingServices";

export const runtime = "nodejs";

// Abunəlik paketlərinin siyahısı və silinməsi. Ana səhifə bütün aktiv paketləri göstərir —
// paketi oradan çıxarmaq üçün öz bölməsində satışdan çıxarmaq lazımdır.

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const products = await prisma.serviceProduct.findMany({
    where: { type: { in: [...LANDING_SERVICE_TYPES] } },
    select: {
      id: true,
      type: true,
      title: true,
      imageUrl: true,
      priceAznCents: true,
      isActive: true,
      sortOrder: true,
      metadata: true,
    },
  });

  const sorted = products.slice().sort((a, b) => {
    const orderA = LANDING_SERVICE_ORDER.get(a.type) ?? 999;
    const orderB = LANDING_SERVICE_ORDER.get(b.type) ?? 999;
    return orderA - orderB || a.sortOrder - b.sortOrder || a.priceAznCents - b.priceAznCents;
  });

  return NextResponse.json(sorted);
}

export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const { action, id } = body;

  if (!id || typeof id !== "string") {
    return NextResponse.json({ error: "id tələb olunur" }, { status: 400 });
  }

  try {
    if (action === "DELETE_PRODUCT") {
      try {
        await prisma.serviceProduct.delete({ where: { id } });
      } catch {
        // FK: məhsul sifariş/abunəlik/kodlarla bağlıdırsa silinə bilmir.
        return NextResponse.json(
          {
            error:
              "Bu məhsul sifariş və ya abunəliklərlə bağlı olduğu üçün silinə bilmir. Əvəzinə onu öz bölməsində satışdan çıxar (deaktiv et).",
          },
          { status: 409 },
        );
      }
      revalidateServices();
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Bilinməyən action" }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Xəta baş verdi";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
