/**
 * CRM abunəlik qiymətləri — saf qaydalar (metadata.crmPrice, partner API forması, body validasiyası).
 * Səhv olsa ya kilid admin redaktəsində səssizcə itir, ya CRM-in yazdığı qiymət səhv paketə düşür,
 * ya da CRM müqaviləyə uyğun body göndərəndə 400 alır.
 *
 * İşə salmaq: npm run test:crmprice
 */
import assert from "node:assert/strict";
import {
  crmRenewalHintCents,
  isCrmPriceablePackage,
  isCrmPriced,
  isAdminPriceLocked,
  keepCrmPrice,
  lockedAdminPrice,
  readCrmPrice,
  waitsCrmPrice,
  withCrmActivation,
  availabilityState,
  decideAvailability,
  isCrmPaused,
  regularPriceCents,
  withRegularPrice,
} from "@/lib/crmSubscriptionPrice";
import {
  buildStorePackage,
  buildStoreServices,
  compareStorePackages,
  parseSubscriptionPricesBody,
  parseSubscriptionAvailabilityBody,
  parseSubscriptionPlanBody,
  type PackagePlatformRow,
} from "@/lib/crmSubscriptionPackages";

const crmPrice = { key: "NETFLIX_EVIMD:2:3", newAznCents: 3000, activeAznCents: 2500, syncedAt: "2026-11-29T10:00:00.000Z" };

// ─── metadata.crmPrice ──────────────────────────────────────────────────────
assert.deepEqual(readCrmPrice({ crmPrice }), crmPrice);
assert.equal(readCrmPrice({ crmPrice: { ...crmPrice, activeAznCents: null } })?.activeAznCents, null);
assert.equal(readCrmPrice({}), null);
assert.equal(readCrmPrice(null), null);
assert.equal(readCrmPrice({ crmPrice: { key: "x", newAznCents: 0 } }), null, "0 qiymət kilid deyil");
assert.equal(readCrmPrice({ crmPrice: "3000" }), null);
assert.equal(isCrmPriced({ service: "NETFLIX_EVIMD", crmPrice }), true);
assert.equal(isCrmPriced({ service: "NETFLIX_EVIMD" }), false);

// Admin metadata-nı sıfırdan qurur → kilid köhnədən qayıtmalıdır, qalan yeni sahələr toxunulmaz.
assert.deepEqual(keepCrmPrice({ service: "HBO_MAX", seats: 2 }, { service: "OLD", crmPrice }), {
  service: "HBO_MAX",
  seats: 2,
  crmPrice,
});
assert.deepEqual(keepCrmPrice({ a: 1 }, { b: 2 }), { a: 1 });
assert.deepEqual(keepCrmPrice({ a: 1 }, null), { a: 1 });

// ─── Əhatə: STREAMING + music PLATFORM, WORK/AI yox ─────────────────────────
assert.equal(isCrmPriceablePackage("STREAMING", { service: "HBO_MAX" }), true);
assert.equal(isCrmPriceablePackage("STREAMING", null), true);
assert.equal(isCrmPriceablePackage("PLATFORM", { category: "MUSIC", musicBrand: "SPOTIFY_PREMIUM" }), true);
assert.equal(isCrmPriceablePackage("PLATFORM", { musicBrand: "YOUTUBE_PREMIUM" }), true);
assert.equal(isCrmPriceablePackage("PLATFORM", { category: "WORK", planType: "CAREER" }), false);
assert.equal(isCrmPriceablePackage("PLATFORM", { category: "AI" }), false);
assert.equal(isCrmPriceablePackage("PLATFORM", { category: "WORK", musicBrand: "SPOTIFY" }), false);
assert.equal(isCrmPriceablePackage("PLATFORM", {}), false);
assert.equal(isCrmPriceablePackage("PS_PLUS", { durationMonths: 1 }), false);

// ─── Uzatma ipucu: yalnız Netflix / Spotify və yalnız ucuzdursa ─────────────
const netflix = (meta: Record<string, unknown>, price = 3000) => ({
  type: "STREAMING",
  priceAznCents: price,
  metadata: { service: "NETFLIX_EVIMD", ...meta },
});
assert.equal(crmRenewalHintCents(netflix({ crmPrice })), 2500);
assert.equal(crmRenewalHintCents(netflix({ crmPrice: { ...crmPrice, activeAznCents: null } })), null);
assert.equal(crmRenewalHintCents(netflix({ crmPrice: { ...crmPrice, activeAznCents: 3000 } })), null, "bərabər → ipucu yox");
assert.equal(crmRenewalHintCents(netflix({ crmPrice: { ...crmPrice, activeAznCents: 3500 } })), null, "baha → ipucu yox");
assert.equal(crmRenewalHintCents(netflix({})), null);
assert.equal(
  crmRenewalHintCents({ type: "STREAMING", priceAznCents: 3000, metadata: { service: "HBO_MAX_PAYLASIMLI_STANDART", crmPrice } }),
  null,
  "HBO Max — sayt sifarişi CRM-dən uzadılmır",
);
assert.equal(
  crmRenewalHintCents({
    type: "PLATFORM",
    priceAznCents: 3000,
    metadata: { category: "MUSIC", musicBrand: "SPOTIFY_PREMIUM", planTier: "INDIVIDUAL", crmPrice },
  }),
  2500,
);
assert.equal(
  crmRenewalHintCents({ type: "PLATFORM", priceAznCents: 3000, metadata: { category: "MUSIC", musicBrand: "YOUTUBE_PREMIUM", crmPrice } }),
  null,
);

// ─── GET /api/partner/subscription-packages forması ────────────────────────
const platforms = new Map<string, PackagePlatformRow>(
  [
    { code: "NETFLIX", label: "Netflix", parentCode: null, accessMode: null, tierName: "" },
    // Köhnə mühit: Netflix planının DB sütunları boşdur — resolvePlatformGroup koddan tanıyır.
    { code: "NETFLIX_EVIMD", label: "Netflix Evimdə", parentCode: null, accessMode: null, tierName: "" },
    { code: "NETFLIX_VVIP", label: "Netflix Hesab", parentCode: null, accessMode: null, tierName: "" },
    { code: "HBO_MAX", label: "HBO Max", parentCode: null, accessMode: null, tierName: "" },
    { code: "HBO_MAX_PAYLASIMLI_STANDART", label: "HBO Max Standart", parentCode: "HBO_MAX", accessMode: "SHARED", tierName: "Standart" },
    { code: "HBO_MAX_SEXSI_PREMIUM", label: "HBO Max Premium", parentCode: "HBO_MAX", accessMode: "PERSONAL", tierName: "Premium" },
    { code: "SPOTIFY_PREMIUM", label: "Spotify Premium", parentCode: null, accessMode: null, tierName: "" },
    { code: "YOUTUBE_PREMIUM", label: "YouTube Premium", parentCode: null, accessMode: null, tierName: "" },
  ].map((p) => [p.code, p]),
);
const row = (id: string, type: string, metadata: Record<string, unknown>, priceAznCents = 1500, isActive = true) => ({
  id,
  type,
  title: `Paket ${id}`,
  isActive,
  priceAznCents,
  metadata,
});

const cabinet = buildStorePackage(
  row("c1", "STREAMING", { service: "NETFLIX_EVIMD", durationMonths: 3, seats: 2, accessMode: "SHARED", groupCode: "NETFLIX", crmPrice }, 3000),
  platforms,
);
assert.deepEqual(cabinet, {
  id: "c1",
  type: "STREAMING",
  title: "Paket c1",
  isActive: true,
  priceAzn: 30,
  regularAzn: null,
  months: 3,
  seats: 2,
  planKey: "NETFLIX_EVIMD",
  planLabel: "Netflix · Otaq · Evimdə",
  groupCode: "NETFLIX",
  accessMode: "SHARED",
  variantSlug: null,
  planTier: null,
  sellable: true,
  availability: "on",
  crm: { key: crmPrice.key, newAzn: 30, activeAzn: 25, syncedAt: crmPrice.syncedAt },
});

// Metadata-da groupCode/accessMode yoxdur (köhnə paket) → resolvePlatformGroup Netflix kodunu tanıyır.
const account = buildStorePackage(row("a1", "STREAMING", { service: "NETFLIX_VVIP", variantSlug: "standart" }), platforms);
assert.equal(account.planLabel, "Netflix · Öz hesab · Standart");
assert.equal(account.groupCode, "NETFLIX");
assert.equal(account.accessMode, "PERSONAL");
assert.equal(account.variantSlug, "standart");
assert.equal(account.months, 1, "durationMonths yoxdursa 1");
assert.equal(account.seats, 1);
assert.equal(account.crm, null);

const hbo = buildStorePackage(
  row("h1", "STREAMING", { service: "HBO_MAX_PAYLASIMLI_STANDART", durationMonths: 1, accessMode: "SHARED", groupCode: "HBO_MAX" }, 900, false),
  platforms,
);
assert.equal(hbo.planLabel, "HBO Max · Paylaşımlı · Standart");
assert.equal(hbo.isActive, false, "aktiv olmayan paket də qayıdır");
assert.equal(hbo.sellable, false, "storeSellable bayrağı yoxdur");
assert.equal(
  buildStorePackage(row("h2", "STREAMING", { service: "HBO_MAX_SEXSI_PREMIUM", storeSellable: true }), platforms).planLabel,
  "HBO Max · Şəxsi · Premium",
);
assert.equal(buildStorePackage(row("h2", "STREAMING", { service: "HBO_MAX_SEXSI_PREMIUM", storeSellable: true }), platforms).sellable, true);
// Rejimsiz köhnə paket — qrup xidmətin özüdür.
const legacy = buildStorePackage(row("h3", "STREAMING", { service: "HBO_MAX" }), platforms);
assert.equal(legacy.planLabel, "HBO Max");
assert.equal(legacy.groupCode, "HBO_MAX");
assert.equal(legacy.accessMode, null);
// Platforması tapılmayan paket — ad başlıqdan.
assert.equal(buildStorePackage(row("x1", "STREAMING", {}), platforms).planLabel, "Paket x1");

const spotify = buildStorePackage(
  row("s1", "PLATFORM", { category: "MUSIC", musicBrand: "SPOTIFY_PREMIUM", planTier: "DUO", durationMonths: 1, seats: 4 }, 1200),
  platforms,
);
assert.equal(spotify.planKey, "SPOTIFY:DUO", "prod brendi SPOTIFY_PREMIUM → SPOTIFY");
assert.equal(spotify.planLabel, "Spotify · Duo");
assert.equal(spotify.groupCode, "SPOTIFY");
assert.equal(spotify.planTier, "DUO");
assert.equal(spotify.seats, 1, "PLATFORM həmişə 1 nəfər");
assert.equal(spotify.sellable, true);
const youtube = buildStorePackage(row("y1", "PLATFORM", { category: "MUSIC", musicBrand: "YOUTUBE_PREMIUM" }), platforms);
assert.equal(youtube.planKey, "YOUTUBE_PREMIUM:");
assert.equal(youtube.planLabel, "YouTube Premium");
assert.equal(youtube.planTier, null);
assert.equal(youtube.sellable, false);

// Sıra: STREAMING əvvəl.
const sorted = [spotify, hbo, cabinet].sort(compareStorePackages).map((p) => p.id);
assert.deepEqual(sorted, ["h1", "c1", "s1"]);

// ─── POST /api/partner/subscription-prices body ────────────────────────────
const ok = parseSubscriptionPricesBody({
  items: [
    { id: "c1", key: " NETFLIX_EVIMD:2:3 ", newAznCents: 3000, activeAznCents: 2500 },
    { id: "s1", key: "SPOTIFY:DUO:1", newAznCents: 1200, activeAznCents: null },
  ],
  release: ["h1"],
});
assert.ok(ok.ok);
if (ok.ok) {
  assert.equal(ok.items[0].key, "NETFLIX_EVIMD:2:3", "key trim olunur");
  assert.equal(ok.items[1].activeAznCents, null);
  assert.deepEqual(ok.release, ["h1"]);
}
const noRelease = parseSubscriptionPricesBody({ items: [{ id: "c1", key: "k", newAznCents: 1, activeAznCents: null }] });
assert.ok(noRelease.ok && noRelease.release.length === 0, "release ixtiyaridir");
assert.ok(parseSubscriptionPricesBody({ items: [] }).ok, "boş items — heç nə etmir");
assert.ok(parseSubscriptionPricesBody({ release: ["h1"] }).ok, "yalnız release");

const bad = (body: unknown, why: string) => assert.equal(parseSubscriptionPricesBody(body).ok, false, why);
bad(null, "body yoxdur");
bad([], "massiv body");
bad({ items: "x" }, "items massiv deyil");
bad({ items: [{ id: "c1", key: "k", newAznCents: 0, activeAznCents: null }] }, "0 qiymət");
bad({ items: [{ id: "c1", key: "k", newAznCents: 12.5, activeAznCents: null }] }, "kəsr qəpik");
bad({ items: [{ id: "c1", key: "k", newAznCents: "1200", activeAznCents: null }] }, "string qiymət");
bad({ items: [{ id: "c1", key: "k", newAznCents: 1200, activeAznCents: -1 }] }, "mənfi aktiv qiymət");
bad({ items: [{ id: "c1", key: "", newAznCents: 1200, activeAznCents: null }] }, "boş key");
bad({ items: [{ id: "c1", key: "k".repeat(201), newAznCents: 1200, activeAznCents: null }] }, "uzun key");
bad({ items: [{ id: 5, key: "k", newAznCents: 1200, activeAznCents: null }] }, "id string deyil");
bad(
  {
    items: [
      { id: "c1", key: "k", newAznCents: 1200, activeAznCents: null },
      { id: "c1", key: "k", newAznCents: 1300, activeAznCents: null },
    ],
  },
  "təkrar id",
);
bad({ items: [{ id: "c1", key: "k", newAznCents: 1200, activeAznCents: null }], release: ["c1"] }, "həm items, həm release");
bad({ items: [], release: "c1" }, "release massiv deyil");
bad(
  { items: Array.from({ length: 501 }, (_, i) => ({ id: `p${i}`, key: "k", newAznCents: 100, activeAznCents: null })) },
  "500-dən çox",
);
assert.ok(
  parseSubscriptionPricesBody({
    items: Array.from({ length: 500 }, (_, i) => ({ id: `p${i}`, key: "k", newAznCents: 100, activeAznCents: null })),
  }).ok,
  "düz 500 olar",
);

// ── Qiymət yalnız CRM-dən (2026-11-30): admin qiymət yaza bilmir, qiymətsiz paket aktiv ola bilmir ──
assert.equal(isAdminPriceLocked("STREAMING", {}), true, "bütün streaming paketləri kilidlidir");
assert.equal(isAdminPriceLocked("PLATFORM", { category: "MUSIC" }), true, "music kilidlidir");
assert.equal(isAdminPriceLocked("PLATFORM", { category: "WORK" }), false, "WORK (LinkedIn) admin-də qalır");
assert.deepEqual(lockedAdminPrice({ priceAznCents: 1200 }, true), { priceAznCents: 1200, isActive: true, waitForCrm: false });
assert.deepEqual(lockedAdminPrice({ priceAznCents: 1200 }, false), { priceAznCents: 1200, isActive: false, waitForCrm: false });
assert.deepEqual(lockedAdminPrice(null, true), { priceAznCents: 0, isActive: false, waitForCrm: true }, "yeni paket CRM-i gözləyir");
assert.deepEqual(lockedAdminPrice({ priceAznCents: 0 }, false), { priceAznCents: 0, isActive: false, waitForCrm: false });
assert.equal(waitsCrmPrice(withCrmActivation({ a: 1 }, true)), true);
assert.equal(waitsCrmPrice(withCrmActivation({ a: 1, crmActivateOnPrice: true }, false)), false);

// ── Satışı CRM-dən aç / bağla (2026-12): pause yalnız satışdakını bağlayır, resume yalnız onu açır ──
{
  const now = new Date("2026-12-22T10:00:00.000Z");
  const on = { isActive: true, priceAznCents: 1200, metadata: { service: "X", crmPrice } };
  const off = { isActive: false, priceAznCents: 1200, metadata: { service: "X" } };
  const waiting = { isActive: false, priceAznCents: 0, metadata: { crmActivateOnPrice: true } };

  const paused = decideAvailability(on, "pause", now);
  assert.equal(paused.isActive, false);
  assert.equal(paused.changed, true);
  assert.equal(paused.state, "paused");
  assert.deepEqual(paused.metadata.crmPaused, { at: now.toISOString(), waiting: false });
  assert.deepEqual(paused.metadata.crmPrice, crmPrice, "pause CRM qiymətinə toxunmur");

  // Bağlı paket dayandırılmır — resume onu açmasın (qəsdən bağlanmış müddət / köhnə dublikat)
  const offPaused = decideAvailability(off, "pause", now);
  assert.equal(offPaused.changed, false);
  assert.equal(isCrmPaused(offPaused.metadata), false);
  assert.equal(decideAvailability(off, "resume", now).changed, false, "bayraqsız paket resume ilə açılmır");

  // Dayandırılan geri açılır, bayraq silinir; təkrar pause dəyişiklik deyil (tarix yenilənmir)
  const back = decideAvailability({ ...on, isActive: false, metadata: paused.metadata }, "resume", now);
  assert.equal(back.isActive, true);
  assert.equal(back.state, "on");
  assert.equal(isCrmPaused(back.metadata), false);
  assert.equal(decideAvailability({ ...on, isActive: false, metadata: paused.metadata }, "pause", now).changed, false);

  // CRM qiymətini gözləyən paket: pause gözləməni dayandırır, resume gözləməyə qaytarır (qiymətsiz aktiv olmur)
  const waitPaused = decideAvailability(waiting, "pause", now);
  assert.equal(waitPaused.isActive, false);
  assert.equal(waitsCrmPrice(waitPaused.metadata), false, "dayandırılmış paket CRM qiyməti gələndə özü açılmasın");
  const waitBack = decideAvailability({ ...waiting, metadata: waitPaused.metadata }, "resume", now);
  assert.equal(waitBack.isActive, false);
  assert.equal(waitBack.state, "waiting");

  // on / off — tək paket; qiymətsiz paket "on" ilə aktiv olmur
  assert.deepEqual(
    { a: decideAvailability(off, "on").isActive, s: decideAvailability(off, "on").state },
    { a: true, s: "on" },
  );
  const noPrice = decideAvailability({ isActive: false, priceAznCents: 0, metadata: {} }, "on");
  assert.equal(noPrice.isActive, false);
  assert.equal(noPrice.state, "waiting");
  const closed = decideAvailability({ ...on, metadata: { ...on.metadata, crmPaused: { at: "x" } } }, "off");
  assert.equal(closed.isActive, false);
  assert.equal(isCrmPaused(closed.metadata), false, "off əl qərarıdır — resume onu açmasın");
  assert.equal(decideAvailability(on, "on").changed, false);

  // Store admin dayandırılmış paketi özü açıb → resume yalnız bayrağı silir
  const adminOpened = decideAvailability({ ...on, metadata: paused.metadata }, "resume", now);
  assert.equal(adminOpened.isActive, true);
  assert.equal(adminOpened.changed, true);
  assert.equal(isCrmPaused(adminOpened.metadata), false);

  // Store admin açıb, köhnə bayraq qalıb → CRM yenidən dayandıra bilir (əvvəl «Dayandır» heç nə etmirdi)
  const rePaused = decideAvailability({ ...on, metadata: paused.metadata }, "pause", now);
  assert.equal(rePaused.isActive, false);
  assert.equal(rePaused.state, "paused");

  assert.equal(availabilityState(on), "on");
  assert.equal(availabilityState(off), "off");
  assert.equal(availabilityState(waiting), "waiting");
  assert.equal(availabilityState({ isActive: false, metadata: paused.metadata }), "paused");

  assert.ok(parseSubscriptionAvailabilityBody({ items: [{ id: "a", action: "pause" }] }).ok);
  assert.ok(parseSubscriptionAvailabilityBody({ items: [] }).ok);
  assert.equal(parseSubscriptionAvailabilityBody({ items: [{ id: "a", action: "delete" }] }).ok, false);
  assert.equal(parseSubscriptionAvailabilityBody({ items: [{ id: "a", action: "on" }, { id: "a", action: "off" }] }).ok, false);
  assert.equal(parseSubscriptionAvailabilityBody({ items: "a" }).ok, false);
  assert.equal(parseSubscriptionAvailabilityBody(null).ok, false);
}

// ── Kampaniya: üstündən xətlənən adi qiymət (2026-12) ──
{
  assert.equal(regularPriceCents({ originalPriceAznCents: 900 }, 690), 900);
  assert.equal(regularPriceCents({ originalPriceAznCents: 690 }, 690), null, "bərabər → endirim deyil");
  assert.equal(regularPriceCents({}, 690), null);
  assert.deepEqual(withRegularPrice({ a: 1 }, 900, 690), { a: 1, originalPriceAznCents: 900 });
  assert.deepEqual(withRegularPrice({ a: 1, originalPriceAznCents: 900 }, null, 900), { a: 1 }, "kampaniya bitib → silinir");
  assert.deepEqual(withRegularPrice({ originalPriceAznCents: 900 }, 500, 690), {}, "satışdan ucuz adi qiymət yazılmır");
  assert.deepEqual(
    withRegularPrice({ originalPriceAznCents: 900 }, undefined, 690),
    { originalPriceAznCents: 900 },
    "köhnə CRM sahəni göndərmir → toxunulmur",
  );

  const item = { id: "a", key: "k", newAznCents: 690, activeAznCents: null };
  const parse = (x: object) => {
    const r = parseSubscriptionPricesBody({ items: [{ ...item, ...x }] });
    return r.ok ? r.items[0] : null;
  };
  assert.equal(parse({ regularAznCents: 900 })?.regularAznCents, 900);
  assert.equal(parse({ regularAznCents: null })?.regularAznCents, null);
  assert.equal("regularAznCents" in parse({})!, false, "göndərilməyib → sahə yoxdur");
  assert.equal(parse({ regularAznCents: 9.5 }), null);

  const sale = buildStorePackage(
    row("s1", "STREAMING", { service: "HBO_MAX_PAYLASIMLI_STANDART", originalPriceAznCents: 900 }, 690),
    platforms,
  );
  assert.equal(sale.regularAzn, 9);
}

// ── Xidmətlər siyahısı: planlar üst xidmətə yığılır, plansız köhnə paketlər sayılır ──
{
  const rows = Array.from(platforms.values()).map((p) => ({
    ...p,
    category: p.code === "SPOTIFY_PREMIUM" || p.code === "YOUTUBE_PREMIUM" ? "MUSIC" : "STREAMING",
    isActive: true,
    storeSellable: p.code === "HBO_MAX",
    featuresText: "",
  }));
  const legacy = buildStorePackage(row("l1", "STREAMING", { service: "HBO_MAX", durationMonths: 1 }), platforms);
  const services = buildStoreServices(rows, [legacy, hbo, cabinet]);
  assert.deepEqual(services.map((s) => s.code), ["HBO_MAX", "NETFLIX"], "music və planlar üst xidmət deyil");
  const h = services[0];
  assert.deepEqual(h.plans.map((p) => p.name).sort(), ["Premium", "Standart"]);
  assert.equal(h.legacyPackages, 1);
  assert.equal(h.sellable, true);
  assert.equal(services[1].locked, true);
  assert.equal(services[1].sellable, true, "Netflix bayraqsız da satılır");
}

// ── POST /api/partner/subscription-plans body ──
{
  const good = parseSubscriptionPlanBody({
    serviceCode: "hbo_max",
    name: "  Reklamlı ",
    cells: [{ months: 1, seats: 1, on: true }, { months: 3, seats: 2, on: false }],
    openService: true,
    legacyName: "Standart",
  });
  assert.ok(good.ok);
  if (good.ok) {
    assert.equal(good.plan.serviceCode, "HBO_MAX");
    assert.equal(good.plan.name, "Reklamlı");
    assert.equal(good.plan.mode, "SHARED");
    assert.equal(good.plan.features, undefined, "göndərilməyib → toxunulmur");
    assert.equal(good.plan.cells.length, 2);
  }
  const bad = (body: unknown, why: string) => assert.equal(parseSubscriptionPlanBody(body).ok, false, why);
  bad(null, "boş");
  bad({ name: "X" }, "xidmət yoxdur");
  bad({ serviceCode: "HBO_MAX" }, "ad yoxdur");
  bad({ serviceCode: "HBO_MAX", name: "X", cells: [{ months: 4, seats: 1, on: true }] }, "müddət 4 ay olmaz");
  bad({ serviceCode: "HBO_MAX", name: "X", cells: [{ months: 1, seats: 3, on: true }] }, "3 nəfər olmaz");
  bad({ serviceCode: "HBO_MAX", name: "X", cells: [{ months: 1, seats: 1 }] }, "on yoxdur");
  bad({ serviceCode: "HBO_MAX", name: "X", mode: "PERSONAL", cells: [{ months: 1, seats: 2, on: true }] }, "şəxsi 2 nəfər");
  bad({ serviceCode: "H", name: "X", cells: [{ months: 1, on: true }, { months: 1, on: false }] }, "təkrar xana");
  assert.ok(parseSubscriptionPlanBody({ planKey: "HBO_MAX_PAYLASIMLI_X", cells: [] }).ok, "redaktədə ad vacib deyil");
  assert.equal((parseSubscriptionAvailabilityBody({ items: [], openService: true }) as { openService: boolean }).openService, true);
  assert.equal((parseSubscriptionAvailabilityBody({ items: [] }) as { openService: boolean }).openService, false);
}

console.log("crmSubscriptionPrice: OK");
