import { NextResponse } from "next/server";
import { getClientIp } from "@/lib/clientInfo";
import { parseAdventDraft } from "@/lib/adventShared";
import { quoteAdvent, serializeQuote } from "@/lib/advent";
import { adventErrorResponse } from "@/lib/adventHttp";
import { consumeRateLimit } from "@/lib/rateLimit";
import { meetsMinOrder, minOrderMessage } from "@/lib/cartLimits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/advent/quote — konstruktorun canlı qiyməti (giriş tələb olunmur, DB-yə yazmır).
 * Body = checkout ilə eyni təqvim forması. Cavab: hər qutunun qiyməti + qoruma izahı, cəmlər (3% haqq daxil),
 * `lockWarnings` və "endirimliləri önə çək" üçün `suggestedOrder`.
 */
export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = await consumeRateLimit({ key: `advent-quote:${ip}`, scope: "advent-quote", windowSeconds: 60, max: 40 });
  if (!rl.ok) return NextResponse.json({ error: "Çox sayda sorğu. Bir az gözlə." }, { status: 429 });

  const body = await req.json().catch(() => null);
  const parsed = parseAdventDraft(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error, code: parsed.code }, { status: 400 });

  try {
    const quote = await quoteAdvent(parsed.value);
    const minOrderOk = meetsMinOrder(quote.totals.minOrderBaseCents);
    return NextResponse.json({
      ok: true,
      quote: serializeQuote(quote, parsed.value.startsAt),
      minOrder: minOrderOk ? null : { code: "MIN_ORDER", error: minOrderMessage(quote.totals.minOrderBaseCents) },
    });
  } catch (e) {
    return adventErrorResponse(e, "quote");
  }
}
