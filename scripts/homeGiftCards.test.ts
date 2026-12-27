/**
 * Ana səhifənin hədiyyə kartları (lib/homeGiftCards.ts) və alış səhifəsinin paketləri (lib/pickerPackages.ts).
 * Səhv olsa aktiv paket ana səhifədə görünmür, söndürülmüş xidmət satılır və ya kart başqa səhifə açır.
 *
 * İşə salmaq: npm run test:homegiftcards
 */
import assert from "node:assert/strict";
import { buildGiftCardGroups, type GiftCardPlatform, type GiftCardProduct } from "@/lib/homeGiftCards";
import { toPickerPackages } from "@/lib/pickerPackages";

const product = (id: string, type: string, azn: number, metadata: Record<string, unknown>): GiftCardProduct => ({
  id,
  type,
  title: id,
  imageUrl: null,
  priceAznCents: azn * 100,
  metadata,
});
const stream = (id: string, service: string, months: number, azn: number, extra: Record<string, unknown> = {}) =>
  product(id, "STREAMING", azn, { service, durationMonths: months, ...extra });
const platform = (code: string, slug: string, label: string, extra: Partial<GiftCardPlatform> = {}): GiftCardPlatform => ({
  code,
  slug,
  label,
  tierName: "",
  category: "STREAMING",
  parentCode: null,
  ...extra,
});

const platforms = [
  platform("HBO_MAX", "hbo-max", "HBO Max"),
  platform("HBO_MAX_PAYLASIMLI_REKLAMLI", "hbo-max-paylasimli-reklamli", "HBO Max Reklamlı", {
    tierName: "Reklamlı",
    parentCode: "HBO_MAX",
  }),
  platform("PRIME_PAYLASIMLI_STANDART", "prime-paylasimli-standart", "Prime Standart", {
    tierName: "Standart",
    parentCode: "PRIME",
  }),
  platform("PRIME", "prime", "Prime Video"),
];

const products = [
  product("ps-e-12", "PS_PLUS", 139, { tier: "ESSENTIAL", durationMonths: 12 }),
  product("ps-d-1", "PS_PLUS", 33, { tier: "DELUXE", durationMonths: 1 }),
  // Köhnə "ana səhifədə gizlət" bayrağı — aktiv paketdir, GÖRÜNMƏLİDİR.
  product("ps-e-3", "PS_PLUS", 49, { tier: "ESSENTIAL", durationMonths: 3, hideFromLanding: true }),
  product("ps-e-1", "PS_PLUS", 19, { tier: "ESSENTIAL", durationMonths: 1, originalPriceAznCents: 2500 }),
  product("ps-x", "PS_PLUS", 10, { tier: "ESSENTIAL" }), // müddəti yoxdur — kartı olmur
  product("ea-12", "EA_PLAY", 75, { durationMonths: 12 }),
  product("ea-1", "EA_PLAY", 11, { durationMonths: 1 }),
  stream("hbo-3", "HBO_MAX", 3, 16),
  stream("hbo-1", "HBO_MAX", 1, 6),
  stream("prime-1", "PRIME_PAYLASIMLI_STANDART", 1, 6, { groupCode: "PRIME" }),
  stream("prime-1x2", "PRIME_PAYLASIMLI_STANDART", 1, 11, { groupCode: "PRIME", seats: 2 }),
  stream("off-1", "DISNEY", 1, 5), // platforması söndürülüb / yoxdur
  stream("nf-room", "NETFLIX_YANIMDA", 1, 14, { seats: 2 }),
  stream("nf-own", "NETFLIX_VVIP", 1, 20, { variantSlug: "basic" }),
  product("sp-fam", "PLATFORM", 14, {
    category: "MUSIC",
    musicBrand: "SPOTIFY_PREMIUM",
    planTier: "FAMILY",
    durationMonths: 1,
    accountSlots: 5,
  }),
];

const groups = buildGiftCardGroups(products, platforms);
const group = (key: string) => groups.find((g) => g.key === key)!;
const ids = (key: string) => group(key).items.map((i) => i.id);

// Qrup sırası və hər aktiv paketin öz kartı.
assert.deepEqual(groups.map((g) => g.key), ["ps-plus", "ea-play", "netflix", "hbo-max", "prime", "spotify"]);
assert.deepEqual(ids("ps-plus"), ["ps-e-1", "ps-e-3", "ps-e-12", "ps-d-1"]); // plan → müddət
assert.deepEqual(ids("ea-play"), ["ea-1", "ea-12"]);

// Tam qiymət və müddət olduğu kimi; aylığa bölünmür.
const [e1, , e12] = group("ps-plus").items;
assert.deepEqual([e12.months, e12.priceAzn, e12.plan, e12.originalAzn], [12, 139, "Essential", null]);
assert.equal(e1.originalAzn, 25);
assert.equal(e12.href, "/ps-plus?mehsul=ps-e-12");
assert.deepEqual(e12.cart, { title: "ps-e-12", imageUrl: null, productType: "PS_PLUS" });

// HBO Max: rejimsiz paketlər satılır, "Reklamlı" planının paketi yoxdur → plan adı yazılmır (2026-12 xətası).
assert.deepEqual(ids("hbo-max"), ["hbo-1", "hbo-3"]);
assert.deepEqual(group("hbo-max").items.map((i) => i.plan), ["", ""]);
assert.equal(group("hbo-max").items[0].href, "/streaming/hbo-max?mehsul=hbo-1");
assert.deepEqual(group("hbo-max").items[0].stock, { planKey: "HBO_MAX", seats: 1 });

// Reklamlı plan satışa çıxanda hər ikisi adı ilə görünür.
const both = buildGiftCardGroups(
  [...products, stream("hbo-ads", "HBO_MAX_PAYLASIMLI_REKLAMLI", 1, 4, { groupCode: "HBO_MAX" })],
  platforms,
).find((g) => g.key === "hbo-max")!;
assert.deepEqual(both.items.map((i) => [i.id, i.plan]), [
  ["hbo-1", "Standart"],
  ["hbo-3", "Standart"],
  ["hbo-ads", "Reklamlı"],
]);

// Tək "Standart" plan adını yazmır; 2 nəfərlik paket ayrıca kartdır.
assert.deepEqual(group("prime").items.map((i) => [i.id, i.plan, i.detail]), [
  ["prime-1", "", ""],
  ["prime-1x2", "", "2 nəfər"],
]);
assert.deepEqual(group("prime").items[1].stock, { planKey: "PRIME_PAYLASIMLI_STANDART", seats: 2 });

// Üst xidmət söndürülübsə planının paketi də görünmür.
assert.equal(
  buildGiftCardGroups(products, platforms.filter((p) => p.code !== "PRIME")).some((g) => g.key === "prime"),
  false,
);

// Öz hesabına (e-poçt/şifrə) paket birbaşa səbətə atılmır.
const own = buildGiftCardGroups([stream("own", "HBO_MAX", 1, 9, { deliveryMode: "GMAIL" })], platforms)[0].items[0];
assert.deepEqual([own.cart, own.detail], [null, "Öz hesabına"]);

// Netflix / Spotify: kart yalnız linkdir.
assert.deepEqual(group("netflix").items.map((i) => [i.id, i.plan, i.detail, i.cart]), [
  ["nf-own", "Basic", "Öz hesabına", null],
  ["nf-room", "Yanımda", "Otaq · 2 nəfər", null],
]);
assert.deepEqual(group("spotify").items.map((i) => [i.plan, i.detail, i.cart]), [["Family", "5 hesab", null]]);

// Paket yoxdursa bölmə boşdur.
assert.deepEqual(buildGiftCardGroups([], platforms), []);

// Alış səhifəsinin paketləri: müddətsiz sətir atılır, stok yalnız streaming-də CRM planına bağlıdır.
const picker = toPickerPackages(products.filter((p) => ["ps-e-1", "ps-x", "prime-1x2"].includes(p.id)), (_, p) => p.type);
assert.deepEqual(
  picker.map((p) => [p.id, p.planKey, p.months, p.seats, p.priceAznCents, p.originalAznCents, p.stockKey]),
  [
    ["ps-e-1", "PS_PLUS", 1, 1, 1900, 2500, null],
    ["prime-1x2", "STREAMING", 1, 2, 1100, null, "PRIME_PAYLASIMLI_STANDART"],
  ],
);

console.log("homeGiftCards: OK");
