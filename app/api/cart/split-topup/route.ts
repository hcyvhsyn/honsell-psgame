import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/site";
import { EPOINT_MIN_CHARGE_AZN_CENTS } from "@/lib/cartLimits";
import { splitTopUp } from "@/lib/splitPayment";
import { createSplitTopUp } from "@/lib/splitTopUp";
import { consumeRateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function requestOrigin(req: Request) {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const proto = req.headers.get("x-forwarded-proto");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (host) return `${proto ?? "https"}://${host}`.replace(/\/$/, "");
  return SITE_URL;
}

/**
 * POST /api/cart/split-topup { payableCents } — səbət: balansda pul var, amma çatmır → kartla YALNIZ çatmayan hissə
 * balansa yüklənir (lib/splitPayment.ts), brauzer `/cart?balans=<id>`-ə qayıdır və ödəməni balansdan tamamlayır.
 * `payableCents` brauzerin səbət cəmidir (qiymət + 3%) — yalnız yüklənəcək məbləği hesablamaq üçün; pul müştərinin öz
 * balansına gedir, səbətin özü balans ödənişində serverdə yenidən hesablanır (çatmasa pul balansda qalır).
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Hesabına daxil ol." }, { status: 401 });
  if (user.disabled) return NextResponse.json({ error: "Bu hesab bloklanıb. Dəstək ilə əlaqə saxlayın." }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { payableCents?: number } | null;
  const payable = Math.round(Number(body?.payableCents));
  if (!Number.isFinite(payable) || payable < 1 || payable > 1_000_000) {
    return NextResponse.json({ error: "Məbləğ düzgün deyil." }, { status: 400 });
  }
  const rl = await consumeRateLimit({ key: `cart-split:${user.id}`, scope: "cart-split", windowSeconds: 60 * 60, max: 15 });
  if (!rl.ok) return NextResponse.json({ error: "Çox sayda cəhd. Bir az sonra yenidən yoxlayın." }, { status: 429 });

  const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { walletBalance: true } });
  const split = splitTopUp(payable, fresh?.walletBalance ?? 0);
  if (!split || split.topUpCents < EPOINT_MIN_CHARGE_AZN_CENTS) {
    return NextResponse.json({ error: "Balansın dəyişib — səhifəni yenilə.", code: "SPLIT_NOT_NEEDED" }, { status: 409 });
  }
  const r = await createSplitTopUp({
    userId: user.id,
    topUpCents: split.topUpCents,
    payableCents: payable,
    fromBalanceCents: split.fromBalanceCents,
    purpose: { kind: "cart" },
    origin: requestOrigin(req),
    successPath: "/cart?balans={id}",
    errorPath: "/cart?balans_xeta={id}",
    description: "Honsell balans: səbət ödənişinin çatmayan hissəsi",
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, depositId: r.depositId, redirectUrl: r.redirectUrl, split });
}
