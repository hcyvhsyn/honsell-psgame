import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { SITE_URL } from "@/lib/site";
import { consumeRateLimit } from "@/lib/rateLimit";
import { meetsMinOrder, minOrderMessage } from "@/lib/cartLimits";
import { createEpointCheckout, getEpointConfig } from "@/lib/epoint";
import { ADVENT_BUYER_PATH, parseAdventDraft } from "@/lib/adventShared";
import { adventShareUrl, purchaseAdventWithWallet, quoteAdvent, serializeQuote } from "@/lib/advent";
import { notifyAdminAdventPurchase, startAdventCardPayment } from "@/lib/adventCheckout";
import { adventErrorResponse } from "@/lib/adventHttp";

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

/** Lokal test: Epoint-ə getmədən (callback `scripts/epointSimulateResult.ts` ilə). */
function epointMock(): boolean {
  return process.env.EPOINT_MOCK === "1" && process.env.NODE_ENV !== "production";
}

/**
 * POST /api/advent/checkout
 * Body: təqvim (bax `parseAdventDraft`) + `paymentMethod: "wallet" | "epoint"` + `expectedTotalCents`
 * (konstruktorun gördüyü yekun; fərqlidirsa 409 PRICE_CHANGED + yeni quote).
 *
 * Qiymət serverdə yenidən hesablanır (`quoteAdvent`). 20 ₼ minimum YALNIZ PlayStation hissəsinə
 * (lib/cartLimits.ts), 3% xidmət haqqı hər ödənişdə. Kupon / cashback / referal komissiyası YOXDUR (v1).
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Davam etmək üçün daxil ol.", code: "UNAUTHORIZED" }, { status: 401 });
  if (user.disabled) return NextResponse.json({ error: "Bu hesab bloklanıb. Dəstək ilə əlaqə saxla." }, { status: 403 });

  const rl = await consumeRateLimit({ key: `advent-checkout:${user.id}`, scope: "advent-checkout", windowSeconds: 60 * 60, max: 15 });
  if (!rl.ok) return NextResponse.json({ error: "Çox sayda cəhd. Bir az sonra yenidən yoxla." }, { status: 429 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = parseAdventDraft(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error, code: parsed.code }, { status: 400 });
  const draft = parsed.value;
  const method = body?.paymentMethod === "epoint" ? "epoint" : body?.paymentMethod === "wallet" ? "wallet" : null;
  if (!method) return NextResponse.json({ error: "Ödəniş üsulunu seç.", code: "PAYMENT_METHOD" }, { status: 400 });

  try {
    const quote = await quoteAdvent(draft);
    const { totalCents, minOrderBaseCents } = quote.totals;

    const expected = Number(body?.expectedTotalCents);
    if (Number.isFinite(expected) && expected !== totalCents) {
      return NextResponse.json(
        {
          error: "Qiymətlər yeniləndi — yeni yekunu yoxla və təsdiqlə.",
          code: "PRICE_CHANGED",
          quote: serializeQuote(quote, draft.startsAt),
        },
        { status: 409 },
      );
    }
    if (!meetsMinOrder(minOrderBaseCents)) {
      return NextResponse.json({ error: minOrderMessage(minOrderBaseCents), code: "MIN_ORDER" }, { status: 400 });
    }

    const buyer = { id: user.id, name: user.name ?? null };

    if (method === "wallet") {
      const r = await purchaseAdventWithWallet(buyer, draft, quote);
      void notifyAdminAdventPurchase(user.id, r.orderCode, r.calendarId, "wallet");
      return NextResponse.json({ ok: true, orderCode: r.orderCode, token: r.token, shareUrl: adventShareUrl(r.token) });
    }

    // ─── Kart (Epoint) ───────────────────────────────────────────────────
    const config = getEpointConfig();
    if (!config && !epointMock()) {
      return NextResponse.json({ error: "Kartla ödəniş müvəqqəti əlçatmazdır." }, { status: 503 });
    }

    const started = await startAdventCardPayment(buyer, draft, quote);
    const origin = requestOrigin(req);
    const successUrl = `${origin}${ADVENT_BUYER_PATH}?odenis=ugurlu&t=${encodeURIComponent(started.token)}`;
    const errorUrl = `${origin}${ADVENT_BUYER_PATH}?odenis=xeta&t=${encodeURIComponent(started.token)}`;

    if (epointMock()) {
      await prisma.transaction.update({
        where: { id: started.paymentId },
        data: { metadata: JSON.stringify({ ...started.metadata, epoint: { transaction: `mock-${started.paymentId}`, status: "success", mock: true } }) },
      });
      return NextResponse.json({ ok: true, orderId: started.paymentId, orderCode: started.orderCode, redirectUrl: successUrl });
    }

    const fail = async (patch: Record<string, unknown>) => {
      await prisma.$transaction([
        prisma.transaction.update({
          where: { id: started.paymentId },
          data: { status: "FAILED", metadata: JSON.stringify({ ...started.metadata, ...patch }) },
        }),
        prisma.adventCalendar.update({ where: { id: started.calendarId }, data: { status: "CANCELLED" } }),
      ]);
    };

    let checkout;
    try {
      checkout = await createEpointCheckout(
        {
          public_key: config!.publicKey,
          amount: Number((started.chargeCents / 100).toFixed(2)),
          currency: "AZN",
          language: "az",
          order_id: started.paymentId,
          description: `Honsell advent təqvimi ${started.orderCode}: ${quote.lines.length} qutu`,
          success_redirect_url: successUrl,
          error_redirect_url: errorUrl,
          result_url: `${origin}/result`,
        },
        config!.privateKey,
      );
    } catch (err) {
      await fail({ error: err instanceof Error ? err.message : "Epoint sorğusu alınmadı." });
      return NextResponse.json({ error: "Ödəniş səhifəsi açılmadı. Yenidən cəhd et." }, { status: 502 });
    }

    const ok =
      String(checkout.status ?? "").toLowerCase() === "success" &&
      typeof checkout.redirect_url === "string" &&
      checkout.redirect_url.length > 0;
    if (!ok) {
      await fail({ epoint: checkout });
      return NextResponse.json({ error: checkout.message ?? "Ödəniş səhifəsi açılmadı." }, { status: 502 });
    }

    await prisma.transaction.update({
      where: { id: started.paymentId },
      data: {
        metadata: JSON.stringify({
          ...started.metadata,
          epoint: { transaction: checkout.transaction ?? null, status: checkout.status ?? null },
        }),
      },
    });
    return NextResponse.json({ ok: true, orderId: started.paymentId, orderCode: started.orderCode, redirectUrl: checkout.redirect_url });
  } catch (e) {
    return adventErrorResponse(e, "checkout");
  }
}
