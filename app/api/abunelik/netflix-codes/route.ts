import { NextResponse } from "next/server";
import { isAbunelikEnabled, resolveVerifiedPhone } from "@/lib/abunelik/session";
import { CrmRenewalError, fetchCrmNetflixCodes } from "@/lib/crmRenewals";
import { consumeRateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/abunelik/netflix-codes — daxil olmuş istifadəçinin SÜBUT olunmuş nömrəsinin (`User.verifiedPhone`) aktiv
 * Netflix otaqlarına son 15 dəqiqədə gələn kodlar (CRM). Kartdakı "Netflix kodu" bloku açıq olanda ~5 san.-dən bir
 * sorğulanır (3 dəq.). Link heç vaxt gəlmir — yalnız kod.
 */
export async function GET() {
  if (!isAbunelikEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const phone = await resolveVerifiedPhone();
  if (!phone) {
    return NextResponse.json({ error: "Nömrənizi WhatsApp kodu ilə təsdiqləyin.", code: "PHONE_UNVERIFIED" }, { status: 401 });
  }
  const rl = await consumeRateLimit({
    key: `abunelik-netflix-codes:${phone.e164}`,
    scope: "abunelik-netflix-codes",
    windowSeconds: 10 * 60,
    max: 150,
  });
  if (!rl.ok) return NextResponse.json({ error: "Çox tez-tez yoxlanılır. Bir az gözləyin." }, { status: 429 });

  try {
    const data = await fetchCrmNetflixCodes(phone.e164);
    return NextResponse.json({ codes: data.codes }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[abunelik:netflix-codes]", e instanceof CrmRenewalError ? `${e.status} ${e.message}` : e);
    return NextResponse.json({ error: "Kodlar yüklənmədi. Bir az sonra yenidən cəhd et." }, { status: 503 });
  }
}
