// Ana səhifənin "Abunəliklər" bölməsi — HƏR AKTİV PAKET bir hədiyyə kartıdır (2026-12, sahibin qərarı).
// Kartda paketin öz müddəti ("3 ay") və tam qiyməti yazılır; "ayda X ₼-dan" YOXDUR.
//
// SAF modul (DB yoxdur, client-safe): `app/page.tsx` aktiv + satılan paketləri və aktiv `StreamingPlatform`
// sətirlərini ötürür. Nəticə serializable-dır (`unstable_cache`-ə düşür — formasını dəyişəndə açarı artır).
//
// ⚠️ `metadata.hideFromLanding` NƏZƏRƏ ALINMIR — paketi ana səhifədən çıxarmağın yolu onu satışdan
// çıxarmaqdır (`isActive=false`). Test: `npm run test:homegiftcards`.

import { regularPriceCents } from "@/lib/crmSubscriptionPrice";
import { isNetflixProduct } from "@/lib/storeScope";
import { streamingDeliveryMode } from "@/lib/streamingCart";
import { getPublicStreamingSlug } from "@/lib/streamingAccess";
import {
  buildNetflixShowcase,
  buildSpotifyShowcase,
  type ShowcaseBrand,
} from "@/lib/homeSubscriptionShowcase";

/** Kartın görünüşü (rəng + loqo) — components/GiftCard.tsx. */
export type GiftCardSkin =
  | "ps-essential"
  | "ps-extra"
  | "ps-deluxe"
  | "ea"
  | "netflix"
  | "spotify"
  | "hbo"
  | "prime"
  | "gain"
  | "youtube"
  | "default";

export type GiftCardItem = {
  /** `ServiceProduct.id` */
  id: string;
  skin: GiftCardSkin;
  /** Xidmətin adı ("PS Plus", "HBO Max") */
  brand: string;
  /** Plan adı ("Essential", "Reklamlı"); tək planlı xidmətdə boşdur. */
  plan: string;
  months: number;
  /** Fərqləndirici qeyd: "2 nəfər", "Öz hesabına", "Otaq · 2 nəfər". Adi paketdə boşdur. */
  detail: string;
  priceAzn: number;
  /** Endirimdən əvvəlki qiymət (`metadata.originalPriceAznCents`). */
  originalAzn: number | null;
  /** Alış səhifəsi — həmin paket seçili açılır (`?mehsul=`). */
  href: string;
  /** Birbaşa səbətə atıla bilən paket. `null` — hesab məlumatı və ya şərt təsdiqi lazımdır, kart yalnız linkdir. */
  cart: { title: string; imageUrl: string | null; productType: string } | null;
  /** CRM slot stokuna bağlı plan (HBO Max, Prime…) — `useStreamingAvailability`. */
  stock: { planKey: string; seats: number } | null;
};

export type GiftCardGroup = { key: string; label: string; href: string; items: GiftCardItem[] };

export type GiftCardProduct = {
  id: string;
  type: string;
  title: string;
  imageUrl: string | null;
  priceAznCents: number;
  metadata: unknown;
};

/** Yalnız AKTİV `StreamingPlatform` sətirləri ötürülür (sortOrder sırası ilə). */
export type GiftCardPlatform = {
  code: string;
  slug: string;
  label: string;
  tierName: string;
  category: string;
  parentCode: string | null;
};

export const PS_PLUS_TIERS = ["ESSENTIAL", "EXTRA", "DELUXE"] as const;
export type PsPlusTier = (typeof PS_PLUS_TIERS)[number];
export const PS_PLUS_TIER_LABEL: Record<PsPlusTier, string> = {
  ESSENTIAL: "Essential",
  EXTRA: "Extra",
  DELUXE: "Deluxe",
};
export const PS_PLUS_SKIN: Record<PsPlusTier, GiftCardSkin> = {
  ESSENTIAL: "ps-essential",
  EXTRA: "ps-extra",
  DELUXE: "ps-deluxe",
};

/** Admin planının adı yoxdursa və xidmətin başqa planı da satılırsa (HBO Max + "Reklamlı"). */
export const OWN_PLAN_NAME = "Standart";

export function streamingSkin(code: string): GiftCardSkin {
  const c = code.toUpperCase();
  if (c.startsWith("HBO")) return "hbo";
  if (c.startsWith("PRIME")) return "prime";
  if (c.startsWith("GAIN")) return "gain";
  if (c.startsWith("NETFLIX")) return "netflix";
  if (c.startsWith("YOUTUBE")) return "youtube";
  return "default";
}

function meta(p: { metadata: unknown }): Record<string, unknown> {
  return p.metadata && typeof p.metadata === "object" && !Array.isArray(p.metadata)
    ? (p.metadata as Record<string, unknown>)
    : {};
}

function positiveInt(value: unknown): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const withProduct = (path: string, id: string) => `${path}?mehsul=${encodeURIComponent(id)}`;

function baseItem(p: GiftCardProduct) {
  const m = meta(p);
  const regular = regularPriceCents(m, p.priceAznCents);
  const seats = positiveInt(m.seats) || 1;
  return {
    id: p.id,
    months: positiveInt(m.durationMonths),
    detail: seats > 1 ? `${seats} nəfər` : "",
    priceAzn: p.priceAznCents / 100,
    originalAzn: regular != null ? regular / 100 : null,
  };
}

const cartOf = (p: GiftCardProduct) => ({ title: p.title, imageUrl: p.imageUrl, productType: p.type });

/** Müddət, sonra nəfər, sonra qiymət. */
const byLength = (a: GiftCardItem, b: GiftCardItem) =>
  a.months - b.months || a.detail.localeCompare(b.detail) || a.priceAzn - b.priceAzn;

function psPlusGroup(products: GiftCardProduct[]): GiftCardGroup {
  const items = PS_PLUS_TIERS.flatMap((tier) =>
    products
      .filter((p) => p.type === "PS_PLUS" && String(meta(p).tier ?? "").toUpperCase() === tier)
      .map(
        (p): GiftCardItem => ({
          ...baseItem(p),
          skin: PS_PLUS_SKIN[tier],
          brand: "PS Plus",
          plan: PS_PLUS_TIER_LABEL[tier],
          href: withProduct("/ps-plus", p.id),
          cart: cartOf(p),
          stock: null,
        }),
      )
      .filter((i) => i.months > 0)
      .sort(byLength),
  );
  return { key: "ps-plus", label: "PS Plus", href: "/ps-plus", items };
}

function eaPlayGroup(products: GiftCardProduct[]): GiftCardGroup {
  const items = products
    .filter((p) => p.type === "EA_PLAY")
    .map(
      (p): GiftCardItem => ({
        ...baseItem(p),
        skin: "ea",
        brand: "EA Play",
        plan: "",
        href: withProduct("/ea-play", p.id),
        cart: cartOf(p),
        stock: null,
      }),
    )
    .filter((i) => i.months > 0)
    .sort(byLength);
  return { key: "ea-play", label: "EA Play", href: "/ea-play", items };
}

/** Netflix / Spotify — plan qaydaları `homeSubscriptionShowcase`-dədir, burada hər müddət ayrıca karta açılır. */
export function showcaseGiftCards(brand: ShowcaseBrand | null, products: GiftCardProduct[]): GiftCardGroup | null {
  if (!brand) return null;
  const byId = new Map(products.map((p) => [p.id, p]));
  const items = brand.groups.flatMap((group) =>
    group.rows.flatMap((row) =>
      row.offers.flatMap((offer): GiftCardItem[] => {
        const p = byId.get(offer.id);
        if (!p) return [];
        return [
          {
            ...baseItem(p),
            skin: brand.key,
            brand: brand.key === "netflix" ? "Netflix" : "Spotify",
            plan: row.title,
            detail:
              brand.key === "spotify"
                ? row.accounts > 1
                  ? `${row.accounts} hesab`
                  : ""
                : [group.key === "hesab" ? "Öz hesabına" : "Otaq", baseItem(p).detail].filter(Boolean).join(" · "),
            href: offer.href,
            cart: null, // e-poçt/şifrə və ya otaq şərtləri alış səhifəsində istənilir
            stock: null,
          },
        ];
      }),
    ),
  );
  return items.length ? { key: brand.key, label: brand.key === "netflix" ? "Netflix" : "Spotify", href: brand.href, items } : null;
}

/** Admin-dən satışa açılan streaming xidmətləri: hər üst xidmət bir qrup, hər paket bir kart. */
function streamingGroups(products: GiftCardProduct[], platforms: GiftCardPlatform[]): GiftCardGroup[] {
  const platformByCode = new Map(platforms.map((p) => [p.code.toUpperCase(), p]));
  const byGroup = new Map<string, GiftCardProduct[]>();
  for (const p of products) {
    if (p.type !== "STREAMING" || isNetflixProduct(p.type, p.metadata)) continue;
    const service = String(meta(p).service ?? "").toUpperCase();
    const group =
      String(meta(p).groupCode ?? "").toUpperCase() || platformByCode.get(service)?.parentCode?.toUpperCase() || service;
    // Xidmətin və ya planın özü söndürülübsə alış səhifəsində də yoxdur.
    if (!service || !platformByCode.has(group) || !platformByCode.has(service)) continue;
    byGroup.set(group, [...(byGroup.get(group) ?? []), p]);
  }

  return platforms.flatMap((platform) => {
    const code = platform.code.toUpperCase();
    const rows = byGroup.get(code);
    if (!rows) return [];
    const serviceOf = (p: GiftCardProduct) => String(meta(p).service ?? "").toUpperCase();
    const planOrder = (service: string) =>
      service === code ? -1 : platforms.findIndex((x) => x.code.toUpperCase() === service);
    const plans = Array.from(new Set(rows.map(serviceOf))).sort((a, b) => planOrder(a) - planOrder(b));
    const slug = getPublicStreamingSlug(platform.slug);
    const items = plans.flatMap((service) => {
      const planRow = platformByCode.get(service)!;
      const plan =
        plans.length === 1 && (service === code || planRow.tierName.trim() === OWN_PLAN_NAME)
          ? "" // tək "Standart" plan — ad heç nə demir
          : service === code
            ? OWN_PLAN_NAME
            : planRow.tierName.trim() || planRow.label;
      return rows
        .filter((p) => serviceOf(p) === service)
        .map((p): GiftCardItem => {
          const base = baseItem(p);
          const ownAccount = streamingDeliveryMode(meta(p)) === "GMAIL";
          return {
            ...base,
            skin: streamingSkin(code),
            brand: platform.label,
            plan,
            detail: [ownAccount ? "Öz hesabına" : "", base.detail].filter(Boolean).join(" · "),
            href: withProduct(`/streaming/${slug}`, p.id),
            cart: ownAccount ? null : cartOf(p),
            stock: { planKey: service, seats: positiveInt(meta(p).seats) || 1 },
          };
        })
        .filter((i) => i.months > 0)
        .sort(byLength);
    });
    return items.length ? [{ key: slug, label: platform.label, href: `/streaming/${slug}`, items }] : [];
  });
}

/** Bölmənin qrupları: PS Plus → EA Play → Netflix → digər streaming → Spotify. Paketi olmayan qrup düşür. */
export function buildGiftCardGroups(products: GiftCardProduct[], platforms: GiftCardPlatform[]): GiftCardGroup[] {
  return [
    psPlusGroup(products),
    eaPlayGroup(products),
    showcaseGiftCards(buildNetflixShowcase(products), products),
    ...streamingGroups(products, platforms.filter((p) => p.category !== "MUSIC")),
    showcaseGiftCards(buildSpotifyShowcase(products), products),
  ].filter((g): g is GiftCardGroup => g !== null && g.items.length > 0);
}
