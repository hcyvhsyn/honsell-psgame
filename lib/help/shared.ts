/**
 * Problem həlli bələdçisi (Profil → Kömək, 2026-12) — saf, client-safe qaydalar. Test: `npm run test:help`.
 *
 * Axın: xidmət → cihaz → "ekranda nə görürsən?" → video + addımlar → "həll olundu?" → olmadısa hazır mətnli
 * WhatsApp. Vəziyyət URL-dədir (`?xidmet=&cihaz=&problem=&ref=`) — geri düyməsi işləyir və operator müştəriyə
 * konkret həllin linkini göndərə bilir (`/profile/komek?problem=<slug>`).
 */

export type HelpService = "netflix" | "spotify" | "youtube" | "prime" | "hbo" | "playstation" | "ea" | "general";
export type HelpDevice = "PHONE" | "TV" | "COMPUTER" | "TABLET" | "CONSOLE";
export type HelpCategory = "LOGIN" | "CODE" | "PROFILE" | "PLAYBACK" | "SUBSCRIPTION" | "OTHER";
export type HelpAction = "NETFLIX_CODE" | "CREDENTIALS" | "RENEW";

export const HELP_SERVICES: { key: HelpService; label: string }[] = [
  { key: "netflix", label: "Netflix" },
  { key: "spotify", label: "Spotify" },
  { key: "youtube", label: "YouTube Premium" },
  { key: "prime", label: "Prime Video" },
  { key: "hbo", label: "HBO Max" },
  { key: "playstation", label: "PlayStation / PS Plus" },
  { key: "ea", label: "EA Play" },
  { key: "general", label: "Ödəniş və hesab" },
];

export const HELP_DEVICES: { key: HelpDevice; label: string; hint: string }[] = [
  { key: "PHONE", label: "Telefon", hint: "iPhone, Android" },
  { key: "TV", label: "Televizor", hint: "Smart TV, TV qutusu" },
  { key: "COMPUTER", label: "Kompüter", hint: "Brauzer, Windows, Mac" },
  { key: "TABLET", label: "Planşet", hint: "iPad, Android" },
  { key: "CONSOLE", label: "PlayStation", hint: "PS4, PS5" },
];

export const HELP_CATEGORIES: { key: HelpCategory; label: string }[] = [
  { key: "CODE", label: "Kod / cihaz təsdiqi" },
  { key: "LOGIN", label: "Giriş və şifrə" },
  { key: "PROFILE", label: "Profil və PIN" },
  { key: "PLAYBACK", label: "İzləmə / dinləmə" },
  { key: "SUBSCRIPTION", label: "Abunəlik və ödəniş" },
  { key: "OTHER", label: "Digər" },
];

export const HELP_ACTIONS: { key: HelpAction; label: string }[] = [
  { key: "NETFLIX_CODE", label: "Netflix kodu bloku (Netflix otağı)" },
  { key: "CREDENTIALS", label: "«Giriş məlumatlarına bax» düyməsi" },
  { key: "RENEW", label: "«Abunəliyi uzat» düyməsi" },
];

/** CRM abunəlik növləri — admin məqaləni növə bağlaya bilər (boş = hamısı). */
export const HELP_KINDS: { key: string; label: string }[] = [
  { key: "SLOT", label: "Bizim hesabda otaq (Netflix kabineti…)" },
  { key: "FAMILY", label: "Family üzvü (Spotify / YouTube)" },
  { key: "SI", label: "Spotify Individual (öz hesab)" },
  { key: "NI", label: "Netflix öz hesab" },
  { key: "PS", label: "PS Plus" },
];

/** Cihaz seçimi göstərilməyəndə (məqalənin cihaz siyahısı boşdur) xidmətə görə standart cihazlar. */
const DEFAULT_DEVICES: Record<HelpService, HelpDevice[]> = {
  netflix: ["TV", "PHONE", "COMPUTER", "TABLET"],
  spotify: ["PHONE", "COMPUTER", "TV", "TABLET"],
  youtube: ["PHONE", "TV", "COMPUTER", "TABLET"],
  prime: ["TV", "PHONE", "COMPUTER", "TABLET"],
  hbo: ["TV", "PHONE", "COMPUTER", "TABLET"],
  playstation: ["CONSOLE", "PHONE"],
  ea: ["CONSOLE", "COMPUTER"],
  general: ["PHONE", "COMPUTER"],
};

export type HelpArticleView = {
  slug: string;
  service: HelpService;
  devices: HelpDevice[];
  kinds: string[];
  category: HelpCategory;
  title: string;
  screenText: string | null;
  screenshotUrl: string | null;
  videoUrl: string | null;
  videoPosterUrl: string | null;
  steps: string[];
  action: HelpAction | null;
  needsSupport: boolean;
};

const SERVICE_KEYS = new Set<string>(HELP_SERVICES.map((s) => s.key));
const DEVICE_KEYS = new Set<string>(HELP_DEVICES.map((d) => d.key));
const CATEGORY_KEYS = new Set<string>(HELP_CATEGORIES.map((c) => c.key));
const ACTION_KEYS = new Set<string>(HELP_ACTIONS.map((a) => a.key));
const KIND_KEYS = new Set<string>(HELP_KINDS.map((k) => k.key));

export const isHelpService = (v: unknown): v is HelpService => typeof v === "string" && SERVICE_KEYS.has(v);
export const isHelpDevice = (v: unknown): v is HelpDevice => typeof v === "string" && DEVICE_KEYS.has(v);
export const isHelpCategory = (v: unknown): v is HelpCategory => typeof v === "string" && CATEGORY_KEYS.has(v);
export const isHelpAction = (v: unknown): v is HelpAction => typeof v === "string" && ACTION_KEYS.has(v);
export const isHelpKind = (v: unknown): v is string => typeof v === "string" && KIND_KEYS.has(v);

export function serviceLabel(s: HelpService): string {
  return HELP_SERVICES.find((x) => x.key === s)?.label ?? s;
}

export function deviceLabel(d: HelpDevice): string {
  return HELP_DEVICES.find((x) => x.key === d)?.label ?? d;
}

/**
 * Abunəlik başlığından xidmət (`subBrandOf` ilə eyni qayda; "premium" ≠ "prime"). LinkedIn / AI kimi bələdçisi
 * olmayan xidmətlər `general`-a düşür.
 */
export function helpServiceOf(title: string, category?: string | null): HelpService {
  const t = title.toLowerCase();
  if (t.includes("netflix")) return "netflix";
  if (t.includes("spotify")) return "spotify";
  if (t.includes("youtube")) return "youtube";
  if (/\bprime\b|amazon/.test(t)) return "prime";
  if (t.includes("hbo")) return "hbo";
  if (t.includes("ea play")) return "ea";
  if (category === "ps" || t.includes("ps plus") || t.includes("playstation")) return "playstation";
  return "general";
}

/** Kart brendindən (`SubBrand`) xidmət — bələdçisi olmayan brend (linkedin, ai, streaming) `general`. */
export function helpServiceOfBrand(brand: string): HelpService {
  return isHelpService(brand) ? brand : "general";
}

/**
 * Məqalə bu kontekstə uyğundur? `general` məqalələr (ödəniş, sayt) hər xidmətin siyahısının sonunda çıxır.
 * Cihaz / növ siyahısı boşdursa — hamısına aiddir.
 */
export function articleMatches(
  a: Pick<HelpArticleView, "service" | "devices" | "kinds">,
  ctx: { service?: HelpService | null; device?: HelpDevice | null; kind?: string | null },
): boolean {
  if (ctx.service && a.service !== ctx.service && a.service !== "general") return false;
  if (ctx.device && a.devices.length > 0 && !a.devices.includes(ctx.device)) return false;
  if (ctx.kind && a.kinds.length > 0 && !a.kinds.includes(ctx.kind)) return false;
  return true;
}

/** Xidmətin öz məqalələri var? (general-lar sayılmır — onsuz cihaz addımı mənasızdır) */
export function hasOwnArticles(articles: HelpArticleView[], service: HelpService, kind?: string | null): boolean {
  return articles.some((a) => a.service === service && articleMatches(a, { service, kind }));
}

/**
 * Cihaz addımında göstəriləcək cihazlar: xidmətin məqalələrində adı çəkilənlər; cihazsız (hamısına aid) məqalə
 * varsa xidmətin standart cihazları da. Sıra `HELP_DEVICES` sırasıdır, yalnız konsol xidmətlərində konsol əvvəldə.
 */
export function deviceOptions(articles: HelpArticleView[], service: HelpService, kind?: string | null): HelpDevice[] {
  const own = articles.filter((a) => a.service === service && articleMatches(a, { service, kind }));
  const set = new Set<HelpDevice>();
  for (const a of own) {
    if (a.devices.length === 0) DEFAULT_DEVICES[service].forEach((d) => set.add(d));
    else a.devices.forEach((d) => set.add(d));
  }
  const order = DEFAULT_DEVICES[service].concat(HELP_DEVICES.map((d) => d.key));
  return [...new Set(order)].filter((d) => set.has(d));
}

/** Siyahı: xidmətin öz məqalələri kateqoriya sırası ilə, sonra general-lar. */
export function groupArticles(
  articles: HelpArticleView[],
  ctx: { service: HelpService; device?: HelpDevice | null; kind?: string | null },
): { category: HelpCategory; label: string; items: HelpArticleView[] }[] {
  const list = articles.filter((a) => articleMatches(a, ctx));
  const own = list.filter((a) => a.service === ctx.service);
  const general = ctx.service === "general" ? [] : list.filter((a) => a.service === "general");
  const groups: { category: HelpCategory; label: string; items: HelpArticleView[] }[] = [];
  for (const c of HELP_CATEGORIES) {
    const items = own.filter((a) => a.category === c.key);
    if (items.length > 0) groups.push({ category: c.key, label: c.label, items });
  }
  if (general.length > 0) groups.push({ category: "SUBSCRIPTION", label: "Ödəniş və hesab", items: general });
  return groups;
}

// ── Axtarış ──────────────────────────────────────────────────────────────────────────────────────────────
// Müştəri ekrandakı yazını istənilən dildə yazır ("household", "hane", "kod istəyir") — hərf fərqi və
// diakritika sayılmır (ə→e, ı→i, ş→s …).

const FOLD: Record<string, string> = { ə: "e", ı: "i", ö: "o", ü: "u", ş: "s", ç: "c", ğ: "g" };

export function foldSearch(s: string): string {
  return s
    .toLocaleLowerCase("az")
    .replace(/[əıöüşçğ]/g, (ch) => FOLD[ch] ?? ch)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9а-яё]+/g, " ")
    .trim();
}

/** Bütün sözlər məqalədə olmalıdır; başlıqda tapılan yuxarıda. Boş sorğu → boş nəticə. */
export function searchArticles(articles: HelpArticleView[], query: string, limit = 12): HelpArticleView[] {
  const words = foldSearch(query).split(" ").filter((w) => w.length >= 2);
  if (words.length === 0) return [];
  const scored: { a: HelpArticleView; score: number }[] = [];
  for (const a of articles) {
    const title = foldSearch(a.title);
    const screen = foldSearch(a.screenText ?? "");
    const rest = foldSearch(`${serviceLabel(a.service)} ${a.steps.join(" ")}`);
    let score = 0;
    let all = true;
    for (const w of words) {
      if (title.includes(w)) score += 3;
      else if (screen.includes(w)) score += 2;
      else if (rest.includes(w)) score += 1;
      else {
        all = false;
        break;
      }
    }
    if (all) scored.push({ a, score });
  }
  return scored.sort((x, y) => y.score - x.score).slice(0, limit).map((x) => x.a);
}

// ── Video ────────────────────────────────────────────────────────────────────────────────────────────────

/** YouTube video id-si (watch?v=, youtu.be/, /shorts/, /embed/, /live/) — YouTube linki deyilsə null. */
export function youTubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const ok = (id: string | null | undefined) => (id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null);
  if (host === "youtu.be") return ok(u.pathname.split("/")[1]);
  if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "music.youtube.com") {
    if (u.pathname === "/watch") return ok(u.searchParams.get("v"));
    const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/);
    return ok(m?.[1]);
  }
  return null;
}

/**
 * Saytda oynadılan video FAYLI (R2 / CDN — yükləmə `help/<ts>-<rand>.mp4` yaradır). Uzantı tələb olunur:
 * ixtiyari səhifə linki `<video>`-da sınıq pleyer kimi görünərdi.
 */
export function isDirectVideo(url: string | null | undefined): boolean {
  if (!url || youTubeId(url)) return false;
  if (!/^https?:\/\//i.test(url) && !url.startsWith("/cdn/")) return false;
  return /\.(mp4|webm|m4v)(?:$|[?#])/i.test(url);
}

// ── Admin formu ──────────────────────────────────────────────────────────────────────────────────────────

/** Mətn sahəsindən addımlar: hər sətir bir addım, əvvəldəki "1." / "-" / "•" atılır, boşlar silinir (ən çox 12). */
export function parseSteps(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:\d+\s*[.)]|[-•*])\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 12);
}

export function slugifyHelp(title: string): string {
  return foldSearch(title).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
}

// ── "Həll olunmadı → bizə yaz" ───────────────────────────────────────────────────────────────────────────
// Operator "hansı abunəlik, hansı cihaz, nə yazır" soruşmasın: hamısı mesajda gəlir. Şifrə HEÇ VAXT yazılmır.

export function helpSupportMessage(p: {
  subscription?: { title: string; account?: string | null; endDate?: string | null } | null;
  service?: HelpService | null;
  device?: HelpDevice | null;
  problem?: string | null;
  /** Müştəri videoya baxıb addımları edib, alınmayıb */
  tried?: boolean;
}): string {
  const lines = ["Salam! Problemimi saytda həll edə bilmədim."];
  if (p.subscription) {
    lines.push(`Abunəlik: ${p.subscription.title}`);
    if (p.subscription.account) lines.push(`Hesab: ${p.subscription.account}`);
    if (p.subscription.endDate) lines.push(`Bitmə tarixi: ${p.subscription.endDate}`);
  } else if (p.service) {
    lines.push(`Xidmət: ${serviceLabel(p.service)}`);
  }
  if (p.device) lines.push(`Cihaz: ${deviceLabel(p.device)}`);
  if (p.problem) lines.push(`Problem: ${p.problem}`);
  if (p.tried) lines.push("Saytdakı addımları etdim, alınmadı.");
  lines.push(p.problem ? "Əlavə: " : "Problem: ");
  return lines.join("\n");
}

/**
 * Netflix kodu sayta avtomatik gəlməyən otaq (CRM `netflixCodes: "manual"` — hesabın poçtu sistemə qoşulmayıb):
 * müştəri kodu adminə yazıb alır. Mesajda otaq və cihaz var ki, operator hansı hesabın poçtuna baxacağını bilsin.
 */
export function netflixCodeRequestMessage(p: {
  title: string;
  account?: string | null;
  device?: HelpDevice | null;
}): string {
  return [
    "Salam! Netflix kod istəyir, kod saytda görünmür.",
    `Abunəlik: ${p.title}`,
    p.account ? `Hesab: ${p.account}` : null,
    p.device ? `Cihaz: ${deviceLabel(p.device)}` : null,
    "Kodu göndərə bilərsiniz?",
  ]
    .filter(Boolean)
    .join("\n");
}

// ── URL vəziyyəti ────────────────────────────────────────────────────────────────────────────────────────

export type HelpQuery = {
  service: HelpService | null;
  device: HelpDevice | null;
  /** Cihaz addımında "Bilmirəm / hamısı" (`cihaz=hamisi`) — siyahı cihazsız süzülür */
  allDevices: boolean;
  problem: string | null;
  /** CRM abunəliyinin açarı (slot:… / fam:… / ps:…) və ya sayt kartı (site:…) */
  ref: string | null;
};

const SLUG_RE = /^[a-z0-9-]{1,80}$/;
const REF_RE = /^[a-z]{2,6}:[A-Za-z0-9_-]{1,64}$/;

export function parseHelpQuery(get: (k: string) => string | null): HelpQuery {
  const service = get("xidmet");
  const rawDevice = get("cihaz");
  const device = rawDevice?.toUpperCase() ?? null;
  const problem = get("problem");
  const ref = get("ref");
  return {
    service: isHelpService(service) ? service : null,
    device: isHelpDevice(device) ? device : null,
    allDevices: rawDevice === "hamisi",
    problem: problem && SLUG_RE.test(problem) ? problem : null,
    ref: ref && REF_RE.test(ref) ? ref : null,
  };
}

export function helpHref(q: Partial<HelpQuery>, base = "/profile/komek"): string {
  const sp = new URLSearchParams();
  if (q.ref) sp.set("ref", q.ref);
  if (q.service) sp.set("xidmet", q.service);
  if (q.device) sp.set("cihaz", q.device.toLowerCase());
  else if (q.allDevices) sp.set("cihaz", "hamisi");
  if (q.problem) sp.set("problem", q.problem);
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}
