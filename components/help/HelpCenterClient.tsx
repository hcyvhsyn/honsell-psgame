"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  Gamepad2,
  ImageIcon,
  KeyRound,
  Laptop,
  LifeBuoy,
  Loader2,
  MessageCircle,
  PlayCircle,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
  ThumbsDown,
  ThumbsUp,
  Tv,
  X,
  type LucideIcon,
} from "lucide-react";
import { NetflixCodesBox } from "@/components/abunelik/NetflixCodesBox";
import { NetflixCodeManualNotice } from "@/components/abunelik/NetflixCodeManualNotice";
import { SubBrandIcon, fmtBakuDate, subBrandOf, type SubBrand } from "@/components/profile/subscriptionUi";
import { CardIssueNotice, TicketRow, type SupportTicket } from "@/components/help/supportTickets";
import { HelpVideo } from "@/components/help/HelpVideo";
import { supportWhatsAppHref } from "@/lib/supportContact";
import {
  HELP_DEVICES,
  HELP_SERVICES,
  deviceLabel,
  deviceOptions,
  groupArticles,
  hasOwnArticles,
  helpHref,
  helpServiceOf,
  helpSupportMessage,
  netflixCodeRequestMessage,
  parseHelpQuery,
  searchArticles,
  serviceLabel,
  type HelpArticleView,
  type HelpDevice,
  type HelpQuery,
  type HelpService,
} from "@/lib/help/shared";

/**
 * Profil → Kömək (2026-12). Müştəri problemi telefonda / TV-də görəndə bizə yazmadan saytda həll edir:
 *   1) hansı abunəlik (öz abunəlikləri: sayt + WhatsApp/CRM; və ya xidmət) →
 *   2) problemi harada görür (telefon / TV / kompüter / planşet / PlayStation) →
 *   3) "ekranda nə görürsən?" — ekran görüntüsü + yazı ilə problem siyahısı →
 *   4) video + addımlar + qısayol (Netflix kodu, giriş məlumatları, uzat) → "həll olundu?" →
 *      olmadısa hazır mətnli WhatsApp (abunəlik, hesab, cihaz, problem — şifrə yox).
 * Vəziyyət URL-dədir (lib/help/shared.ts → `parseHelpQuery`/`helpHref`) — geri düyməsi işləyir, operator
 * konkret həllin linkini göndərə bilir. Abunəlik kartındakı "Problem var?" bura `?ref=&xidmet=` ilə gəlir.
 */

/** Kömək siyahısında bir abunəlik (sayt kartı server-dən, CRM-dəki client-də yüklənir). */
export type HelpSub = {
  ref: string;
  title: string;
  subtitle: string | null;
  /** CRM növü (SLOT | FAMILY | SI | NI | PS …) — sayt abunəliyində null */
  kind: string | null;
  brand: SubBrand;
  service: HelpService;
  /** WhatsApp mesajı üçün: e-poçt · profil / PSN (şifrə YOX) */
  account: string | null;
  endDate: string | null;
  expired: boolean;
  /** Saytdan alınıb CRM-ə ötürülüb — CRM siyahısı yüklənəndə dublikat olmasın */
  hideWhenCrm?: boolean;
  problem?: { since: string | null } | null;
  /** Netflix otağı: "manual" — hesabın poçtu sistemə qoşulmayıb, kod sayta gəlmir (adminə yaz) */
  netflixCodes?: "auto" | "manual" | null;
};

type CrmItem = {
  ref: string;
  kind: string;
  category: string;
  title: string;
  subtitle: string | null;
  status: "ACTIVE" | "EXPIRING" | "EXPIRED" | "PENDING";
  endDate: string | null;
  credentials: { email?: string; profile?: string } | null;
  problem?: { since: string | null } | null;
  netflixCodes?: "auto" | "manual" | null;
};

const DEVICE_ICON: Record<HelpDevice, LucideIcon> = {
  PHONE: Smartphone,
  TV: Tv,
  COMPUTER: Laptop,
  TABLET: Tablet,
  CONSOLE: Gamepad2,
};

const SUBTITLE_LABEL: Record<string, string> = { SLOT: "Otaq", FAMILY: "Üzv", PS: "Hesab" };

const card = "honsell-glow-card rounded-3xl p-4 sm:p-5";
const tile =
  "group honsell-glow-card flex w-full items-center gap-3 rounded-3xl px-4 py-3 text-left transition hover:-translate-y-0.5";

function ServiceIcon({ service, brand }: { service: HelpService; brand?: SubBrand }) {
  if (service === "general" && !brand) {
    return (
      <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white">
        <LifeBuoy className="h-6 w-6" />
      </span>
    );
  }
  return <SubBrandIcon brand={brand ?? (service as SubBrand)} />;
}

function crmToSub(i: CrmItem): HelpSub {
  const brand = subBrandOf(i.title, i.category);
  const label = SUBTITLE_LABEL[i.kind];
  return {
    ref: i.ref,
    title: i.title,
    subtitle: i.subtitle ? `${label ? `${label}: ` : ""}${i.subtitle}` : null,
    kind: i.kind,
    brand,
    service: helpServiceOf(i.title, i.category),
    account:
      [i.credentials?.email, i.credentials?.profile ? `profil ${i.credentials.profile}` : i.subtitle]
        .filter(Boolean)
        .join(" · ") || null,
    endDate: i.endDate ? fmtBakuDate(i.endDate) : null,
    expired: i.status === "EXPIRED",
    problem: i.problem ?? null,
    netflixCodes: i.netflixCodes ?? null,
  };
}

// ── Kiçik parçalar ───────────────────────────────────────────────────────────────────────────────────────

function StepHeading({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="mb-3 flex items-start gap-3 px-1">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-violet-600 text-sm font-black text-white">
        {n}
      </span>
      <div className="min-w-0">
        <h2 className="text-base font-black text-zinc-900 dark:text-white sm:text-lg">{title}</h2>
        {hint && <p className="text-sm text-zinc-500 dark:text-zinc-400">{hint}</p>}
      </div>
    </div>
  );
}

function BackButton({ onClick, label = "Geri" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-sm font-bold text-violet-700 transition hover:bg-violet-500/10 dark:text-violet-300"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}

/** Həll olunmadı / siyahıda yoxdur → hazır mətnli WhatsApp. */
function SupportCard({ message, title, hint }: { message: string; title: string; hint: string }) {
  return (
    <div className="rounded-3xl bg-emerald-500/10 p-4 ring-1 ring-emerald-500/30">
      <p className="font-black text-zinc-900 dark:text-white">{title}</p>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">{hint}</p>
      <a
        href={supportWhatsAppHref(message)}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white transition hover:bg-emerald-500 sm:w-auto"
      >
        <MessageCircle className="h-4 w-4" aria-hidden />
        WhatsApp-da yaz
      </a>
    </div>
  );
}

function ArticleRow({ a, onOpen, showService }: { a: HelpArticleView; onOpen: () => void; showService?: boolean }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={`${tile} items-start`}>
        {a.screenshotUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- admin ekran görüntüsü (R2), kiçik önizləmə
          <img
            src={a.screenshotUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-16 w-24 shrink-0 rounded-xl bg-zinc-200 object-cover dark:bg-white/10"
          />
        ) : (
          <span
            aria-hidden
            className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-zinc-100 text-zinc-400 dark:bg-white/[0.06] dark:text-zinc-500"
          >
            {a.videoUrl ? <PlayCircle className="h-7 w-7" /> : <ImageIcon className="h-6 w-6" />}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-black leading-snug text-zinc-900 dark:text-white sm:text-base">{a.title}</span>
          {a.screenText && (
            <span className="mt-0.5 line-clamp-1 block text-xs text-zinc-500 dark:text-zinc-400">«{a.screenText}»</span>
          )}
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {showService && (
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-bold text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
                {serviceLabel(a.service)}
              </span>
            )}
            {a.videoUrl && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                <PlayCircle className="h-3 w-3" aria-hidden /> Video
              </span>
            )}
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-bold text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
              {a.steps.length} addım
            </span>
          </span>
        </span>
        <ChevronRight
          className="mt-1 h-5 w-5 shrink-0 text-violet-600 transition group-hover:translate-x-0.5 dark:text-violet-300"
          aria-hidden
        />
      </button>
    </li>
  );
}

// ── Həll (4-cü addım) ────────────────────────────────────────────────────────────────────────────────────

function sendFeedback(slug: string, event: "view" | "solved" | "unsolved", device: HelpDevice | null) {
  void fetch("/api/help/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug, event, device }),
    keepalive: true,
  }).catch(() => undefined);
}

function ArticleView({
  article,
  device,
  sub,
  refFromUrl,
  netflixSlots,
  crmState,
  supportMessage,
}: {
  article: HelpArticleView;
  device: HelpDevice | null;
  sub: HelpSub | null;
  /** URL-dəki `ref` — CRM siyahısı hələ yüklənməyibsə qısayol linki onsuz da həmin karta aparsın */
  refFromUrl: string | null;
  netflixSlots: HelpSub[];
  crmState: "loading" | "ready" | "unverified" | "off" | "error";
  supportMessage: (tried: boolean) => string;
}) {
  const [answer, setAnswer] = useState<"solved" | "unsolved" | null>(null);

  // Baxış sayı — sessiyada məqalə başına bir dəfə (admin "baxış / həll oldu" nisbətinə baxır).
  useEffect(() => {
    const key = `help-view:${article.slug}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      /* private mode */
    }
    sendFeedback(article.slug, "view", device);
  }, [article.slug, device]);

  const answerWith = (v: "solved" | "unsolved") => {
    setAnswer(v);
    sendFeedback(article.slug, v, device);
  };

  // Qısayol: Netflix kodu — seçilmiş otaq, yoxdursa müştərinin bütün aktiv Netflix otaqları.
  const codeSlots = sub?.kind === "SLOT" && sub.service === "netflix" && !sub.expired ? [sub] : netflixSlots;
  // Poçtu sistemə qoşulmayan hesab (CRM "manual"): kod sayta heç vaxt gəlmir. Bütün otaqlar beledirsə xəbərdarlıq
  // addımlardan ƏVVƏL çıxır — addımlar "kodu buradan götür" deyir, müştəri boş yerə gözləməsin.
  const isManual = (s: HelpSub) => s.netflixCodes === "manual";
  const allManual = article.action === "NETFLIX_CODE" && codeSlots.length > 0 && codeSlots.every(isManual);
  const manualNotice = (s: HelpSub, withLabel: boolean) => (
    <NetflixCodeManualNotice
      key={s.ref}
      label={withLabel ? (s.subtitle ?? s.title) : undefined}
      message={netflixCodeRequestMessage({ title: s.title, account: s.account, device })}
    />
  );
  const anyRef = sub?.ref ?? refFromUrl;
  const cardRef = anyRef && !anyRef.startsWith("site:") ? anyRef : null;

  return (
    <article className={`${card} space-y-4`}>
      <header>
        <p className="text-xs font-bold uppercase tracking-wide text-violet-700 dark:text-violet-300">
          {[serviceLabel(article.service), device ? deviceLabel(device) : null].filter(Boolean).join(" · ")}
        </p>
        <h2 className="mt-1 text-xl font-black leading-tight text-zinc-900 dark:text-white sm:text-2xl">{article.title}</h2>
        {article.screenText && (
          <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">
            Ekranda belə yazıla bilər: <span className="font-semibold text-zinc-800 dark:text-zinc-200">«{article.screenText}»</span>
          </p>
        )}
      </header>

      {article.screenshotUrl && (
        <figure>
          {/* eslint-disable-next-line @next/next/no-img-element -- admin ekran görüntüsü (R2) */}
          <img
            src={article.screenshotUrl}
            alt={`Ekran: ${article.title}`}
            loading="lazy"
            decoding="async"
            className="max-h-80 w-full rounded-2xl bg-zinc-100 object-contain dark:bg-white/5"
          />
          <figcaption className="mt-1 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Sənin ekranın belədir? Onda aşağıdakı addımlar sənə görədir.
          </figcaption>
        </figure>
      )}

      {allManual && <div className="space-y-2">{codeSlots.map((s) => manualNotice(s, codeSlots.length > 1))}</div>}

      {article.videoUrl && <HelpVideo url={article.videoUrl} poster={article.videoPosterUrl} title={article.title} />}

      <section aria-label="Həll addımları">
        <h3 className="mb-2 text-sm font-black uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Addım-addım</h3>
        <ol className="space-y-2.5">
          {article.steps.map((step, i) => (
            <li key={i} className="flex gap-3 rounded-2xl bg-zinc-100 px-3 py-3 dark:bg-white/[0.05]">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-violet-600 text-sm font-black text-white">
                {i + 1}
              </span>
              <span className="pt-0.5 text-[15px] leading-6 text-zinc-800 dark:text-zinc-100">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* Qısayollar — Abunəliklərim-ə getmədən lazım olan şey burada */}
      {article.action === "NETFLIX_CODE" && !allManual && (
        <section className="rounded-2xl border border-violet-500/30 p-3">
          <p className="mb-2 text-sm font-black text-zinc-900 dark:text-white">Kodu buradan götür</p>
          {codeSlots.length > 0 ? (
            <div className="space-y-2">
              {codeSlots.map((s) =>
                isManual(s) ? (
                  manualNotice(s, codeSlots.length > 1)
                ) : (
                  <NetflixCodesBox
                    key={s.ref}
                    itemRef={s.ref}
                    label={codeSlots.length > 1 ? `Netflix kodu — ${s.subtitle ?? s.title}` : "Netflix kodu"}
                  />
                ),
              )}
            </div>
          ) : crmState === "loading" ? (
            <p className="flex items-center gap-2 text-sm text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Abunəliklərin yüklənir…
            </p>
          ) : (
            <p className="text-sm text-zinc-600 dark:text-zinc-300">
              Kod bloku yalnız bizim hesabdakı Netflix otağı üçün görünür.{" "}
              {crmState === "unverified" ? (
                <Link href="/profile/abunelikler" className="font-bold text-violet-700 underline dark:text-violet-300">
                  Abunəliklərini görmək üçün nömrəni təsdiqlə
                </Link>
              ) : (
                "Otağın siyahıda yoxdursa, aşağıdan bizə yaz."
              )}
            </p>
          )}
        </section>
      )}
      {article.action === "CREDENTIALS" && (
        <Link
          href={cardRef ? `/profile/abunelikler?bax=${encodeURIComponent(cardRef)}` : "/profile/abunelikler"}
          className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-800 transition hover:border-violet-400/60 dark:border-white/10 dark:text-zinc-100"
        >
          <KeyRound className="h-4 w-4 text-violet-600 dark:text-violet-300" aria-hidden />
          Giriş məlumatlarına bax
        </Link>
      )}
      {article.action === "RENEW" && (
        <Link
          href={cardRef ? `/profile/abunelikler?uzat=${encodeURIComponent(cardRef)}` : "/profile/abunelikler"}
          className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-800 transition hover:border-violet-400/60 dark:border-white/10 dark:text-zinc-100"
        >
          <RefreshCw className="h-4 w-4 text-violet-600 dark:text-violet-300" aria-hidden />
          Abunəliyə bax və uzat
        </Link>
      )}

      {article.needsSupport && answer == null && (
        <SupportCard
          message={supportMessage(false)}
          title="Bu problemi biz həll edirik"
          hint="Yuxarıdakı addımları et, sonra bizə yaz — abunəlik, cihaz və problem mesaja artıq yazılıb."
        />
      )}

      <section className="border-t border-zinc-200 pt-4 dark:border-white/10" aria-live="polite">
        {answer == null ? (
          <>
            <p className="text-center text-base font-black text-zinc-900 dark:text-white">Problem həll olundu?</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => answerWith("solved")}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white transition hover:bg-emerald-500"
              >
                <ThumbsUp className="h-4 w-4" aria-hidden /> Bəli, həll olundu
              </button>
              <button
                type="button"
                onClick={() => answerWith("unsolved")}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-zinc-300 px-4 py-3 text-sm font-black text-zinc-800 transition hover:border-rose-400 dark:border-white/15 dark:text-zinc-100"
              >
                <ThumbsDown className="h-4 w-4" aria-hidden /> Xeyr, kömək lazımdır
              </button>
            </div>
          </>
        ) : answer === "solved" ? (
          <div className="text-center">
            <p className="text-base font-black text-emerald-700 dark:text-emerald-300">Əla, xoş izləmələr! 🎉</p>
            <button
              type="button"
              onClick={() => setAnswer(null)}
              className="mt-1 text-xs font-semibold text-zinc-500 hover:underline dark:text-zinc-400"
            >
              Yox, problem qalır
            </button>
          </div>
        ) : (
          <SupportCard
            message={supportMessage(true)}
            title="Bizə yaz — dərhal baxaq"
            hint="Abunəlik, hesab, cihaz və problem mesaja artıq yazılıb — sadəcə göndər. İstəsən ekranın şəklini də əlavə et."
          />
        )}
      </section>
    </article>
  );
}

// ── Əsas komponent ───────────────────────────────────────────────────────────────────────────────────────

export default function HelpCenterClient({
  articles,
  siteSubs,
  crmEnabled,
}: {
  articles: HelpArticleView[];
  siteSubs: HelpSub[];
  crmEnabled: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const query = useMemo(() => parseHelpQuery((k) => sp.get(k)), [sp]);
  const topRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");

  // CRM abunəlikləri + müraciətlər (Abunəliklərim ilə eyni endpoint)
  const [crmState, setCrmState] = useState<"loading" | "ready" | "unverified" | "off" | "error">(
    crmEnabled ? "loading" : "off",
  );
  const [crmSubs, setCrmSubs] = useState<HelpSub[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  useEffect(() => {
    if (!crmEnabled) return;
    let stop = false;
    (async () => {
      const res = await fetch("/api/abunelik/subscriptions", { cache: "no-store" }).catch(() => null);
      if (stop) return;
      if (!res) return setCrmState("error");
      if (res.status === 401) return setCrmState("unverified");
      const json = (await res.json().catch(() => null)) as { items?: CrmItem[]; tickets?: SupportTicket[] } | null;
      if (stop) return;
      if (!res.ok || !json) return setCrmState("error");
      setCrmSubs((json.items ?? []).filter((i) => i.status !== "PENDING").map(crmToSub));
      setTickets(json.tickets ?? []);
      setCrmState("ready");
    })();
    return () => {
      stop = true;
    };
  }, [crmEnabled]);

  const subs = useMemo(() => {
    const site = crmState === "ready" ? siteSubs.filter((s) => !s.hideWhenCrm) : siteSubs;
    // Aktivlər əvvəldə, bitmişlər sonda
    return [...crmSubs, ...site].sort((a, b) => Number(a.expired) - Number(b.expired));
  }, [crmSubs, siteSubs, crmState]);

  const sub = query.ref ? subs.find((s) => s.ref === query.ref) ?? null : null;
  const article = query.problem ? articles.find((a) => a.slug === query.problem) ?? null : null;
  const service: HelpService | null =
    query.service ?? sub?.service ?? (article && article.service !== "general" ? article.service : null);
  const kind = sub?.kind ?? null;
  const device = query.device;
  const netflixSlots = subs.filter((s) => s.kind === "SLOT" && s.service === "netflix" && !s.expired);

  const go = useCallback(
    (next: Partial<HelpQuery>) => {
      setQ("");
      router.push(helpHref(next, pathname), { scroll: false });
    },
    [router, pathname],
  );

  // Addım dəyişəndə sehrbazın başı görünməyibsə ora sürüşdür (telefonda uzun siyahıdan sonra)
  const stepKey = `${query.ref}|${service}|${device}|${query.allDevices}|${query.problem}`;
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const el = topRef.current;
    if (el && el.getBoundingClientRect().top < 80) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [stepKey]);

  const ctxBase: Partial<HelpQuery> = { ref: query.ref, service };
  const supportMessage = (tried: boolean, problemTitle?: string | null) =>
    helpSupportMessage({
      subscription: sub ? { title: sub.title, account: sub.account, endDate: sub.endDate } : null,
      service,
      device,
      problem: problemTitle ?? article?.title ?? null,
      tried,
    });

  // ── Müraciətlər + problemli abunəliklər (yuxarıda, hər addımda) ──
  // Telefonda sehrbazı aşağı itələməsin: yuxarıda yalnız AÇIQ olanlar, həll olunanlar yığılan blokda.
  const problemSubs = subs.filter((s) => s.problem && !s.expired);
  const openTickets = tickets.filter((t) => t.stage !== "RESOLVED");
  const resolvedTickets = tickets.filter((t) => t.stage === "RESOLVED");
  const openRefs = new Set(openTickets.flatMap((t) => t.refs));
  const refTitle = (refs: string[]) => {
    const s = subs.find((x) => refs.includes(x.ref));
    return s ? `${s.title}${s.subtitle ? ` (${s.subtitle})` : ""}` : null;
  };
  const ticketsBlock =
    openTickets.length > 0 || problemSubs.length > 0 || resolvedTickets.length > 0 ? (
      <section className={card} aria-labelledby="muracietler">
        <h2 id="muracietler" className="text-base font-black text-zinc-900 dark:text-white">
          Müraciətlərin
        </h2>
        {openTickets.length > 0 || problemSubs.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {problemSubs.map((s) => (
              <li key={s.ref} className="rounded-2xl bg-amber-500/10 px-3 py-2.5 ring-1 ring-amber-500/30">
                <p className="text-sm font-black text-zinc-900 dark:text-white">
                  {s.title}
                  {s.subtitle ? <span className="font-semibold text-zinc-500 dark:text-zinc-400"> — {s.subtitle}</span> : null}
                </p>
                <p className="mt-0.5 text-xs text-zinc-700 dark:text-zinc-300">
                  Hesabda texniki problem var — komandamız məşğuldur.{" "}
                  {s.kind === "SLOT" ? "Yeni kabinet təyin edib giriş məlumatlarını WhatsApp-a göndərəcəyik. " : ""}
                  İstifadə edə bilmədiyin günlər müddətinə əlavə olunacaq.
                </p>
              </li>
            ))}
            {openTickets.map((t) => (
              <TicketRow key={t.code} ticket={t} subscriptionTitle={refTitle(t.refs)} />
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Açıq müraciətin yoxdur.</p>
        )}
        {resolvedTickets.length > 0 && (
          <details className="group/res mt-3">
            <summary className="cursor-pointer list-none text-sm font-bold text-violet-700 hover:underline dark:text-violet-300 [&::-webkit-details-marker]:hidden">
              Həll olunanlar ({resolvedTickets.length})
            </summary>
            <ul className="mt-2 space-y-2">
              {resolvedTickets.map((t) => (
                <TicketRow key={t.code} ticket={t} subscriptionTitle={refTitle(t.refs)} />
              ))}
            </ul>
          </details>
        )}
      </section>
    ) : null;

  // ── Axtarış ──
  const results = useMemo(() => searchArticles(articles, q), [articles, q]);
  const searchBox = (
    <div className="relative">
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400" aria-hidden />
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Problemi yaz: «kod istəyir»…"
        aria-label="Problemi axtar"
        className="w-full rounded-2xl border border-zinc-300 bg-white py-3.5 pl-12 pr-11 text-base outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30 dark:border-white/10 dark:bg-zinc-900"
      />
      {q && (
        <button
          type="button"
          onClick={() => setQ("")}
          aria-label="Axtarışı təmizlə"
          className="absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/10"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  // ── Addımın məzmunu ──
  let body: ReactNode;

  if (articles.length === 0) {
    body = (
      <div className={`${card} space-y-3 text-center`}>
        <p className="font-black text-zinc-900 dark:text-white">Video bələdçilər hazırlanır</p>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Hələlik problemini bizə yaz — dərhal kömək edək.</p>
        <SupportCard message={supportMessage(false, null)} title="Bizə yaz" hint="Mesaj hazırdır — problemi əlavə et və göndər." />
      </div>
    );
  } else if (q.trim()) {
    body = (
      <section aria-label="Axtarış nəticələri">
        {results.length > 0 ? (
          <ul className="space-y-2.5">
            {results.map((a) => (
              <ArticleRow
                key={a.slug}
                a={a}
                showService
                onOpen={() =>
                  go({
                    ref: sub && (sub.service === a.service || a.service === "general") ? sub.ref : null,
                    service: a.service === "general" ? (service ?? "general") : a.service,
                    device,
                    problem: a.slug,
                  })
                }
              />
            ))}
          </ul>
        ) : (
          <div className={`${card} space-y-3`}>
            <p className="text-sm text-zinc-600 dark:text-zinc-300">
              «{q.trim()}» üzrə heç nə tapılmadı. Başqa sözlə yoxla və ya aşağıdan addım-addım seç.
            </p>
            <SupportCard
              message={supportMessage(false, q.trim())}
              title="Tapa bilmədin?"
              hint="Bizə yaz — axtardığın mesaja artıq yazılıb."
            />
          </div>
        )}
      </section>
    );
  } else if (article) {
    // 4) Həll
    const back = () => go({ ...ctxBase, service, device, allDevices: query.allDevices });
    body = (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <BackButton onClick={back} label="Başqa problem" />
          {(sub || service) && (
            <span className="flex min-w-0 items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400">
              {sub ? `${sub.title}${sub.subtitle ? ` · ${sub.subtitle}` : ""}` : service ? serviceLabel(service) : ""}
            </span>
          )}
        </div>
        <ArticleView
          key={article.slug}
          article={article}
          device={device}
          sub={sub}
          refFromUrl={query.ref}
          netflixSlots={netflixSlots}
          crmState={crmState}
          supportMessage={(tried) => supportMessage(tried)}
        />
      </div>
    );
  } else if (!service) {
    // 1) Abunəlik / xidmət
    const servicesWithArticles = HELP_SERVICES.filter(
      (s) => articles.some((a) => a.service === s.key) && !subs.some((x) => x.service === s.key && !x.expired),
    );
    body = (
      <section>
        <StepHeading n={1} title="Hansı abunəlikdə problem var?" hint="Abunəliyini seç — sonra cihazı soruşacağıq." />
        {subs.length > 0 && (
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {subs.map((s) => (
              <li key={s.ref}>
                <button type="button" onClick={() => go({ ref: s.ref, service: s.service })} className={tile}>
                  <ServiceIcon service={s.service} brand={s.brand} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-black text-zinc-900 dark:text-white">{s.title}</span>
                    <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {s.subtitle ?? (s.endDate ? `Bitir: ${s.endDate}` : "")}
                    </span>
                  </span>
                  {s.expired ? (
                    <span className="shrink-0 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                      Bitib
                    </span>
                  ) : s.problem || openRefs.has(s.ref) ? (
                    <span className="shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                      Problem qeydə alınıb
                    </span>
                  ) : (
                    <ChevronRight className="h-5 w-5 shrink-0 text-violet-600 dark:text-violet-300" aria-hidden />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        {crmState === "loading" && (
          <p className="mt-3 flex items-center gap-2 px-1 text-sm text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> WhatsApp ilə aldığın abunəliklər yüklənir…
          </p>
        )}
        {crmState === "unverified" && (
          <p className="mt-3 px-1 text-sm text-zinc-600 dark:text-zinc-400">
            WhatsApp ilə aldığın abunəliklər burada görünsün deyə{" "}
            <Link href="/profile/abunelikler" className="font-bold text-violet-700 underline dark:text-violet-300">
              nömrəni təsdiqlə
            </Link>
            .
          </p>
        )}
        {servicesWithArticles.length > 0 && (
          <>
            <h3 className="mb-2 mt-5 px-1 text-sm font-black text-zinc-500 dark:text-zinc-400">
              {subs.length > 0 ? "Digər xidmətlər" : "Xidməti seç"}
            </h3>
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {servicesWithArticles.map((s) => (
                <li key={s.key}>
                  <button type="button" onClick={() => go({ service: s.key })} className={tile}>
                    <ServiceIcon service={s.key} />
                    <span className="min-w-0 flex-1 truncate text-sm font-black text-zinc-900 dark:text-white">{s.label}</span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-violet-600 dark:text-violet-300" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    );
  } else {
    const own = hasOwnArticles(articles, service, kind);
    const devices = own ? deviceOptions(articles, service, kind) : [];
    const needDevice = own && !device && !query.allDevices && devices.length > 1;
    const backToStart = () => go({});

    if (needDevice) {
      // 2) Cihaz
      body = (
        <section>
          <div className="mb-2">
            <BackButton onClick={backToStart} />
          </div>
          <StepHeading
            n={2}
            title="Problemi harada görürsən?"
            hint={sub ? `${sub.title}${sub.subtitle ? ` · ${sub.subtitle}` : ""}` : serviceLabel(service)}
          />
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {devices.map((d) => {
              const Icon = DEVICE_ICON[d];
              const meta = HELP_DEVICES.find((x) => x.key === d)!;
              return (
                <li key={d}>
                  <button
                    type="button"
                    onClick={() => go({ ...ctxBase, device: d })}
                    className="group honsell-glow-card flex w-full flex-col items-center gap-2 rounded-3xl px-3 py-5 text-center transition hover:-translate-y-0.5"
                  >
                    <span className="grid h-14 w-14 place-items-center rounded-2xl bg-violet-500/10 text-violet-700 dark:text-violet-300">
                      <Icon className="h-7 w-7" aria-hidden />
                    </span>
                    <span className="text-sm font-black text-zinc-900 dark:text-white">{meta.label}</span>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{meta.hint}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={() => go({ ...ctxBase, allDevices: true })}
            className="mt-3 px-1 text-sm font-bold text-violet-700 hover:underline dark:text-violet-300"
          >
            Bilmirəm — bütün problemləri göstər
          </button>
        </section>
      );
    } else {
      // 3) Problem siyahısı
      const effectiveDevice = device ?? (devices.length === 1 && !query.allDevices ? devices[0] : null);
      const groups = groupArticles(articles, { service, device: effectiveDevice, kind });
      const back = () => (own && devices.length > 1 ? go({ ...ctxBase }) : backToStart());
      body = (
        <section>
          <div className="mb-2">
            <BackButton onClick={back} />
          </div>
          <StepHeading
            n={own && devices.length > 1 ? 3 : 2}
            title="Ekranda nə görürsən?"
            hint={[sub ? sub.title : serviceLabel(service), effectiveDevice ? deviceLabel(effectiveDevice) : null]
              .filter(Boolean)
              .join(" · ")}
          />
          {!own && (
            <p className={`${card} mb-3 text-sm text-zinc-600 dark:text-zinc-300`}>
              {serviceLabel(service)} üçün hələ video bələdçi yoxdur.{" "}
              {groups.length > 0 ? "Ümumi problemlərə bax və ya bizə yaz." : "Bizə yaz — dərhal kömək edək."}
            </p>
          )}
          <div className="space-y-4">
            {groups.map((g) => (
              <div key={`${g.category}-${g.label}`}>
                <h3 className="mb-2 px-1 text-xs font-black uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  {g.label}
                </h3>
                <ul className="space-y-2.5">
                  {g.items.map((a) => (
                    <ArticleRow
                      key={a.slug}
                      a={a}
                      onOpen={() =>
                        go({ ...ctxBase, device: effectiveDevice, allDevices: query.allDevices, problem: a.slug })
                      }
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <SupportCard
              message={supportMessage(false, null)}
              title="Problemin siyahıda yoxdur?"
              hint="Bizə yaz — abunəlik və cihaz mesaja artıq yazılıb, sadəcə problemi əlavə et."
            />
          </div>
        </section>
      );
    }
  }

  return (
    <div ref={topRef} className="scroll-mt-28 space-y-4">
      {/* Bütün müraciətlər yalnız başlanğıcda; sonrakı addımlarda yalnız seçilmiş abunəliyinki (yığcam) — telefonda
          həll ekranı müraciətlər siyahısının altında itirdi. */}
      {!service && !article && !q ? (
        ticketsBlock
      ) : sub ? (
        <CardIssueNotice
          kind={sub.kind ?? ""}
          problem={sub.expired ? null : sub.problem}
          tickets={openTickets.filter((t) => t.refs.includes(sub.ref))}
        />
      ) : null}
      {/* Axtarış yalnız başlanğıcda (və yazılıbsa) — sonrakı addımlarda telefonda cihaz / problem düymələrini itələyirdi */}
      {articles.length > 0 && (q || (!article && !service)) && searchBox}
      {body}
    </div>
  );
}
