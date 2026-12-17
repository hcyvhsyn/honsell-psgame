import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LifeBuoy, Plus } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { isAbunelikEnabled, isPhoneVerificationFresh } from "@/lib/abunelik/session";
import { formatAzPhone, normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import AbunelikClient from "@/components/abunelik/AbunelikClient";
import { PastSubscriptions, SiteActiveSubscriptions, loadSiteSubscriptions, siteCardSlots } from "./SiteSubscriptions";
import { ServiceCatalog } from "./ServiceCatalog";
import ProfilePageHeader from "@/components/profile/ProfilePageHeader";
import { SubscriptionSummary } from "@/components/profile/subscriptionUi";
import { SubscriptionReviewsProvider } from "@/components/abunelik/SubscriptionReview";
import { listSubscriptionReviews } from "@/lib/subscriptionReview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Abunəliklərim",
  robots: { index: false, follow: false },
};

/**
 * Profil → Abunəliklərim (2026-11: "Aktiv abunəliklər" ilə birləşdi). BÜTÜN abunəliklər bir siyahıda, ən tez
 * bitən yuxarıda, üstündə xülasə: saytdan alınanlar (`SiteSubscriptions` — PS Plus/EA Play avtomatik yeniləmə ilə)
 * və WhatsApp ilə alınanlar — CRM-dəki bütün abunəliklər (Netflix kabineti, Spotify/YouTube Family, Netflix/Spotify
 * Individual, PS Plus; aktiv + son 45 gün bitmiş), giriş məlumatları + "Necə daxil olum?", CRM qiyməti ilə kartla
 * yeniləmə və balansdan avtomatik uzatma. Hər kartda "Problem var?" — hazır mətnli WhatsApp.
 * Müştəri bunları YALNIZ burada, saytda daxil olanda görür. Data istifadəçinin WhatsApp ilə sübut olunmuş
 * nömrəsi (`User.verifiedPhone`) ilə CRM-dən çəkilir — sübut yoxdursa / köhnədirsə səhifə kodla təsdiq istəyir.
 */
export default async function ProfileAbunelikPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/profile/abunelikler");

  const crmEnabled = isAbunelikEnabled();
  const verified = !!user.verifiedPhone && isPhoneVerificationFresh(user.phoneVerifiedAt);
  const suggested = normalizeAzPhone(user.verifiedPhone ?? user.phone)?.e164;
  const [site, reviews] = await Promise.all([loadSiteSubscriptions(user), listSubscriptionReviews(user.id)]);
  const slots = siteCardSlots(site);
  // Sıra (2026-11 redizayn): xülasə → bütün abunəliklər bir siyahıda (sayt + WhatsApp, ən tez bitən yuxarıda)
  // → bitmişlər → bütün xidmətlər (yeni abunəlik).
  // Kartlarda "Rəy yaz" (2026-12): müştərinin abunəlik rəyləri bir dəfə yüklənir, həm sayt, həm CRM kartları oxuyur.
  return (
    <SubscriptionReviewsProvider initial={reviews}>
      <div className="space-y-5">
        {/* Başlıqda iki qısayol (2026-12): yeni abunəlik siyahının ən aşağısında idi və uzun siyahıda görünmürdü. */}
        <ProfilePageHeader
          title="Abunəliklərim"
          action={
            <div className="flex flex-wrap gap-2">
              <Link
                href="/profile/komek"
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 px-3.5 py-2 text-sm font-bold text-zinc-800 transition hover:border-emerald-500/60 dark:border-white/10 dark:text-zinc-100"
              >
                <LifeBuoy className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
                Kömək
              </Link>
              <a
                href="#yeni-abunelik"
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3.5 py-2 text-sm font-black text-white transition hover:from-violet-500 hover:to-fuchsia-500"
              >
                <Plus className="h-4 w-4" aria-hidden />
                Yeni abunəlik
              </a>
            </div>
          }
        />

        {crmEnabled ? (
          <section id="whatsapp" className="scroll-mt-28">
            <AbunelikClient
              mode="profile"
              initialVerified={verified}
              defaultPhone={suggested ? formatAzPhone(suggested) : ""}
              siteCards={slots}
            />
          </section>
        ) : (
          <>
            <SubscriptionSummary entries={slots.map((s) => s.summary)} />
            <SiteActiveSubscriptions data={site} />
          </>
        )}

        <PastSubscriptions rows={site.past} />
        <ServiceCatalog />
      </div>
    </SubscriptionReviewsProvider>
  );
}
