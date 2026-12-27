// Netflix və Spotify paketlərinin plan qaydaları: hansı paket hansı plana düşür, sırası və alış linki.
// Ana səhifə və `/streaming/netflix` bunu hədiyyə kartlarına açır (lib/homeGiftCards.ts → `showcaseGiftCards`).
//
// SAF modul (DB yoxdur, client-safe). Test: `npm run test:homeshowcase`.
//
// Bu paketlər kartdan birbaşa səbətə atılmır: Netflix hesab planı və Spotify e-poçt/şifrə tələb edir, Netflix
// otağı isə alışdan əvvəl şərt modalı göstərir. Link `?mehsul=<id>` daşıyır — alış səhifəsi
// (NetflixCabinetPicker / NetflixAccountPlans / SpotifyPlanPicker) həmin paketi seçili açır.

import {
  NETFLIX_ACCOUNT_SERVICE_CODE,
  NETFLIX_STORE_PATH,
  SPOTIFY_STORE_PATH,
  isNetflixProduct,
  isSpotifyProduct,
} from "@/lib/storeScope";
import { STREAMING_VARIANTS, type VariantFeature } from "@/lib/streamingVariants";
import {
  SPOTIFY_PLAN_LABELS,
  SPOTIFY_PLAN_TIERS,
  isValidSpotifyPlanTier,
} from "@/lib/platformSubscriptions";
import { extractYouTubeId } from "@/lib/youtubeUtils";

export type ShowcaseInputProduct = {
  id: string;
  type: string;
  priceAznCents: number;
  metadata: unknown;
};

export type ShowcaseOffer = { id: string; months: number; href: string };

export type ShowcaseRow = {
  key: string;
  /** Planın adı ("Evimdə VIP", "Family"). */
  title: string;
  /** Spotify planındakı hesab sayı; Netflix-də 1 (nəfər sayı paketin öz `seats`-indədir). */
  accounts: number;
  /** Müddət üzrə artan. */
  offers: ShowcaseOffer[];
};
export type ShowcaseGroup = { key: string; title: string; rows: ShowcaseRow[] };

/** "Aralarındakı fərq nədir?" modalı: video (varsa) + plan müqayisəsi (həmişə). */
export type ShowcaseGuidePlan = { name: string; points: VariantFeature[] };
export type ShowcaseGuideGroup = { title: string; intro: string; plans: ShowcaseGuidePlan[] };
export type ShowcaseGuide = { title: string; videoId: string | null; groups: ShowcaseGuideGroup[] };

export type ShowcaseBrand = {
  key: "netflix" | "spotify";
  href: string;
  groups: ShowcaseGroup[];
  guide: ShowcaseGuide | null;
};

/** Netflix hesab planlarının (Basic/Standart/Premium) alış səhifəsi — `lib/streamingGroups.ts` chooser-i. */
export const NETFLIX_ACCOUNT_STORE_PATH = "/streaming/netflix-hesab";

/** Otaq kodu → `STREAMING_VARIANTS.NETFLIX` slug-ı (`?paket=` dəyəri). */
const NETFLIX_CABINET_SLUG_BY_CODE: Record<string, string> = {
  NETFLIX_YANIMDA: "yanimda",
  NETFLIX_EVIMD: "evimde",
  NETFLIX_EVIMD_VIP: "evimdevip",
};

/** Bələdçidə hesab planlarının bütün bulletləri yox — fərqi göstərən üçü. */
const ACCOUNT_GUIDE_POINT = /^(Çözünürlük|Eyni anda|Kimlər üçün)/;

function meta(p: ShowcaseInputProduct): Record<string, unknown> {
  return p.metadata && typeof p.metadata === "object" && !Array.isArray(p.metadata)
    ? (p.metadata as Record<string, unknown>)
    : {};
}

function months(p: ShowcaseInputProduct): number {
  const n = Number(meta(p).durationMonths);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function seats(p: ShowcaseInputProduct): number {
  const n = Number(meta(p).seats);
  return Number.isInteger(n) && n > 1 ? n : 1;
}

/** Spotify plan paketi (Individual/Duo/Family) — `planTier`-siz paketin planı bilinmir, kartı olmur. */
export function isShowcaseSpotifyProduct(type: string, metadata: unknown): boolean {
  if (!isSpotifyProduct(type, metadata)) return false;
  return isValidSpotifyPlanTier(String((metadata as Record<string, unknown>).planTier ?? "").toUpperCase());
}

/** Bir planın müddətləri (artan). Eyni müddətə iki paket düşərsə ucuzu götürülür; müddətsiz paket atılır. */
export function buildShowcaseOffers(
  products: ShowcaseInputProduct[],
  hrefFor: (p: ShowcaseInputProduct) => string,
): ShowcaseOffer[] {
  const byMonths = new Map<number, ShowcaseInputProduct>();
  for (const p of products) {
    const m = months(p);
    if (!m) continue;
    const current = byMonths.get(m);
    if (!current || p.priceAznCents < current.priceAznCents) byMonths.set(m, p);
  }
  return Array.from(byMonths.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([m, p]) => ({ id: p.id, months: m, href: hrefFor(p) }));
}

function seatRows(
  keyBase: string,
  title: string,
  products: ShowcaseInputProduct[],
  hrefFor: (p: ShowcaseInputProduct) => string,
): ShowcaseRow[] {
  const seatCounts = Array.from(new Set(products.map(seats))).sort((a, b) => a - b);
  return seatCounts.flatMap((n) => {
    const offers = buildShowcaseOffers(products.filter((p) => seats(p) === n), hrefFor);
    return offers.length ? [{ key: `${keyBase}-${n}`, title, accounts: 1, offers }] : [];
  });
}

/** Paketi olmayan qrup düşür; heç bir paket yoxdursa brend də yoxdur (`null`). */
function finishBrand(base: Omit<ShowcaseBrand, "groups">, groups: ShowcaseGroup[]): ShowcaseBrand | null {
  const live = groups.filter((g) => g.rows.length > 0);
  return live.length ? { ...base, groups: live } : null;
}

export type NetflixShowcaseOptions = {
  /** `StreamingPlatform(NETFLIX).guideVideoUrl` — admin "Ad, təsvir, ünvan" modalından. */
  guideVideoUrl?: string | null;
};

export function buildNetflixShowcase(
  products: ShowcaseInputProduct[],
  options: NetflixShowcaseOptions = {},
): ShowcaseBrand | null {
  const netflix = products.filter((p) => isNetflixProduct(p.type, p.metadata));
  const serviceOf = (p: ShowcaseInputProduct) => String(meta(p).service ?? "").toUpperCase();

  const accountVariants = STREAMING_VARIANTS.NETFLIX_VVIP?.variants ?? [];
  const cabinetVariants = STREAMING_VARIANTS.NETFLIX?.variants ?? [];
  const account = netflix.filter((p) => serviceOf(p) === NETFLIX_ACCOUNT_SERVICE_CODE);
  const cabinetFor = (slug: string) =>
    netflix.filter((p) => NETFLIX_CABINET_SLUG_BY_CODE[serviceOf(p)] === slug);

  const accountByVariant = accountVariants.map((v) => ({
    v,
    rows: seatRows(
      `hesab-${v.slug}`,
      v.name,
      account.filter((p) => String(meta(p).variantSlug ?? "").trim() === v.slug),
      (p) => `${NETFLIX_ACCOUNT_STORE_PATH}?mehsul=${encodeURIComponent(p.id)}`,
    ),
  }));
  const cabinetByVariant = cabinetVariants.map((v) => ({
    v,
    rows: seatRows(
      `otaq-${v.slug}`,
      v.name,
      cabinetFor(v.slug),
      (p) => `${NETFLIX_STORE_PATH}?secim=kabinet&paket=${v.slug}&mehsul=${encodeURIComponent(p.id)}`,
    ),
  }));
  const accountRows = accountByVariant.flatMap((x) => x.rows);
  const cabinetRows = cabinetByVariant.flatMap((x) => x.rows);

  // Bələdçi yalnız vitrində kartı olan planları izah edir (satılmayan planı tanıtmırıq).
  // Mətn `STREAMING_VARIANTS`-dandır — alış səhifəsindəki bulletlərlə eyni qalsın.
  const guideGroups: ShowcaseGuideGroup[] = [
    {
      title: "Öz hesabına plan",
      intro:
        "Plan sənin öz Netflix hesabına aktivləşir — alışda hesabın e-poçtunu və şifrəsini yazırsan. Netflix qaydasına görə hesab bir ev üçündür.",
      plans: accountByVariant
        .filter((x) => x.rows.length > 0)
        .map(({ v }) => ({ name: v.name, points: v.features.filter((f) => ACCOUNT_GUIDE_POINT.test(f.text)) })),
    },
    {
      title: "Sənə aid otaq",
      intro:
        "Bizim Premium hesabımızda yalnız sənə məxsus otaq (profil) verilir, 4K Ultra HD keyfiyyətlə. Mail, şifrə və PIN-i biz göndəririk.",
      plans: cabinetByVariant
        .filter((x) => x.rows.length > 0)
        .map(({ v }) => ({ name: v.name, points: v.features })),
    },
  ].filter((g) => g.plans.length > 0);

  const brand = finishBrand(
    {
      key: "netflix",
      href: NETFLIX_STORE_PATH,
      guide: null,
    },
    [
      { key: "hesab", title: "Öz hesabına plan", rows: accountRows },
      { key: "otaq", title: "Sənə aid otaq", rows: cabinetRows },
    ],
  );
  if (!brand) return null;
  return {
    ...brand,
    guide: {
      title: "Netflix planları arasında fərq nədir?",
      videoId: extractYouTubeId(options.guideVideoUrl),
      groups: guideGroups,
    },
  };
}

export function buildSpotifyShowcase(products: ShowcaseInputProduct[]): ShowcaseBrand | null {
  const spotify = products.filter((p) => isShowcaseSpotifyProduct(p.type, p.metadata));
  const rows = SPOTIFY_PLAN_TIERS.flatMap((tier) => {
    const tierProducts = spotify.filter((p) => String(meta(p).planTier ?? "").toUpperCase() === tier);
    const slots = Math.max(1, ...tierProducts.map((p) => Number(meta(p).accountSlots) || 1));
    const offers = buildShowcaseOffers(
      tierProducts,
      (p) => `${SPOTIFY_STORE_PATH}?mehsul=${encodeURIComponent(p.id)}`,
    );
    return offers.length
      ? [{ key: `spotify-${tier.toLowerCase()}`, title: SPOTIFY_PLAN_LABELS[tier], accounts: slots, offers }]
      : [];
  });

  return finishBrand(
    {
      key: "spotify",
      href: SPOTIFY_STORE_PATH,
      guide: null,
    },
    [{ key: "planlar", title: "", rows }],
  );
}
