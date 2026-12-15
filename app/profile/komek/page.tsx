import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isAbunelikEnabled } from "@/lib/abunelik/session";
import ProfilePageHeader from "@/components/profile/ProfilePageHeader";
import HelpCenterClient, { type HelpSub } from "@/components/help/HelpCenterClient";
import { fmtBakuDate } from "@/components/profile/subscriptionUi";
import { listHelpArticles } from "@/lib/help/server";
import { helpServiceOfBrand } from "@/lib/help/shared";
import { loadSiteSubscriptions } from "../abunelikler/SiteSubscriptions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kömək — problem həlli",
  robots: { index: false, follow: false },
};

/**
 * Profil → Kömək (2026-12): problemi bizə yazmadan saytda həll et — abunəlik → cihaz → "ekranda nə görürsən?" →
 * video + addımlar. Məqalələr admin-dəndir (/admin/help-articles, `HelpArticle`), sayt abunəlikləri burada,
 * CRM abunəlikləri və müraciətlər client-də (`/api/abunelik/subscriptions`) yüklənir. Axın: HelpCenterClient.
 */
export default async function ProfileHelpPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/profile/komek");

  const [articles, site] = await Promise.all([listHelpArticles(), loadSiteSubscriptions(user)]);
  const siteSubs: HelpSub[] = site.active.map((c) => ({
    ref: `site:${c.id}`,
    title: c.title,
    subtitle: c.detail,
    kind: null,
    brand: c.brand,
    service: helpServiceOfBrand(c.brand),
    account: c.kind === "renewable" && c.psnEmail ? `PSN ${c.psnEmail}` : null,
    endDate: fmtBakuDate(c.expiresAt),
    expired: c.expiresAt.getTime() < Date.now(),
    hideWhenCrm: c.kind === "streaming" && c.crmSynced,
  }));

  return (
    <div className="space-y-5">
      <ProfilePageHeader
        title="Kömək"
        description="Problemi telefonda və ya TV-də görürsən? Ekrandakını seç — video və addımlarla 1–2 dəqiqəyə özün həll et."
      />
      <Suspense fallback={<div className="honsell-glow-card h-40 rounded-3xl" />}>
        <HelpCenterClient articles={articles} siteSubs={siteSubs} crmEnabled={isAbunelikEnabled()} />
      </Suspense>
    </div>
  );
}
