import { AlertTriangle, Brain, CheckCircle2, ChevronDown, Clock, Gamepad2, LifeBuoy, Play, Tv } from "lucide-react";
import { supportWhatsAppHref } from "@/lib/supportContact";

/**
 * Profil → Abunəliklərim kartlarının ortaq hissələri (2026-11 redizayn). Hook YOXDUR — həm server
 * (`SiteSubscriptions`), həm client (`AbunelikClient`) kartı işlədir. Kart qabığı `honsell-glow-card`
 * sinfidir (globals.css — navbar-ın çərçivə + bənövşəyi kölgəsi, blur-suz).
 */

export type SubBrand =
  | "netflix"
  | "spotify"
  | "youtube"
  | "prime"
  | "hbo"
  | "playstation"
  | "ea"
  | "linkedin"
  | "ai"
  | "streaming";

/** Başlıq/kateqoriyadan brend (CRM `category`: streaming | music | ps | linkedin). */
export function subBrandOf(title: string, category?: string | null): SubBrand {
  const t = title.toLowerCase();
  if (t.includes("netflix")) return "netflix";
  if (t.includes("spotify")) return "spotify";
  if (t.includes("youtube")) return "youtube";
  if (/\bprime\b|amazon/.test(t)) return "prime"; // "premium" ≠ "prime"
  if (t.includes("hbo")) return "hbo";
  if (t.includes("ea play")) return "ea";
  if (category === "ps" || t.includes("ps plus") || t.includes("playstation")) return "playstation";
  if (category === "linkedin" || t.includes("linkedin")) return "linkedin";
  return "streaming";
}

const IMG: Partial<Record<SubBrand, string>> = {
  netflix: "/brands/netflix-n.webp",
  spotify: "/brands/spotify.webp",
};

// Rənglər `style`-da: açıq tema `globals.css`-də `.text-white`-ı tündə çevirir, ikon isə ağ qalmalıdır.
const TILE: Record<Exclude<SubBrand, "netflix" | "spotify">, { bg: string; Icon?: typeof Tv; text?: string; small?: boolean }> = {
  youtube: { bg: "#ff0033", Icon: Play },
  prime: { bg: "#00a8e1", text: "prime", small: true },
  hbo: { bg: "#1e2bd6", text: "max", small: true },
  playstation: { bg: "#0070d1", Icon: Gamepad2 },
  ea: { bg: "#ff4747", Icon: Gamepad2 },
  linkedin: { bg: "#0a66c2", text: "in" },
  ai: { bg: "#7c3aed", Icon: Brain },
  streaming: { bg: "#e11d48", Icon: Tv },
};

export function SubBrandIcon({ brand }: { brand: SubBrand }) {
  const img = IMG[brand];
  if (img) {
    // eslint-disable-next-line @next/next/no-img-element -- 1–3 KB webp
    return <img src={img} alt="" width={48} height={48} decoding="async" className="h-12 w-12 shrink-0 rounded-2xl" />;
  }
  const tile = TILE[brand as keyof typeof TILE];
  const Icon = tile.Icon;
  return (
    <span
      aria-hidden
      className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl font-black ${tile.small ? "text-[13px] tracking-tight" : "text-lg"}`}
      style={{ background: tile.bg, color: "#ffffff" }}
    >
      {Icon ? <Icon className="h-6 w-6" /> : tile.text}
    </span>
  );
}

export type DaysTone = "ok" | "soon" | "over" | "wait";

const TONE_CLS: Record<DaysTone, string> = {
  ok: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300",
  soon: "bg-amber-500/10 text-amber-700 ring-amber-500/35 dark:text-amber-300",
  over: "bg-rose-500/10 text-rose-700 ring-rose-500/35 dark:text-rose-300",
  wait: "bg-sky-500/10 text-sky-700 ring-sky-500/30 dark:text-sky-300",
};

/**
 * Kartın sağındakı iri göstərici: "4 / gün qalıb", "Bitib", "Hazırlanır". Müştəri ilk baxışda
 * nə qədər vaxtı qaldığını görsün (əvvəl kiçik nişanda idi).
 */
export function DaysLeft({ value, label, tone }: { value: string | null; label: string; tone: DaysTone }) {
  return (
    <div className={`flex min-w-[4.5rem] shrink-0 flex-col items-center justify-center rounded-2xl px-3 py-2 text-center ring-1 ${TONE_CLS[tone]}`}>
      {value != null && <span className="text-2xl font-black leading-none tabular-nums">{value}</span>}
      <span className={`text-[11px] font-bold leading-tight ${value != null ? "mt-1" : ""}`}>{label}</span>
    </div>
  );
}

/** Gün sayından göstərici (sayt abunəlikləri; CRM `status`-u öz funksiyası ilə çevrilir). */
export function daysLeftOf(days: number): { value: string | null; label: string; tone: DaysTone } {
  if (days < 0) return { value: null, label: "Bitib", tone: "over" };
  if (days === 0) return { value: null, label: "Bu gün bitir", tone: "soon" };
  return { value: String(days), label: "gün qalıb", tone: days <= 5 ? "soon" : "ok" };
}

/** dd.mm.yyyy (Asia/Baku, UTC+4) — brauzer/server saat qurşağından asılı deyil. */
export function fmtBakuDate(input: string | Date | null): string {
  if (!input) return "—";
  const t = typeof input === "string" ? Date.parse(input) : input.getTime();
  if (Number.isNaN(t)) return "—";
  const d = new Date(t + 4 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}

// ── "Problem var?" — hazır mətnli WhatsApp (2026-11) ─────────────────────────────────────────────────────────
// Operator müştəridən "hansı abunəlik, hansı hesab" soruşmasın: xidmət, hesab və bitmə tarixi mesajda gəlir.
// Şifrə HEÇ VAXT mesaja yazılmır.

export function problemMessage(p: { title: string; account?: string | null; endDate?: string | null }): string {
  return [
    "Salam! Abunəliyimdə problem var.",
    `Abunəlik: ${p.title}`,
    p.account ? `Hesab: ${p.account}` : null,
    p.endDate ? `Bitmə tarixi: ${p.endDate}` : null,
    "Problem: ",
  ]
    .filter(Boolean)
    .join("\n");
}

export function ProblemLink({ message }: { message: string }) {
  return (
    <a
      href={supportWhatsAppHref(message)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-800 transition hover:border-emerald-500/60 dark:border-white/10 dark:text-zinc-100"
    >
      <LifeBuoy className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
      Problem var?
    </a>
  );
}

// ── "Necə daxil olum?" — kartın içində 2–4 addım ─────────────────────────────────────────────────────────────
// Mətnlər CRM-in müştəriyə göndərdiyi aktivləşmə mesajlarına uyğundur (email + şifrə + PIN + profil; YouTube
// Family — Gmail dəvəti). Kartdakı "Giriş məlumatları"na istinad edir, dəyərləri təkrar yazmır (şifrə yalnız orada).

type GuideCreds = { email?: string; password?: string; profile?: string; pin?: string; plan?: string } | null | undefined;

const APP_NAME: Partial<Record<SubBrand, string>> = {
  netflix: "Netflix",
  spotify: "Spotify",
  youtube: "YouTube",
  prime: "Prime Video",
  hbo: "HBO Max",
  playstation: "PlayStation",
  linkedin: "LinkedIn",
};

/** CRM abunəliyi (`kind` — SLOT | FAMILY | SI | NI | PS | STREAMING | LINKEDIN). Boş massiv → bələdçi göstərilmir. */
export function crmLoginGuide(kind: string, brand: SubBrand, title: string, creds: GuideCreds): string[] {
  const app = APP_NAME[brand] ?? title;
  const hasLogin = !!creds?.email && !!creds?.password;
  const profileStep = creds?.profile
    ? `«${creds.profile}» profilini seç${creds.pin ? ", PIN-i yaz" : ""}.`
    : creds?.pin
      ? "Sənə verilən profili seç və PIN-i yaz."
      : null;
  switch (kind) {
    case "SLOT":
      return [
        `${app} tətbiqini və ya saytını aç, «Giriş məlumatları»ndakı e-poçt və şifrə ilə daxil ol.`,
        profileStep ?? "Sənə verilən profili seç.",
        "Yalnız öz profilindən istifadə et — digər profillər başqa müştərilərindir. Şifrəni, e-poçtu və hesab ayarlarını dəyişmə.",
        `${app} kod və ya cihaz təsdiqi istəsə, «Problem var?» düyməsi ilə bizə yaz.`,
      ];
    case "FAMILY":
      return hasLogin
        ? [
            `${app} tətbiqində «Giriş məlumatları»ndakı e-poçt və şifrə ilə daxil ol.`,
            ...(profileStep ? [profileStep] : []),
            "Hesab ailə planının üzvüdür — şifrəni, ünvanı və plan ayarlarını dəyişmə.",
          ]
        : [
            "E-poçtuna gələn ailə planı dəvətini aç və «Qəbul et» düyməsini bas.",
            `${app}-a həmin hesabla daxil ol — Premium avtomatik aktiv olur.`,
            "Dəvət gəlməyibsə, «Problem var?» düyməsi ilə bizə yaz.",
          ];
    case "SI":
      return [
        `${app}-a öz hesabınla daxil ol — Premium həmin hesabda aktivdir.`,
        "Hesabın şifrəsini dəyişsən, növbəti uzatmadan əvvəl bizə yaz — uzatma üçün lazımdır.",
      ];
    case "NI":
      return [
        `${app} tətbiqini və ya saytını aç, «Giriş məlumatları»ndakı e-poçt və şifrə ilə daxil ol.`,
        "Hesab yalnız sənindir — profilləri özün yarada bilərsən.",
      ];
    case "PS":
      return hasLogin
        ? ["Konsolda «Giriş məlumatları»ndakı hesabla daxil ol.", "Şifrəni və hesab ayarlarını dəyişmə."]
        : ["Konsolda öz PSN hesabınla daxil ol — abunəlik həmin hesabda aktivdir."];
    default:
      return hasLogin
        ? [`${app}-a «Giriş məlumatları»ndakı e-poçt və şifrə ilə daxil ol.`, ...(profileStep ? [profileStep] : [])]
        : [];
  }
}

export function LoginGuide({ steps }: { steps: string[] }) {
  if (steps.length === 0) return null;
  // <details> — JS-siz açılır, həm server (sayt kartı), həm client (CRM kartı) işlədir.
  return (
    <details className="group/guide w-full">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-sm font-bold text-violet-700 hover:underline dark:text-violet-300 [&::-webkit-details-marker]:hidden">
        Necə daxil olum?
        <ChevronDown className="h-4 w-4 transition group-open/guide:rotate-180" aria-hidden />
      </summary>
      <ol className="mt-2 space-y-1.5 rounded-xl bg-zinc-100 px-3 py-2.5 text-sm text-zinc-700 dark:bg-white/[0.06] dark:text-zinc-300">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-2">
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-600 text-[11px] font-black text-white">
              {i + 1}
            </span>
            <span className="leading-5">{step}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

// ── Yuxarıdakı xülasə: "3 aktiv · Netflix 4 gün sonra bitir → Uzat" ─────────────────────────────────────────

/** Sayt abunəliyinin kartı vahid siyahı üçün (node server-də render olunur — `SiteSubscriptions.siteCardSlots`). */
export type SiteCardSlot = {
  key: string;
  daysLeft: number;
  /** CRM siyahısı yüklənəndə gizlənir (eyni abunəliyin CRM kartı var) */
  hideWhenCrmLoaded: boolean;
  summary: SummaryEntry;
  node: import("react").ReactNode;
};

export type SummaryEntry = {
  title: string;
  /** null — hazırlanır / tarix yoxdur */
  daysLeft: number | null;
  pending: boolean;
  anchorId: string;
  /** Saytdan uzadıla bilir (CRM uzatma seçimi və ya sayt avtomatik uzatması) */
  renewable: boolean;
  /** Avtomatik uzatma açıqdır VƏ balans çatır — yalnız onda "avtomatik uzanacaq" deyilir */
  autoRenew: boolean;
};

function daysPhrase(d: number): string {
  if (d < 0) return `${Math.abs(d)} gün əvvəl bitib`;
  if (d === 0) return "bu gün bitir";
  return `${d} gün sonra bitir`;
}

/** Ən təcili abunəlik (bitmiş → ən tez bitən) + saylar. Abunəlik yoxdursa heç nə göstərmir. */
export function SubscriptionSummary({ entries }: { entries: SummaryEntry[] }) {
  if (entries.length === 0) return null;
  const ready = entries.filter((e) => !e.pending);
  const dated = ready.filter((e) => e.daysLeft != null);
  const expired = dated.filter((e) => e.daysLeft! < 0).length;
  const active = ready.length - expired;
  const pending = entries.length - ready.length;
  const nearest = [...dated].sort((a, b) => a.daysLeft! - b.daysLeft!)[0] ?? null;

  const urgent = nearest != null && nearest.daysLeft! <= 5 && !(nearest.autoRenew && nearest.daysLeft! >= 0);
  const over = nearest != null && nearest.daysLeft! < 0;
  const tone = over
    ? "bg-rose-500/10 text-rose-600 ring-rose-500/30 dark:text-rose-300"
    : urgent
      ? "bg-amber-500/10 text-amber-600 ring-amber-500/35 dark:text-amber-300"
      : "bg-emerald-500/10 text-emerald-600 ring-emerald-500/30 dark:text-emerald-300";
  const Icon = over ? AlertTriangle : urgent ? Clock : CheckCircle2;

  const headline = !nearest
    ? "Abunəliklərin hazırlanır"
    : urgent || over
      ? `${nearest.title} — ${daysPhrase(nearest.daysLeft!)}`
      : "Hamısı qaydasındadır";
  const detail = !nearest
    ? "Hazır olan kimi WhatsApp-a xəbər gələcək."
    : urgent || over
      ? nearest.renewable
        ? "«Uzat» düyməsinə bas — abunəliyin kartı açılacaq."
        : "Uzatmaq üçün bizə WhatsApp-da yaz."
      : `Ən yaxın: ${nearest.title} — ${daysPhrase(nearest.daysLeft!)}${nearest.autoRenew ? ", avtomatik uzanacaq" : ""}.`;

  const counts = [
    active > 0 ? `${active} aktiv` : null,
    expired > 0 ? `${expired} bitib` : null,
    pending > 0 ? `${pending} hazırlanır` : null,
  ].filter(Boolean);

  return (
    <section aria-label="Abunəliklərin xülasəsi" className="honsell-glow-card rounded-3xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ring-1 ${tone}`} aria-hidden>
            <Icon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-black text-zinc-900 dark:text-white sm:text-base">{headline}</p>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{detail}</p>
          </div>
        </div>
        {nearest && (urgent || over) && (
          <a
            href={`#${nearest.anchorId}`}
            className="shrink-0 rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-2 text-sm font-black text-white transition hover:from-violet-500 hover:to-fuchsia-500"
          >
            {nearest.renewable ? "Uzat" : "Bax"}
          </a>
        )}
      </div>
      {counts.length > 0 && (
        <p className="mt-3 flex flex-wrap gap-1.5">
          {counts.map((c) => (
            <span
              key={c}
              className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-bold text-zinc-700 dark:bg-white/[0.06] dark:text-zinc-300"
            >
              {c}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
