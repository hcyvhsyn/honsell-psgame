import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import SiteHeaderServer from "@/components/SiteHeaderServer";
import PackagePicker from "@/components/PackagePicker";
import { PS_PLUS_SKIN, PS_PLUS_TIERS, PS_PLUS_TIER_LABEL, type PsPlusTier } from "@/lib/homeGiftCards";
import { toPickerPackages } from "@/lib/pickerPackages";

export const revalidate = 1800;

export const metadata: Metadata = {
  title: "PS Plus Üzvlüyü — Essential, Extra, Deluxe (Türkiyə Bölgəsi)",
  description:
    "Azərbaycanda PS Plus Essential, Extra və Deluxe üzvlüklərini ən sərfəli qiymətə əldə edin. 1, 3 və 12 aylıq abunəliklər, anında aktivləşmə.",
  alternates: { canonical: "/ps-plus" },
  openGraph: {
    title: "PS Plus Üzvlüyü Azərbaycan — Essential / Extra / Deluxe | Honsell Store",
    description:
      "PS Plus üzvlüyünü ən ucuz qiymətə al. Essential, Extra və Deluxe — bütün tier-lər mövcuddur.",
    url: "/ps-plus",
  },
};

/** Hər paket əvvəlkinin hamısını daxil edir — yalnız ƏLAVƏ olunan göstərilir. */
const TIER_POINTS: Record<PsPlusTier, string[]> = {
  ESSENTIAL: ["Onlayn multiplayer", "Hər ay pulsuz oyunlar", "Bulud yaddaşı"],
  EXTRA: ["Essential-in hamısı", "400+ PS4/PS5 oyun kataloqu", "Ubisoft+ Classics"],
  DELUXE: ["Extra-nın hamısı", "PS1, PS2, PSP klassikləri", "Oyun sınaqları (Game Trials)"],
};

export default async function PsPlusPage() {
  const products = await prisma.serviceProduct.findMany({
    where: { isActive: true, type: "PS_PLUS" },
    orderBy: [{ sortOrder: "asc" }, { priceAznCents: "asc" }],
    select: { id: true, type: true, title: true, imageUrl: true, priceAznCents: true, metadata: true },
  });

  return (
    <main className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <SiteHeaderServer />
      <section className="site-container pb-14 pt-8 sm:pt-10">
        <PackagePicker
          brand="PS Plus"
          defaultPlanKey="EXTRA"
          installment
          plans={PS_PLUS_TIERS.map((tier) => ({
            key: tier,
            name: PS_PLUS_TIER_LABEL[tier],
            skin: PS_PLUS_SKIN[tier],
            points: TIER_POINTS[tier].map((text) => ({ text, tone: "good" as const })),
          }))}
          packages={toPickerPackages(products, (m) => String(m.tier ?? "").toUpperCase())}
          note={
            <>
              Türkiyə (TR) PSN hesabına aktivləşir.{" "}
              <Link href="/hesab-acma" className="font-semibold text-violet-700 underline-offset-2 hover:underline dark:text-violet-300">
                TR hesabın yoxdur? Açaq
              </Link>
            </>
          }
        />
      </section>
    </main>
  );
}
