import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isAbunelikEnabled, resolveVerifiedPhone } from "@/lib/abunelik/session";
import { CrmRenewalError, setCrmRenewalIntent, type RenewalPlanAnswer } from "@/lib/crmRenewals";
import { consumeRateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ANSWERS: readonly RenewalPlanAnswer[] = ["continue", "remind", "stop"];

/**
 * POST /api/abunelik/renewal-intent  { ref, answer }
 * Profil → Abunəliklərim → kartda "Bitişdə nə edək?" (Netflix kabineti / Spotify-YouTube Family): davam edəcəm /
 * xəbərdarlıq istəyirəm / davam etməyəcəm. CRM-in WhatsApp sualı ilə eyni nəticə — CRM Kanban niyyətinə yazır,
 * "davam edəcəm" deyib ödəməyənə bitmə günü bir ödəniş xatırlatması gedir. Yalnız sübut olunmuş nömrə ilə.
 */
export async function POST(req: Request) {
  if (!isAbunelikEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const phone = await resolveVerifiedPhone();
  if (!phone) {
    return NextResponse.json({ error: "Nömrənizi WhatsApp kodu ilə təsdiqləyin.", code: "PHONE_UNVERIFIED" }, { status: 401 });
  }
  const user = await getCurrentUser();
  if (!user || user.id !== phone.uid) {
    return NextResponse.json({ error: "Hesabınıza yenidən daxil olun.", code: "PHONE_UNVERIFIED" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { ref?: string; answer?: string } | null;
  const ref = String(body?.ref ?? "").trim();
  const answer = String(body?.answer ?? "") as RenewalPlanAnswer;
  if (!/^(slot|fam):[\w-]+$/.test(ref) || !ANSWERS.includes(answer)) {
    return NextResponse.json({ error: "Seçim düzgün deyil." }, { status: 400 });
  }

  const rl = await consumeRateLimit({ key: `abunelik-plan:${user.id}`, scope: "abunelik-plan", windowSeconds: 10 * 60, max: 30 });
  if (!rl.ok) return NextResponse.json({ error: "Çox tez-tez dəyişirsən. Bir az gözlə." }, { status: 429 });

  try {
    await setCrmRenewalIntent({ phone: phone.e164, ref, answer });
    return NextResponse.json({ ok: true, answer });
  } catch (e) {
    if (e instanceof CrmRenewalError && (e.status === 404 || e.status === 409)) {
      return NextResponse.json({ error: "Bu abunəlik üçün seçim artıq bağlıdır. Səhifəni yenilə.", code: e.code }, { status: 409 });
    }
    console.error("[abunelik:renewal-intent]", e);
    return NextResponse.json({ error: "Abunəlik sistemi cavab vermir. Bir az sonra yenidən cəhd et." }, { status: 503 });
  }
}
