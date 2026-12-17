import assert from "node:assert/strict";
import {
  SUBSCRIPTION_REVIEW_MAX,
  SUBSCRIPTION_REVIEW_MIN,
  canEditReview,
  canReviewSubscription,
  isSiteReviewRef,
  parseReviewRef,
  reviewPlatformOf,
  reviewerDisplayName,
  validateReviewInput,
} from "../lib/subscriptionReviewShared";

// ref — CRM ref-ləri + sayt kartı; qalan hər şey rədd
for (const ok of ["slot:abc123", "fam:x_y-1", "si:1", "ni:2", "ps:3", "ss:4", "li:5", "site:cmabc"]) {
  assert.equal(parseReviewRef(ok), ok, ok);
}
assert.equal(parseReviewRef("  slot:abc  "), "slot:abc");
for (const bad of ["", "slot:", "foo:abc", "slot:a b", "slot:a/b", "slot:" + "a".repeat(65), 42, null, undefined]) {
  assert.equal(parseReviewRef(bad), null, String(bad));
}
assert.equal(isSiteReviewRef("site:abc"), true);
assert.equal(isSiteReviewRef("slot:abc"), false);

// kateqoriya
assert.equal(reviewPlatformOf("streaming", "SLOT"), "STREAMING");
assert.equal(reviewPlatformOf("music", "FAMILY"), "MUSIC");
assert.equal(reviewPlatformOf("ps", "PS"), "PS_PLUS");
assert.equal(reviewPlatformOf(null, "PS"), "PS_PLUS");
assert.equal(reviewPlatformOf("linkedin", "LINKEDIN"), "GENERAL");
assert.equal(reviewPlatformOf(undefined), "GENERAL");

// hazırlanan abunəliyə rəy yoxdur, bitmişə var
assert.equal(canReviewSubscription("PENDING"), false);
for (const s of ["ACTIVE", "EXPIRING", "EXPIRED"]) assert.equal(canReviewSubscription(s), true, s);

// redaktə yalnız təsdiq gözləyəndə
assert.equal(canEditReview("PENDING"), true);
assert.equal(canEditReview("PUBLISHED"), false);

// giriş yoxlaması
const longEnough = "Netflix otağı çox rahat işləyir, təşəkkürlər!";
assert.deepEqual(validateReviewInput({ rating: 5, text: longEnough }), { ok: true, rating: 5, text: longEnough });
assert.deepEqual(validateReviewInput({ rating: "4", text: `  ${longEnough}  ` }), { ok: true, rating: 4, text: longEnough });
assert.deepEqual(validateReviewInput({ rating: 0, text: longEnough }), { ok: false, error: "RATING" });
assert.deepEqual(validateReviewInput({ rating: 6, text: longEnough }), { ok: false, error: "RATING" });
assert.deepEqual(validateReviewInput({ rating: 4.5, text: longEnough }), { ok: false, error: "RATING" });
assert.deepEqual(validateReviewInput({ rating: 5, text: "əla" }), { ok: false, error: "TOO_SHORT" });
assert.deepEqual(validateReviewInput({ rating: 5, text: " ".repeat(30) }), { ok: false, error: "TOO_SHORT" });
assert.deepEqual(validateReviewInput({ rating: 5, text: null }), { ok: false, error: "TOO_SHORT" });
assert.deepEqual(validateReviewInput({ rating: 5, text: "a".repeat(SUBSCRIPTION_REVIEW_MAX + 1) }), { ok: false, error: "TOO_LONG" });
assert.equal(validateReviewInput({ rating: 5, text: "a".repeat(SUBSCRIPTION_REVIEW_MIN) }).ok, true);
// 3+ boş sətir ikiyə sıxılır
const multi = validateReviewInput({ rating: 3, text: "Birinci sətir burada\n\n\n\n\nikinci sətir" });
assert.ok(multi.ok && multi.text === "Birinci sətir burada\n\nikinci sətir");

// ad — telefon rəqəmləri (placeholder e-poçt / nömrə kimi ad) heç vaxt ana səhifəyə düşmür
assert.equal(reviewerDisplayName("Aysel Məmmədova"), "Aysel Məmmədova");
assert.equal(reviewerDisplayName("  Aysel   M. "), "Aysel M.");
assert.equal(reviewerDisplayName(null, "Rəşad Əliyev"), "Rəşad Əliyev");
assert.equal(reviewerDisplayName("994501234567", "Rəşad"), "Rəşad");
assert.equal(reviewerDisplayName("+994 50 123 45 67", null), "Honsell müştərisi");
assert.equal(reviewerDisplayName("", ""), "Honsell müştərisi");
assert.equal(reviewerDisplayName(null, null), "Honsell müştərisi");
assert.equal(reviewerDisplayName("x".repeat(80)).length, 60);

console.log("subscriptionReview: OK");
