import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isAbunelikEnabled, isPhoneVerificationFresh } from "@/lib/abunelik/session";
import { formatAzPhone, normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import AbunelikClient from "@/components/abunelik/AbunelikClient";
import { PastSubscriptions, SiteActiveSubscriptions, loadSiteSubscriptions, siteCardSlots } from "./SiteSubscriptions";
import { ServiceCatalog } from "./ServiceCatalog";
import ProfilePageHeader from "@/components/profile/ProfilePageHeader";
import { SubscriptionSummary } from "@/components/profile/subscriptionUi";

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
  const site = await loadSiteSubscriptions(user);
  const slots = siteCardSlots(site);
  // Sıra (2026-11 redizayn): xülasə → bütün abunəliklər bir siyahıda (sayt + WhatsApp, ən tez bitən yuxarıda)
  // → bitmişlər → bütün xidmətlər (yeni abunəlik).
  return (
    <div className="space-y-5">
      <ProfilePageHeader title="Abunəliklərim" />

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
  );
}
