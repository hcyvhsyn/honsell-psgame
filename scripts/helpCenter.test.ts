import assert from "node:assert/strict";
import {
  articleMatches,
  deviceOptions,
  foldSearch,
  groupArticles,
  hasOwnArticles,
  helpHref,
  helpServiceOf,
  helpServiceOfBrand,
  helpSupportMessage,
  isDirectVideo,
  netflixCodeRequestMessage,
  parseHelpQuery,
  parseSteps,
  searchArticles,
  slugifyHelp,
  youTubeId,
  type HelpArticleView,
} from "../lib/help/shared";
import { DEFAULT_HELP_ARTICLES } from "../lib/help/defaults";

const art = (p: Partial<HelpArticleView> & Pick<HelpArticleView, "slug" | "service">): HelpArticleView => ({
  devices: [],
  kinds: [],
  category: "OTHER",
  title: p.slug,
  screenText: null,
  screenshotUrl: null,
  videoUrl: null,
  videoPosterUrl: null,
  steps: ["addım"],
  action: null,
  needsSupport: false,
  ...p,
});

const tvCode = art({
  slug: "nf-tv",
  service: "netflix",
  devices: ["TV"],
  kinds: ["SLOT"],
  category: "CODE",
  title: "TV «Netflix Evi» deyir, kod istəyir",
  screenText: "Your TV isn't part of the Netflix Household · Netflix Hanesi",
});
const nfPass = art({ slug: "nf-pass", service: "netflix", category: "LOGIN", title: "Şifrə yanlışdır" });
const nfOwn = art({ slug: "nf-ni", service: "netflix", kinds: ["NI"], devices: ["PHONE"], category: "LOGIN", title: "Öz hesab" });
const pay = art({ slug: "pay", service: "general", category: "SUBSCRIPTION", title: "Ödəniş keçdi, uzanmadı" });
const ps = art({ slug: "ps", service: "playstation", devices: ["CONSOLE"], title: "PS Plus oyunları açılmır" });
const all = [tvCode, nfPass, nfOwn, pay, ps];

// Xidmət başlıqdan ("premium" ≠ "prime"), brend → xidmət
{
  assert.equal(helpServiceOf("Netflix Evimdə · VIP"), "netflix");
  assert.equal(helpServiceOf("YouTube Premium Family"), "youtube");
  assert.equal(helpServiceOf("Spotify Premium Family"), "spotify");
  assert.equal(helpServiceOf("Amazon Prime Video"), "prime");
  assert.equal(helpServiceOf("PS Plus Extra", "ps"), "playstation");
  assert.equal(helpServiceOf("LinkedIn Premium", "linkedin"), "general");
  assert.equal(helpServiceOfBrand("hbo"), "hbo");
  assert.equal(helpServiceOfBrand("linkedin"), "general");
}

// Uyğunluq: cihaz / növ boşdursa hamısına; general hər xidmətdə
{
  assert.ok(articleMatches(tvCode, { service: "netflix", device: "TV", kind: "SLOT" }));
  assert.ok(!articleMatches(tvCode, { service: "netflix", device: "PHONE" }));
  assert.ok(!articleMatches(tvCode, { service: "netflix", kind: "NI" }));
  assert.ok(articleMatches(nfPass, { service: "netflix", device: "PHONE", kind: "NI" }));
  assert.ok(articleMatches(pay, { service: "spotify", device: "TV" }));
  assert.ok(!articleMatches(ps, { service: "netflix" }));
  assert.ok(hasOwnArticles(all, "netflix", "SLOT"));
  assert.ok(!hasOwnArticles(all, "spotify"), "general məqalə xidmətin öz məqaləsi sayılmır");
}

// Cihaz seçimi: cihazsız məqalə xidmətin standart cihazlarını açır; konsol xidmətində konsol birinci
{
  assert.deepEqual(deviceOptions([tvCode], "netflix"), ["TV"]);
  assert.deepEqual(deviceOptions(all, "netflix", "SLOT"), ["TV", "PHONE", "COMPUTER", "TABLET"]);
  assert.deepEqual(deviceOptions([ps], "playstation"), ["CONSOLE"]);
  assert.deepEqual(deviceOptions(all, "spotify"), []);
}

// Qruplaşma: kateqoriya sırası (CODE → LOGIN …), general-lar sonda; TV-də telefon məqaləsi yoxdur
{
  const g = groupArticles(all, { service: "netflix", device: "TV", kind: "SLOT" });
  assert.deepEqual(g.map((x) => x.category), ["CODE", "LOGIN", "SUBSCRIPTION"]);
  assert.deepEqual(g.flatMap((x) => x.items.map((a) => a.slug)), ["nf-tv", "nf-pass", "pay"]);
  const gen = groupArticles(all, { service: "general" });
  assert.deepEqual(gen.flatMap((x) => x.items.map((a) => a.slug)), ["pay"], "general siyahısında təkrar yoxdur");
}

// Axtarış: diakritika və hərf fərqi sayılmır, ekran yazısı ilə tapılır, başlıq yuxarıda
{
  assert.equal(foldSearch("ŞİFRƏ yanlışdır!"), "sifre yanlisdir");
  assert.deepEqual(searchArticles(all, "household").map((a) => a.slug), ["nf-tv"]);
  assert.deepEqual(searchArticles(all, "sifre").map((a) => a.slug), ["nf-pass"]);
  assert.deepEqual(searchArticles(all, "netflix kod").map((a) => a.slug), ["nf-tv"]);
  assert.deepEqual(searchArticles(all, "a"), [], "1 hərflik sorğu axtarılmır");
  assert.deepEqual(searchArticles(all, "spotify xyz"), []);
}

// Video linki
{
  assert.equal(youTubeId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10"), "dQw4w9WgXcQ");
  assert.equal(youTubeId("https://youtube.com/shorts/abcDEF12345"), "abcDEF12345");
  assert.equal(youTubeId("https://m.youtube.com/embed/abcDEF12345"), "abcDEF12345");
  assert.equal(youTubeId("https://honsell.site/cdn/help/1.mp4"), null);
  assert.equal(youTubeId("not a url"), null);
  assert.ok(isDirectVideo("https://honsell.site/cdn/help/1.mp4"));
  assert.ok(isDirectVideo("/cdn/help/1.mp4"));
  assert.ok(!isDirectVideo("https://youtu.be/dQw4w9WgXcQ"));
  assert.ok(!isDirectVideo("javascript:alert(1)"));
  assert.ok(!isDirectVideo("https://example.com/page"), "video faylı olmayan link");
  assert.ok(isDirectVideo("https://honsell.site/cdn/help/1.webm?v=2"));
}

// Admin formu: addımlar, slug
{
  assert.deepEqual(parseSteps("1. Birinci\n\n- İkinci\n 3) Üçüncü \n• dörd"), ["Birinci", "İkinci", "Üçüncü", "dörd"]);
  assert.equal(parseSteps(Array.from({ length: 20 }, (_, i) => `s${i}`).join("\n")).length, 12);
  assert.equal(slugifyHelp("TV «Netflix Evi» deyir, kod istəyir"), "tv-netflix-evi-deyir-kod-isteyir");
}

// URL vəziyyəti: yanlış dəyərlər atılır, gediş-qayıdış
{
  const q = parseHelpQuery((k) => ({ xidmet: "netflix", cihaz: "tv", problem: "nf-tv", ref: "slot:abc_1" })[k] ?? null);
  assert.deepEqual(q, { service: "netflix", device: "TV", allDevices: false, problem: "nf-tv", ref: "slot:abc_1" });
  assert.equal(helpHref(q), "/profile/komek?ref=slot%3Aabc_1&xidmet=netflix&cihaz=tv&problem=nf-tv");
  const bad = parseHelpQuery((k) => ({ xidmet: "x", cihaz: "fridge", problem: "../x", ref: "<script>" })[k] ?? null);
  assert.deepEqual(bad, { service: null, device: null, allDevices: false, problem: null, ref: null });
  const any = parseHelpQuery((k) => ({ xidmet: "spotify", cihaz: "hamisi" })[k] ?? null);
  assert.equal(any.allDevices, true);
  assert.equal(helpHref(any), "/profile/komek?xidmet=spotify&cihaz=hamisi");
  assert.equal(helpHref({}), "/profile/komek");
}

// WhatsApp mesajı: kontekst hamısı var, şifrə yoxdur
{
  const m = helpSupportMessage({
    subscription: { title: "Netflix Evimdə", account: "a@b.c · profil Kabinet 3", endDate: "20.12.2026" },
    service: "netflix",
    device: "TV",
    problem: "TV kod istəyir",
    tried: true,
  });
  assert.match(m, /Abunəlik: Netflix Evimdə/);
  assert.match(m, /Hesab: a@b\.c · profil Kabinet 3/);
  assert.match(m, /Cihaz: Televizor/);
  assert.match(m, /Problem: TV kod istəyir/);
  assert.match(m, /addımları etdim, alınmadı/);
  assert.doesNotMatch(m, /Xidmət:/, "abunəlik varsa xidmət ayrıca yazılmır");
  const bare = helpSupportMessage({ service: "spotify" });
  assert.match(bare, /Xidmət: Spotify/);
  assert.ok(bare.endsWith("Problem: "));
}

// Poçtu qoşulmayan Netflix otağı: adminə hazır mesaj (otaq + cihaz, şifrə yox)
{
  const m = netflixCodeRequestMessage({ title: "Netflix Evimdə", account: "a@b.c · profil Kabinet 3", device: "TV" });
  assert.match(m, /Netflix kod istəyir/);
  assert.match(m, /Abunəlik: Netflix Evimdə/);
  assert.match(m, /Hesab: a@b\.c · profil Kabinet 3/);
  assert.match(m, /Cihaz: Televizor/);
  assert.doesNotMatch(netflixCodeRequestMessage({ title: "Netflix" }), /Cihaz:|Hesab:/);
}

// Hazır qaralamalar: slug-lar unikal və etibarlı, xidmət/cihaz/kateqoriya/qısayol düzgün, addımlar var
{
  const slugs = new Set<string>();
  for (const a of DEFAULT_HELP_ARTICLES) {
    assert.ok(/^[a-z0-9-]{1,80}$/.test(a.slug), a.slug);
    assert.ok(!slugs.has(a.slug), `təkrar slug ${a.slug}`);
    slugs.add(a.slug);
    assert.ok(a.steps.length > 0 && a.steps.length <= 12, a.slug);
    assert.ok(parseHelpQuery((k) => (k === "problem" ? a.slug : k === "xidmet" ? a.service : null)).problem === a.slug);
  }
  // Netflix TV qaralaması "Netflix Evini yenilə"-yə basmamağı deyir (CRM: bütün hesaba təsir edir)
  assert.ok(DEFAULT_HELP_ARTICLES.find((a) => a.slug === "netflix-tv-ev-kodu")!.steps.some((s) => /BASMA/.test(s)));
}

console.log("helpCenter: OK");
