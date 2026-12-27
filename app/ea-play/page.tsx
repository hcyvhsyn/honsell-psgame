import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import SiteHeaderServer from "@/components/SiteHeaderServer";
import PackagePicker from "@/components/PackagePicker";
import { toPickerPackages } from "@/lib/pickerPackages";

export const revalidate = 1800;

export const metadata: Metadata = {
  title: "EA Play Üzvlüyü — 1 və 12 aylıq (Türkiyə Bölgəsi)",
  description:
    "Azərbaycanda EA Play üzvlüyünü ən sərfəli qiymətə əldə edin. EA-nın oyun kolleksiyası, üzv mükafatları, 10% endirim — 1 və 12 aylıq paketlər mövcuddur.",
  alternates: { canonical: "/ea-play" },
  openGraph: {
    title: "EA Play Üzvlüyü Azərbaycan — 1 / 12 ay | Honsell Store",
    description:
      "EA Play üzvlüyünü ən ucuz qiymətə al. EA SPORTS FC, F1, The Sims, STAR WARS və 100+ digər oyun.",
    url: "/ea-play",
  },
};

export default async function EaPlayPage() {
  const products = await prisma.serviceProduct.findMany({
    where: { isActive: true, type: "EA_PLAY" },
    orderBy: [{ sortOrder: "asc" }, { priceAznCents: "asc" }],
    select: { id: true, type: true, title: true, imageUrl: true, priceAznCents: true, metadata: true },
  });

  return (
    <main className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <SiteHeaderServer />
      <section className="site-container pb-14 pt-8 sm:pt-10">
        <PackagePicker
          brand="EA Play"
          installment
          plans={[
            {
              key: "EA_PLAY",
              name: "EA Play",
              skin: "ea",
              points: [
                { text: "EA oyun kolleksiyası — FC, F1, Battlefield, STAR WARS və başqaları", tone: "good" },
                { text: "Yeni EA oyunlarında 10 saata qədər sınaq", tone: "good" },
                { text: "EA oyunlarında və əlavələrdə 10% endirim", tone: "good" },
              ],
            },
          ]}
          packages={toPickerPackages(products, () => "EA_PLAY")}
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
