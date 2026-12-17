import { prisma } from "@/lib/prisma";
import { fetchCrmSubscriptions } from "@/lib/crmRenewals";
import { serviceProductTitle } from "@/lib/serviceProductTitle";
import { cleanupCommunityText } from "@/lib/communityModeration";
import {
  SUBSCRIPTION_REVIEW_MAX,
  SUBSCRIPTION_REVIEW_MAX_PENDING,
  SUBSCRIPTION_REVIEW_MIN,
  canReviewSubscription,
  isSiteReviewRef,
  reviewPlatformOf,
  reviewerDisplayName,
  type SubscriptionReviewView,
} from "@/lib/subscriptionReviewShared";

/**
 * Profil → Abunəliklərim → "Rəy yaz" (2026-12, server). Saf qaydalar: lib/subscriptionReviewShared.ts.
 *
 * - Rəy `Testimonial`-dır (`userId` + `subscriptionRef` unikal — bir abunəliyə bir rəy), `isActive: false` ilə
 *   yaranır → /admin/testimonials-da təsdiq + "Honsell cavabı" (mövcud axın, admin menyusunda gözləyən sayı).
 * - Sahiblik serverdə yoxlanır: CRM ref-i YALNIZ sübut olunmuş nömrənin (`verifiedPhone`) CRM siyahısında
 *   olmalıdır (Abunəliklərim ilə eyni mənbə), sayt kartı (`site:<id>`) — istifadəçinin öz Subscription /
 *   uğurlu streaming / platforma alışı. Başlıq və kateqoriya client-dən yox, oradan götürülür.
 * - Cashback YOXDUR (CRM abunəliyinin saytda alışı yoxdur; sayt alışının cashback-li rəyi Sifarişlər-dədir).
 */

type Target = { title: string; platform: string; crmName: string | null };
export type ReviewTargetError = "NOT_FOUND" | "NOT_REVIEWABLE" | "PHONE_UNVERIFIED" | "CRM_UNAVAILABLE";

export async function listSubscriptionReviews(userId: string): Promise<Record<string, SubscriptionReviewView>> {
  const rows = await prisma.testimonial.findMany({
    where: { userId, subscriptionRef: { not: null } },
    select: { subscriptionRef: true, rating: true, text: true, isActive: true, adminReply: true },
  });
  const out: Record<string, SubscriptionReviewView> = {};
  for (const r of rows) {
    if (!r.subscriptionRef) continue;
    out[r.subscriptionRef] = {
      ref: r.subscriptionRef,
      rating: r.rating,
      text: r.text,
      status: r.isActive ? "PUBLISHED" : "PENDING",
      reply: r.adminReply?.trim() || null,
    };
  }
  return out;
}

async function resolveSiteTarget(userId: string, id: string): Promise<Target | null> {
  const sub = await prisma.subscription.findFirst({
    where: { id, userId },
    select: { serviceProduct: { select: { title: true, type: true, metadata: true } } },
  });
  if (sub) {
    const t = sub.serviceProduct.type;
    return {
      title: serviceProductTitle(sub.serviceProduct) || sub.serviceProduct.title,
      platform: t === "PS_PLUS" ? "PS_PLUS" : t === "EA_PLAY" ? "EA_PLAY" : "GENERAL",
      crmName: null,
    };
  }
  const tx = await prisma.transaction.findFirst({
    where: {
      id,
      userId,
      type: "SERVICE_PURCHASE",
      status: "SUCCESS",
      serviceProduct: { type: { in: ["STREAMING", "PLATFORM"] } },
    },
    select: { serviceProduct: { select: { title: true, type: true, metadata: true } } },
  });
  if (!tx?.serviceProduct) return null;
  const meta = (tx.serviceProduct.metadata as Record<string, unknown> | null) ?? {};
  const platform =
    tx.serviceProduct.type === "STREAMING" ? "STREAMING" : String(meta.category ?? "") === "MUSIC" ? "MUSIC" : "GENERAL";
  return { title: serviceProductTitle(tx.serviceProduct) || tx.serviceProduct.title, platform, crmName: null };
}

async function resolveCrmTarget(
  ref: string,
  verifiedPhone: string | null,
): Promise<Target | { error: ReviewTargetError }> {
  if (!verifiedPhone) return { error: "PHONE_UNVERIFIED" };
  let crm: Awaited<ReturnType<typeof fetchCrmSubscriptions>>;
  try {
    crm = await fetchCrmSubscriptions(verifiedPhone);
  } catch (e) {
    console.error("[subscription-review] CRM", e instanceof Error ? e.message : e);
    return { error: "CRM_UNAVAILABLE" };
  }
  const item = crm.items.find((i) => i.ref === ref);
  if (!item) return { error: "NOT_FOUND" };
  if (!canReviewSubscription(item.status)) return { error: "NOT_REVIEWABLE" };
  return {
    title: item.title,
    platform: reviewPlatformOf(item.category, item.kind),
    crmName: crm.customerName ?? crm.firstName ?? null,
  };
}

export type SubmitReviewResult =
  | { ok: true; review: SubscriptionReviewView }
  | {
      ok: false;
      error: ReviewTargetError | "PUBLISHED" | "TOO_MANY_PENDING" | "UNSAFE";
    };

/**
 * Yeni rəy və ya təsdiq gözləyən rəyin redaktəsi. `verifiedPhone` — `resolveVerifiedPhone()` (təzə sübut), CRM
 * ref-i üçün məcburidir. Redaktədə sahiblik yenidən yoxlanmır (rəy yaranan anda sübut olunub, CRM düşsə də işləyir).
 */
export async function submitSubscriptionReview(params: {
  user: { id: string; name: string | null };
  ref: string;
  rating: number;
  text: string;
  verifiedPhone: string | null;
}): Promise<SubmitReviewResult> {
  const { user, ref, rating } = params;
  const existing = await prisma.testimonial.findUnique({
    where: { userId_subscriptionRef: { userId: user.id, subscriptionRef: ref } },
    select: { id: true, isActive: true, adminReply: true },
  });
  if (existing?.isActive) return { ok: false, error: "PUBLISHED" };

  if (!existing) {
    const pending = await prisma.testimonial.count({
      where: { userId: user.id, subscriptionRef: { not: null }, isActive: false },
    });
    if (pending >= SUBSCRIPTION_REVIEW_MAX_PENDING) return { ok: false, error: "TOO_MANY_PENDING" };
  }

  let target: Target | null = null;
  if (!existing) {
    if (isSiteReviewRef(ref)) {
      target = await resolveSiteTarget(user.id, ref.slice("site:".length));
      if (!target) return { ok: false, error: "NOT_FOUND" };
    } else {
      const r = await resolveCrmTarget(ref, params.verifiedPhone);
      if ("error" in r) return { ok: false, error: r.error };
      target = r;
    }
  }

  // Orfoqrafiya/durğu düzəlişi + reklam/söyüş yoxlaması — ümumi rəy modalı (/api/reviews) ilə eyni.
  const cleaned = await cleanupCommunityText({ text: params.text, kind: "post", maxLength: SUBSCRIPTION_REVIEW_MAX });
  if (!cleaned.safeToPublish) return { ok: false, error: "UNSAFE" };
  const text = cleaned.text.length >= SUBSCRIPTION_REVIEW_MIN ? cleaned.text : params.text;

  if (existing) {
    // Şərtli yazı: arada admin təsdiqləyibsə dərc olunmuş mətnə toxunma.
    const upd = await prisma.testimonial.updateMany({
      where: { id: existing.id, isActive: false },
      data: { text, rating },
    });
    if (upd.count === 0) return { ok: false, error: "PUBLISHED" };
    return {
      ok: true,
      review: { ref, rating, text, status: "PENDING", reply: existing.adminReply?.trim() || null },
    };
  }

  try {
    await prisma.testimonial.create({
      data: {
        name: reviewerDisplayName(user.name, target!.crmName),
        text,
        rating,
        platform: target!.platform,
        productTitle: target!.title.slice(0, 200),
        isActive: false,
        sortOrder: 0,
        avatarUrl: null,
        userId: user.id,
        subscriptionRef: ref,
      },
    });
  } catch (e) {
    // Paralel iki göndəriş — unikal (userId, subscriptionRef) ikincini saxlamır.
    if ((e as { code?: string })?.code === "P2002") {
      const again = await prisma.testimonial.findUnique({
        where: { userId_subscriptionRef: { userId: user.id, subscriptionRef: ref } },
        select: { isActive: true, adminReply: true, rating: true, text: true },
      });
      if (again) {
        return {
          ok: true,
          review: {
            ref,
            rating: again.rating,
            text: again.text,
            status: again.isActive ? "PUBLISHED" : "PENDING",
            reply: again.adminReply?.trim() || null,
          },
        };
      }
    }
    throw e;
  }
  return { ok: true, review: { ref, rating, text, status: "PENDING", reply: null } };
}

