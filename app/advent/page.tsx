import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeaderServer";
import SiteFooter from "@/components/SiteFooter";
import { listAdventServiceOptions } from "@/lib/advent";
import AdventDesign from "./AdventDesign";

export const metadata: Metadata = {
  title: "Advent təqvimi — dizayn önbaxışı",
  description: "Sevdiyin insan üçün oyun, abunəlik və kiçik mesajlarla dolu bir hədiyyə evi.",
  robots: { index: false, follow: false },
};

// Paket siyahısı DB-dən gəlir; build-də DB sorğusu olmasın deyə hər sorğuda render olunur.
export const dynamic = "force-dynamic";

export default async function AdventPage() {
  const services = await listAdventServiceOptions().catch((e) => {
    console.error("[advent] paket siyahısı", e);
    return [];
  });
  return (
    <>
      <SiteHeader />
      <AdventDesign services={services} />
      <SiteFooter />
    </>
  );
}
