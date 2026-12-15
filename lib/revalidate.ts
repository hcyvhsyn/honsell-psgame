import { revalidatePath, revalidateTag } from "next/cache";
import { SPOTIFY_STORE_PATH } from "@/lib/storeScope";
import { invalidateStreamingCatalog } from "@/lib/streamingCatalogCache";

/**
 * Ana səhifə body-si (`unstable_cache` "home") və header-in user-ə aid olmayan
 * hissəsi ("site-header") custom key ilə keşlənir — `revalidatePath("/")` bunları
 * etibarlı təmizləmir, yalnız `revalidateTag` təmizləyir. Ona görə homepage/header
 * datasına təsir edən hər admin əməliyyatı bu tag-ları da sıfırlamalıdır.
 */
export function revalidateHome(): void {
  revalidateTag("home");
}

export function revalidateSiteHeader(): void {
  revalidateTag("site-header");
}

/** Bütün public oyun səhifələrinin cache-ini sıfırlayır. */
export function revalidateGames(): void {
  revalidateTag("games");
  revalidateTag("home");
  revalidatePath("/");
  revalidatePath("/oyunlar");
  revalidatePath("/oyunlar/[slug]", "page");
  revalidatePath("/endirimler");
  revalidatePath("/kolleksiya/[slug]", "page");
}

/** Kolleksiya admin əməliyyatları (CRUD, oyun əlavə/sil/sırala). */
export function revalidateCollections(): void {
  revalidateTag("collections");
  revalidateTag("home");
  revalidatePath("/");
  revalidatePath("/kolleksiya/[slug]", "page");
}

/** Xidmət dəstləri (Netflix + HBO Max və s.) admin əməliyyatları. */
export function revalidateServiceBundles(): void {
  revalidateTag("service-bundles");
  revalidateTag("home");
  revalidatePath("/");
}

/** Servis məhsulları (PS Plus, gift cards, hesab açma) dəyişəndə. */
export function revalidateServices(): void {
  revalidateTag("home");
  revalidateTag("site-header");
  // Dəstin üstündən xətlənmiş list qiyməti üzv xidmətin öz qiymətindən gəlir —
  // xidmət qiyməti dəyişəndə dəst kartı da təzələnməlidir.
  revalidateTag("service-bundles");
  revalidatePath("/");
  revalidatePath("/ps-plus");
  revalidatePath("/ea-play");
  revalidatePath("/hediyye-kartlari");
  revalidatePath("/hesab-acma");
  revalidatePath("/streaming");
  // `/playstation` həm PS Plus, həm TRY hədiyyə kartlarını göstərir
  // (app/playstation/page.tsx) — bura əlavə olunmasa qiymət/sıra dəyişikliyi
  // orada ISR müddəti bitənə qədər köhnə qalırdı.
  revalidatePath("/playstation");
}

/** Banner-lər admin paneldən dəyişdirildikdə. */
export function revalidateBanners(): void {
  revalidateTag("home");
  revalidatePath("/");
  revalidatePath("/playstation");
}

/** "Fürsətləri qaçırma" kampaniya kartları admin paneldən dəyişdirildikdə. */
export function revalidateFlashDeals(): void {
  revalidateTag("home");
  revalidatePath("/");
}

/** Qutu açılışı (loot box) — admin CRUD və hovuz yaratma sonrası. */
export function revalidateLootBoxes(): void {
  revalidateTag("loot-boxes");
  revalidateTag("home");
  revalidatePath("/");
  revalidatePath("/qutular");
  revalidatePath("/qutu/[slug]", "page");
}

/** Reels feed (admin video CRUD) dəyişəndə — ilk səhifə RSC keşini sıfırlayır. */
export function revalidateReels(): void {
  revalidateTag("reels");
  revalidatePath("/reels");
}

/** Streaming title və featured banner dəyişiklikləri. */
export function revalidateStreaming(): void {
  // ƏVVƏL: sorğu kontekstindən kənarda (HBO proyeksiyası fonda) `revalidateTag` ata bilər.
  invalidateStreamingCatalog();
  revalidateTag("home");
  // Streaming paketinin qiyməti dəyişəndə onu daşıyan dəstin qənaət rəqəmi də dəyişir.
  revalidateTag("service-bundles");
  revalidatePath("/");
  revalidatePath("/streaming");
  revalidatePath("/streaming/[slug]", "page");
}

/**
 * CRM-dən gələn abunəlik qiymətləri (`POST /api/partner/subscription-prices`, 2026-11). CRM toplu yazır
 * (streaming + music), ona görə qiyməti göstərən HƏR yer təmizlənir: ana səhifə vitrini/matrisi ("home"),
 * dəst kartları ("service-bundles" — list qiyməti üzvün `priceAznCents`-indən), `/streaming` +
 * `/streaming/<xidmət>` (+ variant), `/music` + `/music/<platforma>` (Spotify ISR-dir), `/qazan`.
 * Admin-in lokal `revalidateStreaming` / `revalidateMusic`-i yalnız dəyişən xidmətin yolunu təmizləyir.
 */
export function revalidateSubscriptionPrices(): void {
  revalidateStreaming();
  revalidatePath("/streaming/[slug]/[variant]", "page");
  revalidatePath("/music");
  revalidatePath("/music/[slug]", "page");
  revalidatePath(SPOTIFY_STORE_PATH);
  revalidatePath("/qazan");
}
