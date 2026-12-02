import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SITE_NAME } from "@/lib/site";
import { PLAYSTATION_ONLY } from "@/lib/storeScope";
import { ChevronRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import SiteHeaderServer from "@/components/SiteHeaderServer";
import StreamingServiceDetail from "@/components/StreamingServiceDetail";
import SpotifyPlanPicker from "@/components/SpotifyPlanPicker";
import {
  getStreamingPlatformBySlug,
  getStreamingPlatformsByCategory,
} from "@/lib/streamingPlatforms";
import { isValidSpotifyPlanTier } from "@/lib/platformSubscriptions";
import { crmRenewalHintCents } from "@/lib/crmSubscriptionPrice";
import styles from "@/components/SpotifyPlanPicker.module.css";

export const revalidate = 1800;

type Params = { slug: string };

const SPOTIFY_SLUG = "spotify-premium";
const SPOTIFY_CANONICAL = "https://www.honsell.site/music/spotify-premium";
// Brend sonluğunu layout-un `title.template`-i əlavə edir.
const SPOTIFY_SEO_TITLE = "Spotify Premium — planlar və qiymətlər";
const SPOTIFY_SEO_DESCRIPTION =
  "Spotify Premium planını və müddətini seç. Individual, Duo və Family planları ilə reklamsız musiqi, offline dinləmə və limitsiz keçid. Honsell Store ilə rahat sifariş.";

/** FAQ — həm görünən bölmə, həm də FAQPage JSON-LD üçün tək mənbə. */
const SPOTIFY_FAQ: Array<{ q: string; a: string }> = [
  {
    q: "Sifarişi necə tamamlayım?",
    a: "Planı və müddəti seç, “Davam et” düyməsinə bas və hesab məlumatlarını daxil et. Bundan sonra paketi səbətə əlavə edib ödənişi tamamla. Mövcud hesabın yoxdursa, yeni hesab yaratmaq seçimini istifadə edə bilərsən.",
  },
  {
    q: "Spotify Premium necə qoşulur?",
    a: "Spotify Premium öz hesabına xarici region (Nigeriya/Misir) üzərindən aktivləşdirilir. Hesab məlumatlarını daxil edirsən, ödənişi tamamlayırsan və Premium statusu mövcud hesabına əlavə olunur — yeni hesab açmağa ehtiyac yoxdur.",
  },
  {
    q: "Qoşulma nə qədər vaxt aparır?",
    a: "Ortalama 1 saat. Sifariş sıxlığından asılı olaraq bu müddət bir qədər dəyişə bilər, lakin əksər aktivasiyalar qısa zamanda tamamlanır.",
  },
  {
    q: "Şəxsi hesabıma qoşulur?",
    a: "Bəli. Premium sənin öz Spotify hesabına qoşulur, beləliklə bütün pleylistlərin, izlədiklərin və kitabxanan olduğu kimi qalır.",
  },
  {
    q: "Premium dayansa nə olur?",
    a: "Premium statusu xarici region üzərindən aktiv edildiyi üçün platforma tərəfindən dəyişdirilə və ya dayandırıla bilər. Bu, Honsell Store-un nəzarətində olmayan haldır. Sifarişdən əvvəl seçdiyin paketin istifadə şərtlərini oxu.",
  },
  {
    q: "Hansı müddəti seçə bilərəm?",
    a: "Seçdiyin plan üçün hazırda satışda olan müddətlər “Müddətini seç” bölməsində göstərilir. Qiymət bütün müddət və plandakı hesabların hamısı üçündür; aylıq ekvivalent ayrıca qeyd olunur.",
  },
  {
    q: "Spotify Premium Individual nədir?",
    a: "Spotify Premium Individual bir nəfər üçün nəzərdə tutulmuş fərdi Premium planıdır: reklamsız musiqi, offline dinləmə və mahnılar arasında limitsiz keçid imkanı verir.",
  },
];

export async function generateStaticParams(): Promise<Array<Params>> {
  // Yalnız MUSIC kateqoriyalı xidmətlər (məs. YouTube Premium) bu route altında.
  const platforms = await getStreamingPlatformsByCategory("MUSIC");
  return platforms.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { slug } = await params;
  const svc = await getStreamingPlatformBySlug(slug);
  if (!svc) return { title: "Musiqi xidməti tapılmadı" };

  // Spotify Premium — SEO landing page üçün xüsusi metadata.
  if (slug === SPOTIFY_SLUG) {
    return {
      title: SPOTIFY_SEO_TITLE,
      description: SPOTIFY_SEO_DESCRIPTION,
      alternates: { canonical: SPOTIFY_CANONICAL },
      openGraph: {
        title: `${SPOTIFY_SEO_TITLE} | ${SITE_NAME}`,
        description: SPOTIFY_SEO_DESCRIPTION,
        url: SPOTIFY_CANONICAL,
        type: "website",
        images: svc.heroImageUrl ? [svc.heroImageUrl] : undefined,
      },
    };
  }

  const title = `${svc.label} — Musiqi Abunəliyi`;
  const url = `/music/${svc.slug}`;
  return {
    title,
    description: svc.description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description: svc.description,
      url,
      images: svc.heroImageUrl ? [svc.heroImageUrl] : undefined,
    },
  };
}

/**
 * Bu musiqi platformasının çoxhesablı plan paketlərini (Spotify Individual/Duo/
 * Family kimi — `planTier` təyin olunmuş PLATFORM məhsulları) qaytarır. Heç biri
 * yoxdursa boş massiv → adi StreamingServiceDetail axını işləyir.
 */
async function getPlanProducts(brandCode: string) {
  const products = await prisma.serviceProduct.findMany({
    where: { type: "PLATFORM", isActive: true },
    orderBy: [{ sortOrder: "asc" }, { priceAznCents: "asc" }],
  });
  return products
    .filter((p) => {
      const m = (p.metadata as Record<string, unknown> | null) ?? {};
      return (
        String(m.musicBrand ?? "").toUpperCase() === brandCode &&
        isValidSpotifyPlanTier(String(m.planTier ?? "").toUpperCase())
      );
    })
    .map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      imageUrl: p.imageUrl,
      priceAznCents: p.priceAznCents,
      metadata: (p.metadata as Record<string, unknown> | null) ?? null,
      // CRM-in aktiv abunəçi qiyməti (yalnız Spotify, saytınkından ucuzdursa) — kartda ipucu sətri.
      renewalAznCents: crmRenewalHintCents(p),
    }));
}

export default async function MusicServicePage({
  params,
}: {
  params: Promise<Params>;
}) {
  const { slug } = await params;
  const svc = await getStreamingPlatformBySlug(slug);
  if (!svc) notFound();

  // STREAMING kateqoriyalı xidmətlər /streaming/[slug] altındadır.
  if (svc.category !== "MUSIC") {
    redirect(`/streaming/${svc.slug}`);
  }

  // Çoxhesablı plan paketləri varsa (məs. Spotify) — plan seçicini göstər.
  const planProducts = await getPlanProducts(svc.code);
  if (planProducts.length > 0) {
    const isSpotify = svc.slug === SPOTIFY_SLUG;
    return (
      <main className="min-h-screen bg-zinc-950 text-white">
        {isSpotify && <SpotifySeoJsonLd />}
        <SiteHeaderServer />

        <nav
          aria-label="Breadcrumb"
          className="mx-auto max-w-7xl px-4 pt-6 text-xs text-zinc-400 sm:px-6 lg:px-8"
        >
          <ol className="flex items-center gap-1.5">
            <li>
              <Link href="/" className="transition hover:text-white">
                Ana səhifə
              </Link>
            </li>
            <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
            {/* PS-only rejimdə /music siyahısı bağlıdır (lib/storeScope.ts) — keçid verilmir */}
            {!PLAYSTATION_ONLY && (
              <>
                <li>
                  <Link href="/music" className="transition hover:text-white">
                    Musiqi platformaları
                  </Link>
                </li>
                <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
              </>
            )}
            <li className="font-semibold text-white">{svc.label}</li>
          </ol>
        </nav>

        <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
          <Suspense fallback={<div className={`${styles.theme} ${styles.loading}`} role="status">Premium planları yüklənir…</div>}>
            <SpotifyPlanPicker
              products={planProducts}
              service={{
                code: svc.code,
                slug: svc.slug,
                label: svc.label,
                tagline: svc.tagline,
                description: svc.description,
                heroImageUrl: svc.heroImageUrl ?? null,
              }}
            />
          </Suspense>
        </section>

        {isSpotify && <SpotifySeoContent />}
      </main>
    );
  }

  return (
    <StreamingServiceDetail
      svc={svc}
      parent={{ href: "/music", label: "Musiqi platformaları" }}
      detailHref={`/music/${svc.slug}`}
    />
  );
}

/** FAQPage + Product JSON-LD — yalnız Spotify SEO səhifəsi üçün. */
function SpotifySeoJsonLd() {
  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: SPOTIFY_FAQ.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };

  const productLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "Spotify Premium Individual 1 Ay",
    description: "Spotify Premium Individual 1 aylıq aktivasiya xidməti.",
    brand: { "@type": "Brand", name: "Honsell Store" },
    url: SPOTIFY_CANONICAL,
    offers: {
      "@type": "Offer",
      price: "6",
      priceCurrency: "AZN",
      availability: "https://schema.org/InStock",
      url: SPOTIFY_CANONICAL,
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productLd) }}
      />
    </>
  );
}

/** Server-rendered answers share their content with FAQPage structured data. */
function SpotifySeoContent() {
  return (
    <section className={`site-container ${styles.theme}`}>
      <div className={styles.support}>
        <header className={styles.supportHeading}>
          <h2>Bir sualın qaldı?</h2>
          <p>Plan, hesab və aktivləşdirmə haqqında.</p>
        </header>
        <div className={styles.faqGrid}>
          {SPOTIFY_FAQ.map((item) => (
            <details key={item.q} className={styles.faq}>
              <summary>{item.q}<ChevronRight aria-hidden="true" /></summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
