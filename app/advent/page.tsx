import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeaderServer";
import SiteFooter from "@/components/SiteFooter";
import AdventDesign from "./AdventDesign";

export const metadata: Metadata = {
  title: "Advent təqvimi — dizayn önbaxışı",
  description: "Sevdiyin insan üçün oyun, abunəlik və kiçik mesajlarla dolu bir hədiyyə evi.",
  robots: { index: false, follow: false },
};

export default function AdventPage() {
  return (
    <>
      <SiteHeader />
      <AdventDesign />
      <SiteFooter />
    </>
  );
}
