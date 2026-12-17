import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { resolveVerifiedPhone } from "@/lib/abunelik/session";
import { consumeRateLimit } from "@/lib/rateLimit";
import { listSubscriptionReviews, submitSubscriptionReview } from "@/lib/subscriptionReview";
import {
  REVIEW_INPUT_ERROR_TEXT,
  SUBSCRIPTION_REVIEW_MAX_PENDING,
  parseReviewRef,
  validateReviewInput,
} from "@/lib/subscriptionReviewShared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/abunelik/reviews — daxil olmuş istifadəçinin abunəlik rəyləri, ref üzrə (kartda vəziyyət). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const reviews = await listSubscriptionReviews(user.id);
  return NextResponse.json({ reviews }, { headers: { "Cache-Control": "no-store" } });
}

const ERROR_RESPONSE: Record<string, { status: number; error: string; code?: string }> = {
  NOT_FOUND: { status: 404, error: "Bu abunəlik sənin hesabında tapılmadı. Səhifəni yenilə." },
  NOT_REVIEWABLE: { status: 409, error: "Abunəlik hələ hazırlanır — aktiv olandan sonra rəy yaza bilərsən." },
  PHONE_UNVERIFIED: { status: 401, error: "Nömrəni WhatsApp kodu ilə təsdiqlə.", code: "PHONE_UNVERIFIED" },
  CRM_UNAVAILABLE: { status: 503, error: "Abunəliyini yoxlaya bilmədik. Bir az sonra yenidən cəhd et." },
  PUBLISHED: { status: 409, error: "Rəyin artıq dərc olunub — dəyişmək üçün bizə yaz." },
  TOO_MANY_PENDING: {
    status: 429,
    error: `${SUBSCRIPTION_REVIEW_MAX_PENDING} rəyin təsdiq gözləyir. Onlar yoxlanandan sonra yenisini yaza bilərsən.`,
  },
  UNSAFE: { status: 400, error: "Rəydə reklam, link və ya yolverilməz söz var. Düzəldib yenidən göndər." },
};

/**
 * POST /api/abunelik/reviews  { ref, rating, text }
 * Profil → Abunəliklərim → kartda "Rəy yaz": aldığı xidmətə rəy (yeni və ya təsdiq gözləyənin redaktəsi).
 * Admin təsdiqindən sonra ana səhifədə / /reyler-də görünür. Qaydalar: lib/subscriptionReview.ts.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Hesabına daxil ol." }, { status: 401 });
  if (user.disabled) return NextResponse.json({ error: "Hesab bloklanıb." }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { ref?: unknown; rating?: unknown; text?: unknown } | null;
  const ref = parseReviewRef(body?.ref);
  if (!ref) return NextResponse.json({ error: "Abunəlik seçilməyib." }, { status: 400 });
  const input = validateReviewInput({ rating: body?.rating, text: body?.text });
  if (!input.ok) return NextResponse.json({ error: REVIEW_INPUT_ERROR_TEXT[input.error] }, { status: 400 });

  const rl = await consumeRateLimit({
    key: `abunelik-review:${user.id}`,
    scope: "abunelik-review",
    windowSeconds: 60 * 60,
    max: 15,
  });
  if (!rl.ok) return NextResponse.json({ error: "Çox tez-tez göndərirsən. Bir az gözlə." }, { status: 429 });

  // CRM ref-i yalnız sübut olunmuş (təzə) nömrə ilə — Abunəliklərim siyahısı ilə eyni qayda. Başqa hesabın
  // sessiyası ilə gəlirsə (paylaşılan cihaz) nömrə sayılmır.
  const phone = await resolveVerifiedPhone();
  const verifiedPhone = phone && phone.uid === user.id ? phone.e164 : null;

  try {
    const result = await submitSubscriptionReview({
      user: { id: user.id, name: user.name },
      ref,
      rating: input.rating,
      text: input.text,
      verifiedPhone,
    });
    if (!result.ok) {
      const r = ERROR_RESPONSE[result.error] ?? { status: 400, error: "Rəy göndərmək alınmadı." };
      return NextResponse.json({ error: r.error, code: r.code ?? result.error }, { status: r.status });
    }
    return NextResponse.json({ ok: true, review: result.review });
  } catch (e) {
    console.error("[abunelik:review]", { userId: user.id, ref, message: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "Rəy göndərmək alınmadı. Bir az sonra yenidən cəhd et." }, { status: 500 });
  }
}
