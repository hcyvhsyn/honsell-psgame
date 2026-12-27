import Link from "next/link";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { computeDisplayPrice, getSettings } from "@/lib/pricing";
import { serviceProductLabel } from "@/lib/serviceProductLabel";
import { LANDING_SERVICE_TYPES } from "@/lib/landingServices";
import SiteHeaderServer from "@/components/SiteHeaderServer";
import SiteFooter from "@/components/SiteFooter";
import HomeBannerSlider from "@/components/HomeBannerSlider";
import SecretSantaButton from "@/components/SecretSantaButton";
import GiftCardShelf from "@/components/GiftCardShelf";
import HomePlanGuide from "@/components/HomePlanGuide";
import HomeScrollTuning from "@/components/HomeScrollTuning";
import ScrollAnimationManager from "@/components/ScrollAnimationManager";
import HomeTrustBar from "@/components/HomeTrustBar";
import HomeFlashDeals, { type FlashDealCard } from "@/components/HomeFlashDeals";
import HomeServiceBundles from "@/components/HomeServiceBundles";
import { loadActiveServiceBundles } from "@/lib/serviceBundles";
import HomeTestimonials from "@/components/HomeTestimonials";
import HomeFilmsShowcase from "@/components/HomeFilmsShowcase";
import { loadHomeFilms } from "@/lib/homeFilmsData";
import { buildNetflixShowcase, type ShowcaseGuide } from "@/lib/homeSubscriptionShowcase";
import { buildGiftCardGroups, type GiftCardGroup } from "@/lib/homeGiftCards";
import { HeroMotionOverlay } from "@/components/MarketingUI";
import { ArrowRight } from "lucide-react";
import FaqAccordion from "@/components/FaqAccordion";
import GameCard from "@/components/GameCard";
import type { GameCardData } from "@/lib/gameCardShared";
import { buildGameCard, GAME_CARD_COLUMNS_SQL, type GameCardRow } from "@/lib/gameCardMapper";
import type { GameCustomPricing } from "@/lib/gameMargin";
import { POPULARITY_JOINS_SQL, POPULARITY_ORDER_BY_SQL } from "@/lib/popularity";
import { Prisma as PrismaSql } from "@/lib/generated/prisma/client";
import { SITE_URL, SITE_NAME, SITE_DESCRIPTION } from "@/lib/site";
import { gameDetailHref } from "@/lib/gameSlug";
import { displayGameTitle } from "@/lib/gameTitle";
import { applyFlashDeal, effectiveFlashDealEnd } from "@/lib/flashDeals";
import {
  isOpenStorePath,
  isSellableGameStore,
  isSellableServiceProduct,
  sellableGameWhere,
  sellableServiceWhere,
} from "@/lib/storeScope";
import { getPublicStreamingSlug } from "@/lib/streamingPlatforms";
import { NETFLIX_GROUP_CODE } from "@/lib/streamingAccess";

export const revalidate = 1800;

/** Birinci cavab satılan xidmətlərin öz siyahısından qurulur — satışda olmayan ad yazılmasın. */
function homeFaqs(serviceLabels: string[]) {
  return [
    {
      id: "home-products",
      question: "Hansı məhsulları ala bilərəm?",
      answer:
        "PlayStation oyunları, Türkiyə PSN hədiyyə kartları, TR PSN hesabının açılması" +
        (serviceLabels.length ? ` və abunəliklər: ${serviceLabels.join(", ")}.` : "."),
    },
    ...HOME_FAQS,
  ];
}

const HOME_FAQS = [
  {
    id: "home-delivery",
    question: "Sifariş nə qədər vaxta tamamlanır?",
    answer:
      "Avtomatik məhsullar adətən dərhal, hesab və manual aktivləşdirmə tələb edən sifarişlər isə statusla izlənərək tamamlanır.",
  },
  {
    id: "home-payment",
    question: "Ödəniş və balans necə işləyir?",
    answer:
      "Səbətdə kartla və ya hesab balansınla ödəyirsən. Uğurlu ödənişdən sonra sifariş profilində görünür.",
  },
  {
    id: "home-support",
    question: "Kömək lazım olsa nə edim?",
    answer:
      "Saytdakı AI bot və dəstək kanalları sifariş, məhsul seçimi və aktivləşdirmə suallarında sənə kömək edir.",
  },
];

/** "Populyar oyunlar" başlığının altındakı sürətli keçidlər (yalnız satılan bölmələr). */
const GAME_QUICK_LINKS = [
  { href: "/endirimler", label: "Endirimlər" },
  { href: "/ps5-oyunlari", label: "PS5 oyunları" },
  { href: "/ps4-oyunlari", label: "PS4 oyunları" },
  { href: "/ucuz-oyunlar", label: "Ucuz oyunlar" },
  { href: "/hediyye-kartlari", label: "PSN hədiyyə kartları" },
  { href: "/hesab-acma", label: "TR PSN hesabı" },
];

/**
 * "Abunəliklər" — aktiv + satılan HƏR paket bir hədiyyə kartı (lib/homeGiftCards.ts). Qiymət paketin tam
 * qiymətidir, müddət öz müddəti; "ayda X ₼-dan" yoxdur (2026-12).
 */
async function fetchSubscriptions(): Promise<{ groups: GiftCardGroup[]; netflixGuide: ShowcaseGuide | null }> {
  const [products, platforms] = await Promise.all([
    prisma.serviceProduct.findMany({
      where: {
        isActive: true,
        type: { in: [...LANDING_SERVICE_TYPES] },
        ...sellableServiceWhere(),
      },
      orderBy: [{ sortOrder: "asc" }, { priceAznCents: "asc" }, { title: "asc" }],
      select: { id: true, type: true, title: true, imageUrl: true, priceAznCents: true, metadata: true },
    }),
    prisma.streamingPlatform
      .findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
        select: { code: true, slug: true, label: true, tierName: true, category: true, parentCode: true, guideVideoUrl: true },
      })
      .catch(() => []),
  ]);
  const netflix = buildNetflixShowcase(products, {
    guideVideoUrl: platforms.find((p) => p.code === NETFLIX_GROUP_CODE)?.guideVideoUrl ?? null,
  });
  return { groups: buildGiftCardGroups(products, platforms), netflixGuide: netflix?.guide ?? null };
}

/**
 * "Fürsətləri qaçırma" — `/admin/flash-deals`-dən əl ilə seçilmiş oyunlar.
 * Qiymət/köhnə qiymət override-ı `applyFlashDeal` ilə tətbiq olunur ki, vitrin
 * checkout-la eyni rəqəmi göstərsin.
 */
async function fetchFlashDeals(
  settings: Awaited<ReturnType<typeof getSettings>>,
): Promise<FlashDealCard[]> {
  const now = new Date();
  const deals = await prisma.flashDeal
    .findMany({
      where: {
        isActive: true,
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        game: { isActive: true, ...sellableGameWhere() },
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      take: 12,
      include: {
        game: {
          select: {
            id: true,
            productId: true,
            slug: true,
            title: true,
            imageUrl: true,
            platform: true,
            productType: true,
            store: true,
            priceTryCents: true,
            discountTryCents: true,
            customMarginPct: true,
            customPriceAznCents: true,
            discountEndAt: true,
            priceUsdCents: true,
            discountUsdCents: true,
          },
        },
      },
    })
    .catch(() => []);

  // Admin tarix yazmayıbsa oyunun PS Store endiriminin bitməsi işlənir —
  // endirim bitmiş kart karuseldə qalmasın, geri sayım da avtomatik olsun.
  const live = deals.flatMap((deal) => {
    const endsAt = effectiveFlashDealEnd(deal.endsAt, deal.game);
    return endsAt && endsAt.getTime() <= now.getTime() ? [] : [{ deal, endsAt }];
  });

  return live.map(({ deal, endsAt }) => {
    const price = applyFlashDeal(computeDisplayPrice(deal.game, settings), {
      priceAznCents: deal.priceAznCents,
      originalAznCents: deal.originalAznCents,
      endsAt,
    });
    return {
      id: deal.game.id,
      title: displayGameTitle(deal.game.title),
      href: gameDetailHref(deal.game),
      imageUrl: deal.game.imageUrl,
      productType: deal.game.productType,
      store: deal.game.store,
      platform: deal.game.platform,
      finalAzn: price.finalAzn,
      originalAzn: price.originalAzn,
      discountPct: price.discountPct,
      endsAt: endsAt ? endsAt.toISOString() : null,
    };
  });
}

/**
 * "Populyar oyunlar" — ana səhifədə əsas məhsul (33k oyun) əvvəl yalnız flash deal karuseli ilə
 * təmsil olunurdu. Sıra /oyunlar ilə eynidir (lib/popularity.ts); yalnız tam oyunlar (`GAME`).
 * Yalnız kart sütunları çəkilir — `SELECT g.*` `embedding` vektorunu da gətirərdi.
 */
async function fetchPopularGameCards(
  settings: Awaited<ReturnType<typeof getSettings>>,
): Promise<GameCardData[]> {
  const rows = (await prisma
    .$queryRaw(PrismaSql.sql`
      SELECT ${PrismaSql.raw(GAME_CARD_COLUMNS_SQL)}
      FROM "Game" g
      ${POPULARITY_JOINS_SQL}
      WHERE g."isActive" = true AND g."store" = 'PS' AND g."productType" = 'GAME'
      ORDER BY ${POPULARITY_ORDER_BY_SQL}
      LIMIT 12
    `)
    .catch(() => [])) as Array<GameCardRow & GameCustomPricing & { priceTryCents: number; editionLabel: string | null }>;
  return rows.map((g) => buildGameCard(g, computeDisplayPrice(g, settings)));
}

/**
 * Ana səhifənin user-ə aid OLMAYAN bütün datası + view-model hesablaması burada
 * `unstable_cache` ilə 30 dəqiqəlik keşdə saxlanır. Səhifə header-dəki `cookies()`
 * səbəbindən dinamik render olunsa belə (revalidate tək başına bunu keşləmir),
 * bu funksiya keşdən gəlir → əksər açılışda ~13 Mumbai sorğusu yerinə 0 sorğu.
 * Qaytarılan hər şey plain/serializable-dır (Date-lər ISO string-ə çevrilib).
 */
const getHomePageData = unstable_cache(
  async () => {
  const settings = await getSettings();
  const [banners, subscriptions, totalsArr, orderCount, testimonialAgg, flashDeals, serviceBundles, openStreamingSlugs, popularGames] = await Promise.all([
    prisma.banner
      .findMany({
        where: { isActive: true, scope: "HOME" },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
        include: { game: true, serviceProduct: true },
      })
      .catch(() => []),
    fetchSubscriptions(),
    prisma.game.groupBy({ by: ["productType"], where: { isActive: true }, _count: { _all: true } }),
    prisma.transaction
      .count({ where: { status: "SUCCESS", type: { in: ["PURCHASE", "SERVICE_PURCHASE"] } } })
      .catch(() => 0),
    prisma.testimonial
      .aggregate({ where: { isActive: true }, _avg: { rating: true }, _count: { _all: true } })
      .catch(() => null),
    fetchFlashDeals(settings),
    // Xidmət dəstləri. ⚠️ `.catch` vacibdir: ana səhifə prerender olunur və
    // miqrasiya tətbiq olunmayıbsa `next build`-in özü sınardı.
    loadActiveServiceBundles().catch(() => []),
    // Admin-dən satışa açılan streaming xidmətləri — onların bannerləri də göstərilir.
    prisma.streamingPlatform
      .findMany({ where: { storeSellable: true, isActive: true }, select: { slug: true } })
      .then((rows) => new Set(rows.map((r) => getPublicStreamingSlug(r.slug))))
      .catch(() => new Set<string>()),
    fetchPopularGameCards(settings),
  ]);

  const totalsAll = totalsArr.reduce((sum, row) => sum + row._count._all, 0);
  const trustStats = {
    orders: orderCount,
    games: totalsAll,
    avgRating: testimonialAgg?._avg.rating ?? null,
    reviewCount: testimonialAgg?._count._all ?? 0,
  };

  const bannerSlides = banners
    // Qeyri-PS məhsula/səhifəyə aparan bannerlər göstərilmir (lib/storeScope.ts).
    .filter(
      (b) =>
        (!b.game || isSellableGameStore(b.game.store)) &&
        (!b.serviceProduct || isSellableServiceProduct(b.serviceProduct)) &&
        isOpenStorePath(b.linkUrl, openStreamingSlugs),
    )
    .map((b) => {
      const price = b.game ? computeDisplayPrice(b.game, settings) : null;
      // Xidmət/məhsul banneri (streaming, platform, PS Plus...) — qiymət AZN
      // qəpiklə saxlanır; endirim metadata.originalPriceAznCents-dən hesablanır.
      let service = null;
      const svc = b.serviceProduct;
      if (svc) {
        const meta = (svc.metadata as Record<string, unknown> | null) ?? {};
        const origCents =
          typeof meta.originalPriceAznCents === "number" && meta.originalPriceAznCents > svc.priceAznCents
            ? meta.originalPriceAznCents
            : null;
        // Spotify kimi çoxhesablı PLATFORM planları: banner birbaşa səbətə əlavə
        // etmir — accountSlots ötürülür ki, klient hesab modalını açsın.
        const slotsRaw = Number(meta.accountSlots);
        const accountSlots =
          svc.type === "PLATFORM" && Number.isInteger(slotsRaw) && slotsRaw >= 1 ? slotsRaw : null;
        service = {
          id: svc.id,
          title: serviceProductLabel(svc.title, svc.metadata),
          imageUrl: svc.imageUrl,
          productType: svc.type,
          finalAzn: svc.priceAznCents / 100,
          originalAzn: origCents != null ? origCents / 100 : null,
          discountPct: origCents != null ? Math.round((1 - svc.priceAznCents / origCents) * 100) : null,
          accountSlots,
          platformKind: accountSlots != null ? "SPOTIFY" : null,
        };
      }
      return {
        id: b.id,
        // Admin banner başlığını adətən oyunun PS Store adından köçürür ("… PS4™ ve PS5™").
        title: b.title ? displayGameTitle(b.title) : b.title,
        subtitle: b.subtitle,
        imageUrl: b.imageUrl || b.game?.heroImageUrl || b.game?.imageUrl || svc?.imageUrl || "",
        mobileImageUrl: b.mobileImageUrl ?? null,
        linkUrl: b.linkUrl,
        actionType: (b.actionType === "ADD_TO_CART" ? "ADD_TO_CART" : "LINK") as "LINK" | "ADD_TO_CART",
        game:
          b.game && price
            ? {
                id: b.game.id,
                productId: b.game.productId,
                slug: b.game.slug,
                title: displayGameTitle(b.game.title),
                imageUrl: b.game.imageUrl,
                heroImageUrl: b.game.heroImageUrl,
                platform: b.game.platform,
                productType: b.game.productType,
                finalAzn: price.finalAzn,
                originalAzn: price.originalAzn,
                discountPct: price.discountPct,
                discountEndAt: b.game.discountTryCents != null && b.game.discountEndAt ? b.game.discountEndAt.toISOString() : null,
              }
            : null,
        service,
        contentPosition: b.contentPosition,
        contentPositionMobile: b.contentPositionMobile,
        contentTheme: b.contentTheme,
      };
    })
    .filter((b) => b.imageUrl);

  return {
    bannerSlides,
    trustStats,
    subscriptions,
    flashDeals,
    serviceBundles,
    popularGames,
  };
  },
  // v2: `popularGames` əlavə olundu — köhnə keş dəyərində bu sahə yoxdur.
  // v3: vitrin sətrinə `visual`, qrupa `hint` əlavə olundu (kart qapağı) — köhnə dəyər səhifəni sındırırdı.
  // v4: `subscriptions` (hədiyyə kartları) köhnə `landingProducts` + `subscriptionShowcase`-i əvəz etdi.
  ["home-page-data-v4"],
  { revalidate: 1800, tags: ["home", "service-bundles"] },
);

export default async function HomePage() {
  const [
    {
      bannerSlides,
      trustStats,
      subscriptions,
      flashDeals,
      serviceBundles,
      popularGames,
    },
    homeFilms,
  ] = await Promise.all([getHomePageData(), loadHomeFilms()]);
  const faqs = homeFaqs(subscriptions.groups.map((g) => g.label));

  const websiteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    inLanguage: "az-AZ",
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/oyunlar?q={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  };

  const organizationJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/icon.png`,
    email: "info@honsell.site",
    telephone: "+994702560509",
    contactPoint: {
      "@type": "ContactPoint",
      telephone: "+994702560509",
      contactType: "customer support",
      email: "info@honsell.site",
      areaServed: "AZ",
      availableLanguage: ["az", "tr", "en"],
    },
  };

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };

  return (
    <main className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
      />
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      )}
      <SiteHeaderServer />
      <HomeScrollTuning />
      <ScrollAnimationManager />

      <h1 className="sr-only">{SITE_NAME} — {SITE_DESCRIPTION}</h1>
      <SecretSantaButton />

      {/* Hero banner (HOME scope) */}
      <section className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
        {bannerSlides.length > 0 ? (
          <HomeBannerSlider banners={bannerSlides} />
        ) : (
          <div className="relative overflow-hidden rounded-3xl border border-zinc-200 dark:border-zinc-800/60">
            <div className="relative aspect-[4/5] bg-gradient-to-br from-violet-50 via-white to-zinc-100 dark:from-indigo-950 dark:via-zinc-900 dark:to-zinc-950 sm:aspect-[16/8] lg:aspect-[16/9]">
              <div className="pointer-events-none absolute -left-20 top-0 h-96 w-96 rounded-full bg-indigo-600/20 blur-3xl" />
              <div className="pointer-events-none absolute right-0 bottom-0 h-64 w-64 rounded-full bg-fuchsia-700/20 blur-3xl" />
              <div className="relative flex h-full flex-col items-start justify-center px-8 sm:px-14">
                <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-indigo-400/40 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/10 dark:text-indigo-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-500 dark:bg-indigo-400" />
                  Yeni rəqəmsal mağaza təcrübəsi
                </span>
                <p className="text-3xl font-black tracking-tight text-zinc-950 dark:text-white sm:text-5xl">
                  PlayStation oyunları,
                  <br />
                  PS Plus və gift card-lar bir yerdə
                </p>
              </div>
            </div>
            <HeroMotionOverlay />
          </div>
        )}
      </section>

      <HomeTrustBar {...trustStats} />

      {/* Abunəliklər — banner və güvən zolağından dərhal sonra: hər aktiv paket bir hədiyyə kartı. */}
      {subscriptions.groups.length > 0 && (
        <section id="abunelikler" className="scroll-mt-24 py-8 sm:py-10" aria-labelledby="abunelikler-basliq">
          <div className="site-container">
            <h2 id="abunelikler-basliq" className="mb-4 text-2xl font-black tracking-tight text-zinc-950 dark:text-white sm:text-3xl">
              Abunəliklər
            </h2>
            <GiftCardShelf groups={subscriptions.groups} />
            {subscriptions.netflixGuide && <HomePlanGuide guide={subscriptions.netflixGuide} />}
          </div>
        </section>
      )}

      {/* Xidmət dəstləri (Netflix + HBO Max və s.) — öz başlıqlı panel, dəst yoxdursa null. */}
      <HomeServiceBundles bundles={serviceBundles} />

      {/* Fürsətləri qaçırma — admin panelindən əl ilə seçilən kampaniya oyunları (öz başlıqlı panel). */}
      <HomeFlashDeals deals={flashDeals} />

      {popularGames.length > 0 && (
        <section className="py-8 sm:py-10" aria-labelledby="populyar-oyunlar">
          <div className="site-container">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <h2 id="populyar-oyunlar" className="text-2xl font-black tracking-tight text-zinc-950 dark:text-white sm:text-3xl">
                Populyar oyunlar
              </h2>
              <Link
                href="/oyunlar"
                className="inline-flex items-center gap-1.5 text-sm font-bold text-violet-700 transition hover:text-violet-500 dark:text-violet-300 dark:hover:text-violet-200"
              >
                Bütün oyunlar <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <nav aria-label="Oyun bölmələri" className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {GAME_QUICK_LINKS.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className="shrink-0 rounded-full border border-zinc-200 bg-white px-4 py-2 text-sm font-semibold text-zinc-800 transition hover:border-violet-300 hover:text-violet-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:border-violet-400/50 dark:hover:text-white"
                >
                  {l.label}
                </Link>
              ))}
            </nav>
            {/* Telefonda üfüqi lent (2 kart görünür), sm+ şəbəkə. GameCard özü <li> qaytarır. */}
            <ul className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>li]:w-[46%] [&>li]:shrink-0 [&>li]:snap-start sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:[&>li]:w-auto lg:grid-cols-4 xl:grid-cols-6">
              {popularGames.map((g) => (
                <GameCard key={g.id} game={g} />
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Film və seriallar — kataloqun populyar başlıqları, /streaming/katalog-a keçid (satış bloku deyil). */}
      <HomeFilmsShowcase data={homeFilms} />

      {/* Müştəri rəyləri (sosial sübut) — başlıq komponentin içindədir. */}
      <HomeTestimonials />

      {/* General FAQ */}
      <section className="py-10 sm:py-14" aria-labelledby="tez-suallar">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <h2 id="tez-suallar" className="mb-4 text-2xl font-black tracking-tight text-zinc-950 dark:text-white sm:text-3xl">
            Tez verilən suallar
          </h2>
          <FaqAccordion items={faqs} />
          <div className="mt-8 flex justify-center">
            <Link
              href="/faq"
              className="inline-flex items-center gap-2 rounded-full border border-zinc-300 bg-white px-5 py-3 text-sm font-bold text-zinc-950 shadow-sm transition hover:-translate-y-0.5 hover:border-violet-300 hover:bg-violet-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.1]"
            >
              Bütün suallara bax
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
