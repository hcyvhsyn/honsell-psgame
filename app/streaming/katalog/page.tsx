import type { Metadata } from "next";
import { Clapperboard } from "lucide-react";
import SiteHeaderServer from "@/components/SiteHeaderServer";
import ScrapedCatalogClient from "../(scraped)/ScrapedCatalogClient";
import { getStreamingCatalogPage } from "@/lib/streamingCatalog";
import { parseCatalogParams } from "@/lib/streamingCatalogShared";

// Filtrlər URL-dədir (paylaşılan link eyni nəticəni açır) → hər sorğu render olunur. Ucuzdur:
// data proses yaddaşındakı indeksdən gəlir (lib/streamingCatalogCache.ts), DB-yə getmir.
// Build vaxtı da DB-yə toxunmur.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Film və Seriallar — Netflix, Prime Video, HBO Max kataloqu",
  description:
    "Azərbaycanda Netflix, Prime Video və HBO Max-da yayımlanan filmlər və seriallar bir səhifədə. Növ, platforma və dil üzrə filtrlə.",
  alternates: { canonical: "/streaming/katalog" },
  openGraph: {
    title: "Film və Seriallar — Honsell",
    description: "Azərbaycanda mövcud streaming film və serialları bir yerdə.",
    url: "/streaming/katalog",
  },
};

type SearchParams = Record<string, string | string[] | undefined>;

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const params = parseCatalogParams((key) => {
    const v = sp[key];
    return Array.isArray(v) ? v[0] : v;
  });
  // Yalnız ilk 60 kart + çip sayları; qalanını client `GET /api/streaming/catalog`-dan alır.
  const initialPage = await getStreamingCatalogPage(params, 0);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <SiteHeaderServer />

      <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-300/60 bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700 dark:border-violet-400/30 dark:bg-violet-500/10 dark:text-violet-200">
            <Clapperboard className="h-3.5 w-3.5" /> Film və Seriallar
          </div>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-zinc-950 dark:text-white sm:text-4xl">
            Film və Seriallar
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
            Azərbaycanda izləyə biləcəyin film və seriallar. Adı istənilən dildə axtar, dublaj və
            altyazı dilinə görə seç.
          </p>
        </header>

        <ScrapedCatalogClient initialParams={params} initialPage={initialPage} />
      </section>
    </main>
  );
}
