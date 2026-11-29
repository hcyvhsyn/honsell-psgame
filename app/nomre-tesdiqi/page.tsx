import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import SiteHeader from "@/components/SiteHeaderServer";
import { formatAzPhone, normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import { safeNextPath } from "@/lib/phoneAuthShared";
import PhoneVerifyClient from "./PhoneVerifyClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "WhatsApp nömrəni təsdiqlə",
  robots: { index: false, follow: false },
};

/**
 * Məcburi WhatsApp nömrəsi təsdiqi (2026-11). Buraya gətirilir: nömrəsi sübut olunmamış hesab girişdən sonra
 * (LoginForm), profilə (app/profile/layout.tsx) və ödənişə (`PHONE_UNVERIFIED`) girəndə. `?deyis=1` — profil
 * ayarlarından nömrəni dəyişmək (artıq təsdiqlənmiş istifadəçi üçün).
 */
export default async function PhoneVerifyPage({
  searchParams,
}: {
  searchParams: { next?: string; deyis?: string };
}) {
  const next = safeNextPath(searchParams.next, "/profile");
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/nomre-tesdiqi?next=${next}`)}`);
  const changing = searchParams.deyis === "1";
  if (user.verifiedPhone && !changing) redirect(next);

  const current = user.verifiedPhone ?? normalizeAzPhone(user.phone)?.e164 ?? null;
  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-[#07080f] dark:text-zinc-100">
      <SiteHeader />
      <main className="site-container py-10 sm:py-16">
        <PhoneVerifyClient
          next={next}
          changing={changing}
          defaultPhone={changing ? "" : current ? formatAzPhone(current) : ""}
          verifiedPhone={user.verifiedPhone ? formatAzPhone(user.verifiedPhone) : null}
        />
      </main>
    </div>
  );
}
