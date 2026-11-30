import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { SITE_URL } from "@/lib/site";
import { getClientIp } from "@/lib/clientInfo";
import { consumeRateLimit } from "@/lib/rateLimit";
import { isAbunelikEnabled, resolveVerifiedPhone } from "@/lib/abunelik/session";
import { parseRenewRef } from "@/lib/abunelik/renewRef";
import { listUserCards, removeSavedCard, savedCardsEnabled, startCardRegistration } from "@/lib/savedCards/server";
import { SAVED_CARD_CONSENT_VERSION } from "@/lib/savedCards/shared";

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

/** Kartlar yalnız WhatsApp ilə sübut olunmuş nömrəsi olan, daxil olmuş istifadəçiyə (avtomatik uzatma ilə eyni). */
async function requireOwner() {
  if (!isAbunelikEnabled() || !(await savedCardsEnabled())) {
    return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) } as const;
  }
  const phone = await resolveVerifiedPhone();
  const user = await getCurrentUser();
  if (!phone || !user || user.id !== phone.uid) {
    return {
      error: NextResponse.json({ error: "Nömrənizi WhatsApp kodu ilə təsdiqləyin.", code: "PHONE_UNVERIFIED" }, { status: 401 }),
    } as const;
  }
  if (user.disabled) return { error: NextResponse.json({ error: "Bu hesab bloklanıb." }, { status: 403 }) } as const;
  return { user, phone } as const;
}

/** GET /api/abunelik/cards — yadda saxlanmış kartlar (bank səhifəsindən qayıdanda gözləyən kartın statusu yoxlanılır). */
export async function GET() {
  const auth = await requireOwner();
  if ("error" in auth) return auth.error;
  const cards = await listUserCards(auth.user.id);
  return NextResponse.json({ cards }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/abunelik/cards  { consent: true, consentVersion, returnRef? } → { redirectUrl } (Epoint / bank səhifəsi).
 * Razılıq checkbox-u məcburidir və serverdə yoxlanılır; anı, mətn versiyası, IP və brauzer saxlanılır.
 * Burada pul tutulmur — avtomatik tutma hər abunəlik üçün ayrıca razılıqla açılır (/api/abunelik/auto-renew).
 */
export async function POST(req: Request) {
  const auth = await requireOwner();
  if ("error" in auth) return auth.error;
  const body = (await req.json().catch(() => null)) as { consent?: boolean; consentVersion?: string; returnRef?: string } | null;
  if (body?.consent !== true || body.consentVersion !== SAVED_CARD_CONSENT_VERSION) {
    return NextResponse.json({ error: "Kartı yadda saxlamaq üçün razılığı təsdiqlə.", code: "CONSENT_REQUIRED" }, { status: 400 });
  }
  const rl = await consumeRateLimit({ key: `saved-card:${auth.user.id}`, scope: "saved-card", windowSeconds: 60 * 60, max: 6 });
  if (!rl.ok) return NextResponse.json({ error: "Çox sayda cəhd. Bir az sonra yenidən yoxla." }, { status: 429 });

  const ip = getClientIp(req);
  const res = await startCardRegistration({
    userId: auth.user.id,
    origin: requestOrigin(req),
    returnRef: parseRenewRef(body.returnRef ?? null),
    consentIp: ip === "unknown" ? null : ip,
    consentUserAgent: req.headers.get("user-agent"),
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true, redirectUrl: res.redirectUrl, cardId: res.cardId });
}

/** DELETE /api/abunelik/cards?id=  — kartı sil: bir daha işlədilmir, bu kartla açıq avtomatik uzatmalar söndürülür. */
export async function DELETE(req: Request) {
  const auth = await requireOwner();
  if ("error" in auth) return auth.error;
  const id = new URL(req.url).searchParams.get("id")?.trim() ?? "";
  if (!id) return NextResponse.json({ error: "Kart seçilməyib." }, { status: 400 });
  const res = await removeSavedCard(auth.user.id, id);
  if (!res.ok) return NextResponse.json({ error: "Kart tapılmadı." }, { status: 404 });
  return NextResponse.json({ ok: true, disabledAutoRenews: res.disabled });
}
