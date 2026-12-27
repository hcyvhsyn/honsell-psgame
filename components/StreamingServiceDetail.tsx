import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import SiteHeaderServer from "@/components/SiteHeaderServer";
import PackagePicker from "@/components/PackagePicker";
import StreamingPlanPicker from "@/components/StreamingPlanPicker";
import PlatformsPublicSection from "@/components/PlatformsPublicSection";
import StreamingVariantLanding, {
  type LandingVariant,
} from "@/components/StreamingVariantLanding";
import NetflixCabinetPicker, { type NetflixCabinetTier } from "@/components/NetflixCabinetPicker";
import StreamingGroupChooser from "@/components/StreamingGroupChooser";
import { getServiceVariantConfig } from "@/lib/streamingVariants";
import { getStreamingGroup } from "@/lib/streamingGroups";
import {
  streamingDeliveryMode,
  streamingUsesCustomerEmail,
  type StreamingServiceMeta,
} from "@/lib/streamingCart";
import { getDbStreamingSlug, getPublicStreamingSlug } from "@/lib/streamingPlatforms";
import { loadDbStreamingTiers } from "@/lib/streamingDbGroups";
import { ACCESS_MODE_META, accessModeFromSelection, type StreamingFeature } from "@/lib/streamingAccess";
import { OWN_PLAN_NAME, streamingSkin } from "@/lib/homeGiftCards";
import { toPickerPackages } from "@/lib/pickerPackages";
import { isSellableServiceProduct } from "@/lib/storeScope";
import { crmRenewalHintCents } from "@/lib/crmSubscriptionPrice";
import type { StreamingGroupChoice } from "@/lib/streamingGroups";
import { NETFLIX_GROUP_CODE } from "@/lib/streamingAccess";
import { buildNetflixShowcase } from "@/lib/homeSubscriptionShowcase";
import NetflixLanding from "@/components/NetflixLanding";

/** Xidmətin öz (rejimsiz) paketlərinin `?paket=` açarı. */
const OWN_PLAN_KEY = "standart";

type Props = {
  svc: StreamingServiceMeta;
  /** Back link hədəfi və ad/label — yerləşdiyi parent route. */
  parent: { href: string; label: string };
  /** Detal səhifəsinin tam URL-i (canonical / breadcrumb üçün). */
  detailHref: string;
  /**
   * Seçilmiş variant (tier) slug-ı — məs. "evimde". Verildikdə yalnız həmin
   * tier-in alış görünüşü göstərilir; verilmədikdə (və xidmətdə variantlar
   * varsa) variant müqayisə (landing) görünüşü göstərilir.
   */
  variantSlug?: string;
  /**
   * Qrup parent səhifəsində (məs. netflix) seçilmiş addım — `?secim=` param-ı.
   * "kabinet" → kabinet landing; əks halda 2-seçim chooser göstərilir.
   */
  groupSelection?: string;
  /** `?paket=` — otaq seçimində əvvəlcədən seçilmiş paket. */
  initialPackage?: string;
  /** `?mehsul=` — ana səhifə vitrinindən gələn konkret paket (plan + nəfər + müddət seçili açılır). */
  initialProductId?: string;
};

export default async function StreamingServiceDetail({
  svc,
  parent,
  detailHref,
  variantSlug,
  groupSelection,
  initialPackage,
  initialProductId,
}: Props) {
  const isMusic = svc.category === "MUSIC";

  // Music kateqoriyasında paketlər PLATFORM tipində saxlanılır (musicBrand
  // ilə taglənir), digər streaming xidmətləri STREAMING tipində.
  const products = await prisma.serviceProduct.findMany({
    where: { isActive: true, type: isMusic ? "PLATFORM" : "STREAMING" },
    orderBy: [{ sortOrder: "asc" }, { priceAznCents: "asc" }],
    include: { _count: { select: { codes: { where: { isUsed: false } } } } },
  });

  const filtered = products.filter((p) => {
    const meta = (p.metadata as Record<string, unknown> | null) ?? null;
    if (isMusic) {
      // Music xidmətləri üçün: category=MUSIC + musicBrand xidmət koduna uyğun.
      return (
        String(meta?.category ?? "") === "MUSIC" &&
        String(meta?.musicBrand ?? "") === svc.code
      );
    }
    return String(meta?.service ?? "").toUpperCase() === svc.code;
  });

  // ── Variant (tier) qruplaşması ──────────────────────────────────────────
  // Variant display məlumatı koddakı config-dən gəlir (lib/streamingVariants);
  // məhsul yalnız metadata.variantSlug saxlayır. Bir xidmətdə (məs. Netflix)
  // variantlar varsa, /streaming/netflix müqayisə (landing) səhifəsinə çevrilir;
  // hər tier öz alt səhifəsində (məs. /streaming/netflix/evimde) alınır.
  const variantConfig = isMusic ? null : getServiceVariantConfig(svc.code);

  const productVariantSlug = (p: (typeof filtered)[number]): string => {
    const m = (p.metadata as Record<string, unknown> | null) ?? null;
    return m && typeof m.variantSlug === "string" ? m.variantSlug.trim() : "";
  };

  // Config-dəki variantlar ∩ aktiv məhsulu olan variantlar.
  const variantGroups = (variantConfig?.variants ?? [])
    .map((v) => {
      const prods = filtered.filter((p) => productVariantSlug(p) === v.slug);
      if (prods.length === 0) return null;
      const fromPpm = Math.min(
        ...prods.map(
          (p) => p.priceAznCents / (Number((p.metadata as Record<string, unknown>)?.durationMonths) || 1),
        ),
      );
      const imageUrl =
        prods.find((p) => p.imageUrl)?.imageUrl ??
        (typeof (prods[0].metadata as Record<string, unknown>)?.platformImageUrl === "string"
          ? String((prods[0].metadata as Record<string, unknown>).platformImageUrl)
          : null);
      return { variant: v, fromPpm, imageUrl };
    })
    .filter((g): g is { variant: NonNullable<typeof variantConfig>["variants"][number]; fromPpm: number; imageUrl: string | null } => g !== null);

  const hasVariants = variantGroups.length > 1;
  const activeGroup = variantSlug
    ? variantGroups.find((g) => g.variant.slug === variantSlug) ?? null
    : null;
  const activeVariant = activeGroup?.variant ?? null;
  // URL-də variant slug var, amma uyğun tier (config + aktiv məhsul) yoxdur → 404.
  if (variantSlug && !activeVariant) {
    notFound();
  }
  // Konkret tier seçilməyibsə və variantlar varsa → müqayisə (landing) görünüşü.
  // inlineVariantPicker konfiqurasiyalı xidmətlər (məs. Netflix Hesab) ayrıca
  // landing GÖSTƏRMİR — tier-lər birbaşa picker-in içində tab kimi seçilir.
  const showVariantLanding =
    hasVariants && !activeVariant && !variantConfig?.inlineVariantPicker;
  const commonFeatures = variantConfig?.common ?? [];

  const landingVariants: LandingVariant[] = variantGroups.map((g) => ({
    slug: g.variant.slug,
    name: g.variant.name,
    fromPerMonthAzn: g.fromPpm / 100,
    features: g.variant.features,
    href: `${detailHref}/${g.variant.slug}`,
    imageUrl: g.imageUrl,
  }));

  // ── Netflix qrupu ───────────────────────────────────────────────────────
  // `/streaming/netflix` alt-paketlərə bölünmüş ayrıca platformalardır (lib/streamingGroups.ts):
  // seçim ekranı (NetflixLanding) → otaq (`?secim=kabinet`) və ya öz hesab (`/streaming/netflix-hesab`).
  const group = isMusic ? null : getStreamingGroup(svc.slug);
  let cabinetTiers: NetflixCabinetTier[] = [];
  if (group) {
    const childRows = await prisma.streamingPlatform.findMany({
      where: { slug: { in: group.children.map((c) => getDbStreamingSlug(c.platformSlug)) }, isActive: true },
      select: { slug: true, code: true },
    });
    const codeBySlug = new Map(childRows.map((r) => [getPublicStreamingSlug(r.slug), r.code.toUpperCase()]));
    cabinetTiers = group.children.flatMap((child) => {
      const code = codeBySlug.get(child.platformSlug);
      return code ? [{ key: child.variantSlug, code, name: child.name, features: child.features }] : [];
    });
  }

  // ── Netflix-dən başqa streaming xidmətləri (HBO Max, Prime Video, Gain…) ──────────────────────
  // Satılan paketlər planlara yığılır: xidmətin ÖZ (rejimsiz) paketləri + admin/CRM-dən əlavə olunan planlar
  // (Şəxsi / Paylaşımlı — lib/streamingAccess.ts). ⚠️ Yalnız satılan paketi olan plan sayılır: 2026-12-də CRM
  // "Yeni paket"dən yaranan, hələ qiymətsiz "Reklamlı" planı HBO Max-ın aktiv paketlərini gizlədirdi və səhifə
  // "aktiv plan yoxdur" yazırdı, ana səhifə isə onları satırdı.
  const usesPlans = !isMusic && !group && !svc.parentCode && !variantConfig;
  const dbTiers = usesPlans ? await loadDbStreamingTiers(svc) : [];
  const productMetaOf = (p: (typeof products)[number]) => (p.metadata as Record<string, unknown> | null) ?? {};
  const soldFor = (code: string) =>
    products.filter((p) => String(productMetaOf(p).service ?? "").toUpperCase() === code && isSellableServiceProduct(p));
  type ServicePlan = {
    key: string;
    name: string;
    mode: "PERSONAL" | "SHARED";
    features: StreamingFeature[];
    rank: number;
    products: typeof products;
  };
  const tierPlans: ServicePlan[] = dbTiers
    .map((t) => ({ key: t.key, name: t.name, mode: t.mode, features: t.features, rank: t.rank, products: soldFor(t.code) }))
    .filter((t) => t.products.length > 0);
  const ownSold = usesPlans ? soldFor(svc.code.toUpperCase()) : [];
  const ownPlan = (mode: "PERSONAL" | "SHARED"): ServicePlan[] => {
    const own = ownSold.filter((p) => (streamingDeliveryMode(productMetaOf(p)) === "GMAIL") === (mode === "PERSONAL"));
    return own.length ? [{ key: OWN_PLAN_KEY, name: OWN_PLAN_NAME, mode, features: [], rank: -1, products: own }] : [];
  };
  const plansOf = (mode: "PERSONAL" | "SHARED") => [...ownPlan(mode), ...tierPlans.filter((t) => t.mode === mode)];
  const personalPlans = plansOf("PERSONAL");
  const sharedPlans = plansOf("SHARED");

  // Ana səhifə kartından gələn paket (`?mehsul=`) öz rejimini özü seçir — seçim ekranı atlanır.
  const linkedPersonal = personalPlans.some((t) => t.products.some((p) => p.id === initialProductId));
  const linkedShared = sharedPlans.some((t) => t.products.some((p) => p.id === initialProductId));
  const requested = linkedPersonal ? "PERSONAL" : linkedShared ? "SHARED" : accessModeFromSelection(groupSelection);
  const planView: "CHOOSER" | "PERSONAL" | "SHARED" | "EMPTY" | null = !usesPlans
    ? null
    : personalPlans.length && sharedPlans.length
      ? requested ?? "CHOOSER"
      : personalPlans.length
        ? "PERSONAL"
        : sharedPlans.length
          ? "SHARED"
          : "EMPTY";
  const planChoices: StreamingGroupChoice[] = [
    {
      title: "Bizim hesabda sənə aid otaq",
      subtitle: "Hesab bizim, otaq sənin",
      points: ["Giriş məlumatlarını biz göndəririk"],
      accent: "kabinet",
      selection: ACCESS_MODE_META.SHARED.selection,
    },
    {
      title: "Öz hesabına plan",
      subtitle: "Hesab sənin, plan sənin",
      points: ["Alışda e-poçtunu və şifrəni yazırsan"],
      accent: "hesab",
      selection: ACCESS_MODE_META.PERSONAL.selection,
    },
  ];
  // Şəxsi planlar plan seçicinin tab-larına çevrilir (variant məlumatı plandan inject olunur).
  const personalProducts = personalPlans.flatMap((plan) =>
    plan.products.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      imageUrl: p.imageUrl,
      priceAznCents: p.priceAznCents,
      metadata: {
        ...productMetaOf(p),
        variant: plan.name,
        variantSlug: plan.key,
        variantRank: plan.rank,
        variantFeatures: plan.features,
        commonFeatures: [],
      },
      availableStock: p._count.codes,
    })),
  );
  const sharedPackages = sharedPlans.flatMap((plan) => toPickerPackages(plan.products, () => plan.key));
  const vpnNeeded = sharedPlans.some((plan) => plan.products.some((p) => productMetaOf(p).vpnRequired === true));

  const showNetflixChooser = !!group && !activeVariant && groupSelection !== "kabinet";
  const netflixShowcase = showNetflixChooser
    ? buildNetflixShowcase(products, {
        guideVideoUrl: (
          await prisma.streamingPlatform
            .findUnique({ where: { code: NETFLIX_GROUP_CODE }, select: { guideVideoUrl: true } })
            .catch(() => null)
        )?.guideVideoUrl,
      })
    : null;
  // Netflix otaq addımı: paket + nəfər + müddət bir səhifədədir.
  const showCabinetPicker = !!group && !showNetflixChooser && !activeVariant && cabinetTiers.length > 0;
  // Header/featured bölmələrini gizlədən "landing" rejimi.
  const landingMode =
    showVariantLanding || showNetflixChooser || showCabinetPicker || (planView != null && planView !== "PERSONAL");

  // Picker-ə ötürüləcək məhsullar: konkret tier seçilibsə yalnız onun paketləri.
  const pickerProducts = activeVariant
    ? filtered.filter((p) => productVariantSlug(p) === activeVariant.slug)
    : filtered;

  // Config-dəki variant məlumatını (ad/fərqlər/cihazlar/ortaq) hər məhsulun öz
  // variantSlug-ına görə metadata-ya inject edirik ki, picker dəyişmədən tier
  // tab-larını qursun. Konkret tier seçilibsə də (activeVariant) eyni işləyir.
  const pickerMetaFor = (p: (typeof filtered)[number]): Record<string, unknown> | null => {
    const base = (p.metadata as Record<string, unknown> | null) ?? {};
    if (!variantConfig) return base;
    const slug = activeVariant?.slug ?? productVariantSlug(p);
    const v = variantConfig.variants.find((x) => x.slug === slug);
    if (!v) return base;
    return {
      ...base,
      variant: v.name,
      variantSlug: v.slug,
      variantRank: v.rank,
      variantFeatures: v.features,
      commonFeatures: variantConfig.common,
      devices: v.devices,
    };
  };

  const isYoutube = svc.code === "YOUTUBE_PREMIUM";

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: parent.label, item: parent.href },
      { "@type": "ListItem", position: 2, name: svc.label, item: detailHref },
      ...(activeVariant
        ? [
            {
              "@type": "ListItem",
              position: 3,
              name: `${svc.label} ${activeVariant.name}`,
              item: `${detailHref}/${activeVariant.slug}`,
            },
          ]
        : []),
    ],
  };

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <SiteHeaderServer />

      <section className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
        <Link
          href={parent.href}
          className="inline-flex items-center gap-1 text-sm text-zinc-400 transition hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" /> {parent.label}
        </Link>

        <h1 className="sr-only">{svc.label} — {svc.tagline}</h1>

        {isMusic && svc.heroImageUrl && (
          <div className="mt-4 overflow-hidden rounded-3xl border border-zinc-200 dark:border-white/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={svc.heroImageUrl} alt={svc.label} className="h-48 w-full object-cover sm:h-64" />
          </div>
        )}
      </section>

      <section id="plan-sec" className="mx-auto max-w-7xl px-4 pb-14 pt-8 sm:px-6 lg:px-8">
        {!landingMode && (
          <header className="mb-6">
            <h2 className="text-2xl font-black text-white sm:text-3xl">
              {isMusic
                ? `${svc.label} paketləri`
                : activeVariant
                  ? `${svc.label} ${activeVariant.name}`
                  : svc.label}
            </h2>
            <p className="mt-1 text-sm text-zinc-500">
              {isMusic
                ? "Müddətini seç, sifarişdən sonra hesab məlumatları emailinə göndəriləcək."
                : planView === "PERSONAL"
                  ? `Abunəlik birbaşa öz ${svc.label} hesabına aktivləşdirilir — alışda hesabın e-poçtunu və şifrəsini yazırsan, sonra şifrəni dəyişə bilərsən.`
                  : streamingUsesCustomerEmail(svc.code)
                    ? "Azərbaycanda yaşayan müştərilər üçün uyğundur."
                    : "Müddətini seç, ödənişdən sonra giriş məlumatları sənə göndəriləcək."}
            </p>
          </header>
        )}
        {planView === "CHOOSER" ? (
          <StreamingGroupChooser serviceLabel={svc.label} basePath={detailHref} choices={planChoices} />
        ) : planView === "SHARED" || planView === "EMPTY" ? (
          <PackagePicker
            brand={svc.label}
            defaultPlanKey={initialPackage}
            plans={sharedPlans.map((t) => ({
              key: t.key,
              name: t.name,
              skin: streamingSkin(svc.code),
              points: t.features,
            }))}
            packages={sharedPackages}
            note={`Ödənişdən sonra giriş məlumatlarını biz göndəririk.${vpnNeeded ? " VPN tələb olunur." : ""}`}
          />
        ) : planView === "PERSONAL" ? (
          <StreamingPlanPicker
            allowAnyEmail
            authMode="GMAIL_PASSWORD"
            accountLabel={svc.label}
            serviceOverride={{
              code: svc.code,
              label: svc.label,
              tagline: svc.tagline,
              description: svc.description,
            }}
            products={personalProducts}
          />
        ) : netflixShowcase ? (
          <NetflixLanding brand={netflixShowcase} products={products} />
        ) : showNetflixChooser ? (
          // Satışda Netflix paketi yoxdur — boş hala düşür.
          <PackagePicker brand={svc.label} plans={[]} packages={[]} />
        ) : showCabinetPicker ? (
          <NetflixCabinetPicker
            tiers={cabinetTiers}
            initialKey={initialPackage}
            initialProductId={initialProductId}
            products={products
              .filter((p) => cabinetTiers.some((t) => t.code === String((p.metadata as Record<string, unknown> | null)?.service ?? "").toUpperCase()))
              .map((p) => ({
                id: p.id,
                title: p.title,
                imageUrl: p.imageUrl,
                priceAznCents: p.priceAznCents,
                metadata: (p.metadata as Record<string, unknown> | null) ?? null,
                // CRM-in aktiv abunəçi qiyməti (yalnız Netflix/Spotify, saytınkından ucuzdursa) — ipucu sətri.
                renewalAznCents: crmRenewalHintCents(p),
              }))}
          />
        ) : landingMode ? (
          <StreamingVariantLanding
            serviceLabel={svc.label}
            variants={landingVariants}
            commonFeatures={commonFeatures}
          />
        ) : isYoutube ? (
          <StreamingPlanPicker
            productType="PLATFORM"
            authMode="GMAIL_PASSWORD"
            platformKind="YOUTUBE"
            serviceOverride={{ code: svc.code, label: svc.label, tagline: svc.tagline, description: svc.description }}
            products={filtered.map((p) => ({
              id: p.id,
              title: p.title,
              description: p.description,
              imageUrl: p.imageUrl,
              priceAznCents: p.priceAznCents,
              metadata: (p.metadata as Record<string, unknown> | null) ?? null,
              availableStock: 0,
            }))}
          />
        ) : isMusic ? (
          <PlatformsPublicSection
            products={filtered.map((p) => ({
              id: p.id,
              title: p.title,
              description: p.description,
              imageUrl: p.imageUrl,
              priceAznCents: p.priceAznCents,
              metadata: (p.metadata as Record<string, unknown> | null) ?? null,
            }))}
          />
        ) : pickerProducts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-8 text-center text-sm text-zinc-400">
            {svc.label} üçün aktiv plan yoxdur.
          </div>
        ) : (
          <StreamingPlanPicker
            initialProductId={initialProductId}
            allowAnyEmail={streamingUsesCustomerEmail(svc.code)}
            {...(streamingUsesCustomerEmail(svc.code)
              ? { authMode: "GMAIL_PASSWORD" as const, platformKind: "NETFLIX_ACCOUNT" }
              : {})}
            serviceOverride={{
              code: svc.code,
              label: svc.label,
              tagline: svc.tagline,
              description: svc.description,
            }}
            products={pickerProducts.map((p) => ({
              id: p.id,
              title: p.title,
              description: p.description,
              imageUrl: p.imageUrl,
              priceAznCents: p.priceAznCents,
              metadata: pickerMetaFor(p),
              availableStock: p._count.codes,
              // Netflix öz hesab planı (NetflixAccountPlanCard) göstərir; qalan xidmətlərdə null-dur.
              renewalAznCents: crmRenewalHintCents(p),
            }))}
          />
        )}
      </section>
    </main>
  );
}
