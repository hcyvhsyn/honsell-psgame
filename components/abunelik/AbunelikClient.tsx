"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, Check, ChevronDown, Copy, Eye, EyeOff, KeyRound, Loader2, Receipt, RefreshCw } from "lucide-react";
import TurnstileWidget from "@/components/auth/TurnstileWidget";
import { PhoneField } from "@/components/auth/PhoneCountryField";
import type { CountryCode } from "@/lib/countryCodes";
import { composePhone, splitPhone } from "@/lib/phoneCountry";
import { NetflixTvAutoGuide } from "@/components/abunelik/NetflixTvAutoGuide";
import { NetflixProfileName } from "@/components/abunelik/NetflixProfileName";
import { NetflixCodesBox } from "@/components/abunelik/NetflixCodesBox";
import { NetflixCodeManualNotice } from "@/components/abunelik/NetflixCodeManualNotice";
import { SubscriptionReviewButton } from "@/components/abunelik/SubscriptionReview";
import { canReviewSubscription } from "@/lib/subscriptionReviewShared";
import { refreshSession } from "@/components/SessionProvider";
import { renewalCharge } from "@/lib/abunelik/charge";
import { splitTopUp } from "@/lib/splitPayment";
import { parseCardRef, parseRenewRef } from "@/lib/abunelik/renewRef";
import { CART_SERVICE_FEE_PCT } from "@/lib/cartServiceFee";
import {
  DaysLeft,
  LoginGuide,
  ProblemLink,
  SubBrandIcon,
  SubscriptionSummary,
  crmLoginGuide,
  subBrandOf,
  type DaysTone,
  type SiteCardSlot,
  type SummaryEntry,
} from "@/components/profile/subscriptionUi";
import type { SubscriptionPayment } from "@/lib/abunelik/paymentHistory";
import { CardIssueNotice, type SupportTicket } from "@/components/help/supportTickets";
import { CrmRefundNotice, CrmRefundsList } from "@/components/abunelik/CrmRefundNotice";
import type { CrmRefundEntry } from "@/lib/crmRenewals";
import { helpHref, helpServiceOf, netflixCodeRequestMessage } from "@/lib/help/shared";
import {
  AUTO_RENEW_DAYS_BEFORE,
  AUTO_RENEW_ERROR_NOTE,
  walletRenewalCharge,
  type AutoRenewSource,
  type AutoRenewState,
} from "@/lib/abunelik/autoRenewShared";
import { AUTO_CHARGE_CONSENT_VERSION, autoChargeConsentText, type SavedCardView } from "@/lib/savedCards/shared";
import {
  AddCardButton,
  ConsentCheckbox,
  SavedCardsContext,
  SavedCardsPanel,
  useSavedCards,
  type SavedCardsState,
} from "@/components/abunelik/SavedCards";

type Option = { months: number; priceAzn: number; newEndDate: string };
type Item = {
  ref: string;
  kind: "SLOT" | "FAMILY" | "SI" | "NI" | "PS" | "STREAMING" | "LINKEDIN";
  /** Bağlanan hesabın geri ödənişi (CRM "Geri ödənişlər", balansa qaytarılır) */
  refund?: { amountAzn: number; status: "pending" | "credited"; at: string | null } | null;
  category: string;
  title: string;
  subtitle: string | null;
  status: "ACTIVE" | "EXPIRING" | "EXPIRED" | "PENDING";
  endDate: string | null;
  daysLeft: number | null;
  credentials: { email?: string; password?: string; profile?: string; pin?: string; plan?: string } | null;
  /** Ortaq (slot) hesab: şifrənin son dəyişməsi + son 3 ayın dəyişiklikləri səbəbi ilə (CRM). */
  passwordInfo?: PasswordInfo | null;
  /** CRM-də qeydə alınmış ödənişlər, yenidən köhnəyə; saytdan edilənlər kartdan tutulan məbləğlədir (`viaSite`). */
  payments?: SubscriptionPayment[];
  renewal: { mode: "INSTANT" | "ASYNC" | "MANUAL"; options: Option[] } | null;
  blockedReason: string | null;
  /** Netflix kabineti / Family, bitməmiş: CRM bitiş sualının cavabı — varsa kartda "Bitişdə nə edək?" seçimi. */
  renewalPlan?: { answer: PlanAnswer | null; askedAt: string | null } | null;
  /** SLOT/FAMILY: CRM-də slot "problemli" işarələnib — kartda "yeni kabinet veriləcək" bildirişi. */
  problem?: { since: string | null } | null;
  /** Netflix otağı: "manual" — hesabın poçtu sistemə qoşulmayıb, kod sayta gəlmir (köhnə CRM-də yoxdur → auto). */
  netflixCodes?: "auto" | "manual" | null;
  /** Netflix otağı: kabinet adını düzəltmək olar; `unknown` — hesabda tanınmayan ad görünüb (köhnə CRM-də yoxdur). */
  profileName?: { unknown: { name: string; at: string } | null; tvAuto?: boolean } | null;
};
type PlanAnswer = "continue" | "remind" | "stop";
type PasswordInfo = { lastChangedAt: string | null; changes: { at: string; reason: string }[] };
type Renewal = {
  id: string;
  paymentTransactionId: string;
  orderCode: string;
  ref: string;
  title: string;
  months: number;
  amountAznCents: number;
  status: "PENDING" | "SUCCESS" | "FAILED";
  crmStatus: string | null;
  resultEndDate: string | null;
  createdAt: string;
};
type ListData = {
  phone: string;
  customerName: string | null;
  firstName: string | null;
  items: Item[];
  renewals: Renewal[];
  /** Balansdan avtomatik uzatma seçimləri ref üzrə (köhnə cavabda yoxdur). */
  autoRenew?: Record<string, AutoRenewState>;
  walletCents?: number;
  /** Admin → CRM yeniləmələri: kartla avtomatik uzatma açıqdır. */
  cardsEnabled?: boolean;
  cards?: SavedCardView[];
  /** CRM müraciətləri (köhnə cavabda yoxdur) — kartda "hesabda problem var", Kömək-də siyahı. */
  tickets?: SupportTicket[];
  /** Bağlanan hesabların geri ödənişi (balansa qaytarılır) — kartı görünməyənlər yuxarıda siyahıda */
  refunds?: CrmRefundEntry[];
};

// Kart qabığı navbar-ın çərçivə + bənövşəyi kölgəsidir (globals.css `honsell-glow-card`, 2026-11 —
// əvvəl `border-white/5` idi və kart fonda itirdi). Fon/çərçivə üçün buraya `bg-*`/`border-*` YAZMA.
const card = "honsell-glow-card rounded-3xl p-4 sm:p-5";
const input =
  "w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-base outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30 dark:border-white/10 dark:bg-zinc-900";
const primaryBtn =
  "inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-3.5 text-sm font-black text-white shadow-[0_14px_34px_-16px_rgba(124,58,237,0.9)] transition hover:from-violet-500 hover:to-fuchsia-500 disabled:cursor-not-allowed disabled:opacity-60";

const secondaryBtn =
  "inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-300 bg-white px-4 py-3.5 text-sm font-black text-zinc-900 transition hover:border-violet-400 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/15 dark:bg-zinc-900 dark:text-white";

/** split — balansda pul var, amma çatmır: kartla yalnız çatmayan hissə (lib/splitPayment.ts) */
export type PayWith = "card" | "wallet" | "split";

/** dd.mm.yyyy (Asia/Baku, UTC+4). `toLocaleDateString("az-AZ")` brauzerdən asılı olaraq ISO formatı verir. */
function fmtDate(iso: string | null) {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  const d = new Date(t + 4 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}

const fmtCents = (c: number) => `${(c / 100).toFixed(2)}\u00a0₼`;

function monthsLabel(m: number) {
  return m === 12 ? "1 il" : `${m} ay`;
}

/** Kartın sağındakı iri göstərici (CRM statusu + qalan gün). */
function daysOf(item: Item): { value: string | null; label: string; tone: DaysTone } {
  const d = item.daysLeft;
  if (item.status === "PENDING") return { value: null, label: "Hazırlanır", tone: "wait" };
  if (item.status === "EXPIRED")
    return d != null && d < 0
      ? { value: String(Math.abs(d)), label: "gün əvvəl bitib", tone: "over" }
      : { value: null, label: "Bitib", tone: "over" };
  if (d === 0) return { value: null, label: "Bu gün bitir", tone: "soon" };
  if (d == null) return { value: null, label: "Aktiv", tone: "ok" };
  return { value: String(d), label: "gün qalıb", tone: item.status === "EXPIRING" ? "soon" : "ok" };
}

/** CRM `subtitle`-ı tək başına anlaşılmırdı ("Rasulovaasmer.") — nə olduğunu yazırıq. */
const SUBTITLE_LABEL: Partial<Record<Item["kind"], string>> = {
  SLOT: "Otaq",
  FAMILY: "Üzv",
  PS: "Hesab",
};

/** Ödəniş düyməsinin altındakı bir sətir (təsdiqin WhatsApp-a gəldiyi ödənişdən sonra banner-da yazılır). */
const MODE_NOTE: Record<string, string> = {
  INSTANT: "dərhal uzanır",
  ASYNC: "24 saat ərzində uzanır",
  MANUAL: "24 saat ərzində uzanır",
};

/** 1 aylığa nisbətən qənaət (%) — mağaza vitrini ilə eyni hesab; 1 aylıq yoxdursa göstərilmir. */
function savingPct(options: Option[], o: Option): number {
  const one = options.find((x) => x.months === 1);
  if (!one || o.months <= 1) return 0;
  const full = one.priceAzn * o.months;
  return full > 0 ? Math.max(0, Math.round((1 - o.priceAzn / full) * 100)) : 0;
}

const BLOCKED_NOTE: Record<string, string> = {
  OPEN_RENEWAL: "Uzadılır…",
  PENDING: "Hazırlanır — hazır olan kimi WhatsApp-a xəbər gələcək.",
  NO_PRICE: "Bu abunəliyi yeniləmək üçün bizə WhatsApp-da yaz.",
  NOT_RENEWABLE: "Bu abunəliyi yeniləmək üçün bizə WhatsApp-da yaz.",
  // CRM: Netflix otaqlarının (ortaq hesab) uzadılması bağlıdır — satış yalnız fərdi paketdir (kartda link də var)
  SALES_CLOSED: "Ortaq Netflix otaqlarının uzadılması dayandırılıb. Netflix artıq fərdi paket kimi satılır — bir paket bir ailə üçündür.",
};

/**
 * Ortaq hesabın şifrəsi nə vaxt və niyə dəyişib (CRM `passwordInfo`) — müştəri "şifrə niyə dəyişdi / köhnə şifrə
 * işləmir" deyə yazmasın. Son 3 ay, yenidən köhnəyə; səbəb CRM-in müştəri mətnidir (WhatsApp mesajı ilə eyni).
 */
function PasswordHistory({ info }: { info: PasswordInfo }) {
  return (
    <div className="rounded-xl border border-zinc-200 px-3 py-2.5 text-sm dark:border-white/10 sm:col-span-2">
      {info.lastChangedAt && (
        <p className="text-zinc-600 dark:text-zinc-400">
          Şifrə son dəfə dəyişib:{" "}
          <span className="font-bold text-zinc-900 dark:text-white">{fmtDate(info.lastChangedAt)}</span>
        </p>
      )}
      {info.changes.length > 0 ? (
        <>
          <p className="mt-2 text-[11px] font-bold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Son 3 ayda şifrə dəyişiklikləri ({info.changes.length})
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {info.changes.map((c) => (
              <li key={c.at} className="flex gap-2.5">
                <span className="shrink-0 font-mono text-xs font-bold leading-5 text-zinc-900 dark:text-white">
                  {fmtDate(c.at)}
                </span>
                <span className="text-xs leading-5 text-zinc-600 dark:text-zinc-300">{c.reason}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Son 3 ayda şifrə dəyişməyib.</p>
      )}
    </div>
  );
}

/**
 * CRM-də qeydə alınmış ödənişlər (ən çox 12, yenidən köhnəyə) — müştəri "nə vaxt, nə qədər ödəmişəm" deyə
 * WhatsApp-a yazmasın. Saytdan kartla edilənlər kartdan tutulan məbləğlə (3% daxil) və "Saytdan" nişanı ilə.
 */
function PaymentHistory({ payments }: { payments: SubscriptionPayment[] }) {
  return (
    <ul className="mt-2 divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 dark:divide-white/10 dark:border-white/10">
      {payments.map((p, i) => (
        <li key={`${p.paidAt}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-bold tabular-nums text-zinc-900 dark:text-white">{fmtDate(p.paidAt)}</span>
            {p.months ? <span className="text-zinc-500 dark:text-zinc-400">· {monthsLabel(p.months)}</span> : null}
            {p.viaSite && (
              <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[11px] font-bold text-violet-700 dark:text-violet-300">
                {p.viaWallet ? "Balansdan" : "Saytdan"}
              </span>
            )}
          </span>
          <span className="shrink-0 font-black tabular-nums text-zinc-900 dark:text-white">
            {fmtCents(Math.round(p.amountAzn * 100))}
          </span>
        </li>
      ))}
    </ul>
  );
}

function CopyField({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [shown, setShown] = useState(!secret);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-zinc-100 px-3 py-2 dark:bg-white/[0.06]">
      <div className="min-w-0">
        <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">{label}</p>
        <p className="truncate font-mono text-sm font-semibold text-zinc-900 dark:text-white">{shown ? value : "••••••••"}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {secret && (
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-white/10"
            aria-label={shown ? "Gizlət" : "Göstər"}
          >
            {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-white/10"
          aria-label="Kopyala"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

/** CRM abunəliyinin xülasə sətri üçün məlumatı. */
function crmSummaryEntry(item: Item, autoRenew: AutoRenewState | undefined, walletCents: number): SummaryEntry {
  const pending = item.status === "PENDING";
  const options = item.renewal?.options ?? [];
  const autoOption = autoRenew?.enabled ? (options.find((o) => o.months === autoRenew.months) ?? options[0]) : undefined;
  return {
    title: item.title,
    daysLeft: pending ? null : (item.daysLeft ?? (item.status === "EXPIRED" ? -1 : null)),
    pending,
    anchorId: `abunelik-${item.ref}`,
    renewable: (item.renewal?.options.length ?? 0) > 0 && !item.blockedReason,
    autoRenew:
      !!autoOption &&
      (autoRenew?.source === "CARD"
        ? !["CARD", "CARD_DECLINED", "PRICE_UP", "PRICE"].includes(autoRenew.lastError ?? "")
        : walletCents >= walletRenewalCharge(autoOption.priceAzn).chargeCents),
  };
}

/**
 * Vahid siyahının sırası: hazırlananlar → aktivlər (ən tez bitən yuxarıda) → bitmişlər (ən son bitən yuxarıda).
 * Saytdan və WhatsApp ilə alınanlar bir siyahıdadır — müştəri üçün haradan aldığının fərqi yoxdur.
 */
function listOrder(daysLeft: number | null, pending: boolean): [number, number] {
  if (pending) return [0, 0];
  if (daysLeft != null && daysLeft < 0) return [2, -daysLeft];
  return [1, daysLeft ?? 9999];
}

function Switch({ checked, busy, onClick, label }: { checked: boolean; busy: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onClick}
      disabled={busy}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-60 ${
        checked ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-700"
      }`}
    >
      <span
        className={`absolute grid h-6 w-6 place-items-center rounded-full bg-white shadow transition-all ${
          checked ? "left-[1.375rem]" : "left-0.5"
        }`}
      >
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-500" />}
      </span>
    </button>
  );
}

const PLAN_CHOICES: { answer: PlanAnswer; label: string; note: string }[] = [
  {
    answer: "continue",
    label: "Davam edəcəm",
    note: "Bitmə günü WhatsApp-a ödəniş linki gələcək — başqa xəbərdarlıq yox. İndi də aşağıdan uzada bilərsən.",
  },
  { answer: "remind", label: "Xəbərdarlıq istəyirəm", note: "Bitişə yaxın WhatsApp-a xəbərdarlıq gələcək." },
  {
    answer: "stop",
    label: "Davam etməyəcəm",
    note: "Qeyd etdik — bitəndən sonra yenilənməyəcək. Fikrini dəyişsən, bitmə tarixinə qədər buradan dəyiş.",
  },
];

/**
 * "Bitişdə nə edək?" — CRM-in WhatsApp sualı ("1 / 2 / 3") ilə eyni seçim (Netflix kabineti / Family). CRM Kanban
 * niyyətinə yazılır: "davam edəcəm" deyənə üç xəbərdarlıq yox, yalnız ödəniş linki gedir.
 */
function RenewalPlanControl({ item }: { item: Item }) {
  const [answer, setAnswer] = useState<PlanAnswer | null>(item.renewalPlan?.answer ?? null);
  const [busy, setBusy] = useState<PlanAnswer | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setAnswer(item.renewalPlan?.answer ?? null), [item.renewalPlan?.answer]);

  const choose = async (next: PlanAnswer) => {
    if (next === answer || busy) return;
    setBusy(next);
    setErr(null);
    try {
      const res = await fetch("/api/abunelik/renewal-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: item.ref, answer: next }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setErr(json?.error || "Yadda saxlanmadı. Yenidən cəhd et.");
        return;
      }
      setAnswer(next);
    } finally {
      setBusy(null);
    }
  };

  const selected = PLAN_CHOICES.find((c) => c.answer === answer);
  return (
    <div className="mb-4 rounded-2xl border border-zinc-200 p-3 dark:border-white/10">
      <p className="text-sm font-black text-zinc-900 dark:text-white">Bitişdə nə edək?</p>
      <div className="mt-2.5 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Bitişdə nə edək?">
        {PLAN_CHOICES.map((c) => {
          const active = c.answer === answer;
          return (
            <button
              key={c.answer}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={busy != null}
              onClick={() => void choose(c.answer)}
              className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-bold transition disabled:opacity-60 ${
                active
                  ? c.answer === "stop"
                    ? "border-rose-500 bg-rose-500/10 text-rose-700 ring-1 ring-rose-500 dark:text-rose-300"
                    : "border-violet-500 bg-violet-500/10 text-violet-700 ring-1 ring-violet-500 dark:text-violet-300"
                  : "border-zinc-200 text-zinc-800 hover:border-violet-400/60 dark:border-white/10 dark:text-zinc-100"
              }`}
            >
              {busy === c.answer ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : active ? <Check className="h-4 w-4" aria-hidden /> : null}
              {c.label}
            </button>
          );
        })}
      </div>
      {selected && <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{selected.note}</p>}
      {err && <p className="mt-2 text-xs font-semibold text-rose-600">{err}</p>}
    </div>
  );
}

/**
 * Avtomatik uzatma: balansdan (PS Plus-dakı kimi) və ya yadda saxlanmış kartdan (admin açıb olanda). Vaxtı
 * çatanda gündəlik cron tutur (lib/abunelik/autoRenew.ts) — burada yalnız seçim saxlanılır, pul tutulmur.
 * Kart seçimi AÇIQ razılıq tələb edir: məbləğ + kart + vaxt yazılmış checkbox, sonra "Təsdiqlə" (server məbləği
 * yenidən yoxlayır və razılıq məbləği kimi saxlayır — CRM qiyməti bahalaşsa kartdan tutulmur).
 */
function CrmAutoRenewControl({
  item,
  options,
  state,
  walletCents,
  onChange,
}: {
  item: Item;
  options: Option[];
  state: AutoRenewState | undefined;
  walletCents: number;
  onChange: (ref: string, state: AutoRenewState) => void;
}) {
  const savedCards = useSavedCards();
  const activeCards = savedCards.cards.filter((c) => c.status === "ACTIVE");
  const cardsOn = savedCards.enabled;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const enabled = !!state?.enabled;
  const savedSource: AutoRenewSource = state?.source ?? "WALLET";
  const savedMonths = state && options.some((o) => o.months === state.months) ? state.months : options[0].months;

  // Kartla açmaq / dəyişmək üçün qaralama — "Təsdiqlə" basılana qədər serverə getmir.
  const [draft, setDraft] = useState<{ months: number; cardId: string | null } | null>(null);
  const [consent, setConsent] = useState(false);
  const defaultCardId =
    (state?.cardId && activeCards.some((c) => c.id === state.cardId) ? state.cardId : null) ??
    (savedCards.preferredCardId && activeCards.some((c) => c.id === savedCards.preferredCardId) ? savedCards.preferredCardId : null) ??
    activeCards[0]?.id ??
    null;
  const openDraft = (patch?: Partial<{ months: number; cardId: string | null }>) => {
    setConsent(false);
    setErr(null);
    setDraft({ months: savedMonths, cardId: defaultCardId, ...patch });
  };
  // Bank səhifəsindən bu abunəlik üçün qayıdılıb (?kart=ok&uzat=<ref>) — kart razılığı paneli açıq gəlsin.
  const returnedCardReady =
    savedCards.returnRef === item.ref &&
    !!savedCards.preferredCardId &&
    activeCards.some((c) => c.id === savedCards.preferredCardId);
  useEffect(() => {
    if (returnedCardReady && !enabled && draft == null) openDraft({ cardId: savedCards.preferredCardId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnedCardReady]);

  const months = draft?.months ?? savedMonths;
  const option = options.find((o) => o.months === months) ?? options[0];
  const walletCharge = walletRenewalCharge(option.priceAzn).chargeCents;
  const cardCharge = renewalCharge(option.priceAzn).chargeCents;
  const showCard = draft != null || (enabled && savedSource === "CARD");
  const charge = showCard ? cardCharge : walletCharge;
  const short = enabled && savedSource === "WALLET" && draft == null && walletCharge > walletCents;
  const savedCard = savedCards.cards.find((c) => c.id === state?.cardId);
  const draftCard = activeCards.find((c) => c.id === draft?.cardId);

  const post = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/abunelik/auto-renew", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: item.ref, ...payload }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setErr(json?.error || "Yadda saxlanmadı. Yenidən cəhd et.");
        if (json?.code === "PRICE_CHANGED" || json?.code === "CARD") savedCards.reload();
        return null;
      }
      return json as { enabled: boolean; months?: number; source?: AutoRenewSource; approvedChargeCents?: number | null };
    } finally {
      setBusy(false);
    }
  };

  const saveWallet = async (nextEnabled: boolean, nextMonths: number) => {
    const r = await post({ enabled: nextEnabled, months: nextMonths, source: "WALLET" });
    if (!r) return;
    setDraft(null);
    onChange(item.ref, {
      ...(state ?? { lastAttemptAt: null }),
      enabled: nextEnabled,
      months: nextMonths,
      lastError: null,
      source: nextEnabled ? "WALLET" : savedSource,
      cardId: nextEnabled ? null : (state?.cardId ?? null),
      approvedChargeCents: nextEnabled ? null : (state?.approvedChargeCents ?? null),
      noticeSentAt: null,
    });
  };

  const disable = async () => {
    const r = await post({ enabled: false, months: savedMonths, source: savedSource });
    if (!r) return;
    setDraft(null);
    onChange(item.ref, { ...(state ?? { lastAttemptAt: null, months: savedMonths }), enabled: false, lastError: null });
  };

  const confirmCard = async () => {
    if (!draft?.cardId || !consent) return;
    const r = await post({
      enabled: true,
      months: draft.months,
      source: "CARD",
      cardId: draft.cardId,
      consent: true,
      consentVersion: AUTO_CHARGE_CONSENT_VERSION,
      expectedChargeCents: cardCharge,
    });
    if (!r) return;
    onChange(item.ref, {
      lastAttemptAt: state?.lastAttemptAt ?? null,
      enabled: true,
      months: draft.months,
      lastError: null,
      source: "CARD",
      cardId: draft.cardId,
      approvedChargeCents: r.approvedChargeCents ?? cardCharge,
      noticeSentAt: null,
    });
    setDraft(null);
    setConsent(false);
  };

  const endIso = item.endDate;
  const chargeDate =
    endIso && !Number.isNaN(new Date(endIso).getTime())
      ? new Date(new Date(endIso).getTime() - AUTO_RENEW_DAYS_BEFORE * 86400000).toISOString()
      : null;
  const errorShown =
    state?.lastError && state.lastError !== "BALANCE" && (enabled || state.lastError === "CARD" || state.lastError === "CARD_DECLINED")
      ? state.lastError
      : null;

  return (
    <div className="mt-4 rounded-2xl border border-zinc-200 p-3 dark:border-white/10">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-black text-zinc-900 dark:text-white">{cardsOn ? "Avtomatik uzat" : "Balansdan avtomatik uzat"}</p>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            {enabled && savedSource === "CARD"
              ? `Bitməyə ${AUTO_RENEW_DAYS_BEFORE} gün qalmış ${savedCard?.label ?? "kart"} kartından ${fmtCents(state?.approvedChargeCents ?? cardCharge)} tutulur, ${monthsLabel(savedMonths)} uzanır. Tutmadan əvvəl WhatsApp-da xəbər veririk.`
              : enabled
                ? `Bitməyə ${AUTO_RENEW_DAYS_BEFORE} gün qalmış balansdan ${fmtCents(walletCharge)} (${CART_SERVICE_FEE_PCT}% xidmət haqqı daxil) tutulur, ${monthsLabel(savedMonths)} uzanır.`
                : "Vaxtı çatanda özü uzansın — hər dəfə ödəmək lazım olmasın."}
          </p>
        </div>
        <Switch
          checked={enabled}
          busy={busy}
          label="Avtomatik uzat"
          onClick={() => {
            if (enabled) void disable();
            else if (draft) setDraft(null);
            else if (cardsOn && savedSource === "CARD") openDraft();
            else void saveWallet(true, savedMonths);
          }}
        />
      </div>

      {cardsOn && (enabled || draft) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" role="radiogroup" aria-label="Ödəniş üsulu">
          <span className="text-zinc-600 dark:text-zinc-400">Ödəniş:</span>
          {(["WALLET", "CARD"] as const).map((src) => {
            const on = draft ? src === "CARD" : savedSource === src;
            return (
              <button
                key={src}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy}
                onClick={() => {
                  if (src === "WALLET") void saveWallet(true, months);
                  else if (!draft) openDraft();
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-black transition ${
                  on
                    ? "bg-violet-600 text-white"
                    : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-200 dark:hover:bg-white/15"
                }`}
              >
                {src === "WALLET" ? "Balansdan" : "Kartdan"}
              </button>
            );
          })}
        </div>
      )}

      {(enabled || draft) && options.length > 1 && (
        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-zinc-600 dark:text-zinc-400">Hər dəfə:</span>
          <select
            value={months}
            disabled={busy}
            onChange={(e) => {
              const m = Number(e.target.value);
              if (draft) setDraft({ ...draft, months: m });
              else if (savedSource === "CARD") openDraft({ months: m });
              else void saveWallet(true, m);
            }}
            className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm font-bold text-zinc-900 outline-none focus:border-violet-500 dark:border-white/10 dark:bg-zinc-900 dark:text-white"
          >
            {options.map((o) => (
              <option key={o.months} value={o.months}>
                {monthsLabel(o.months)} — {fmtCents(showCard ? renewalCharge(o.priceAzn).chargeCents : walletRenewalCharge(o.priceAzn).chargeCents)}
              </option>
            ))}
          </select>
        </label>
      )}

      {draft && (
        <div className="mt-3 space-y-3 rounded-2xl bg-violet-500/[0.06] p-3 ring-1 ring-violet-500/25">
          {activeCards.length === 0 ? (
            <>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">Əvvəlcə kart əlavə et — sonra bu abunəlik üçün təsdiqləyəcəksən.</p>
              <AddCardButton returnRef={item.ref} compact />
            </>
          ) : (
            <>
              {activeCards.length > 1 && (
                <label className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-zinc-600 dark:text-zinc-400">Kart:</span>
                  <select
                    value={draft.cardId ?? ""}
                    onChange={(e) => {
                      setConsent(false);
                      setDraft({ ...draft, cardId: e.target.value });
                    }}
                    className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm font-bold text-zinc-900 outline-none focus:border-violet-500 dark:border-white/10 dark:bg-zinc-900 dark:text-white"
                  >
                    {activeCards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                        {c.cardName ? ` · ${c.cardName}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <ConsentCheckbox
                key={`${draft.cardId}:${draft.months}`}
                checked={consent}
                onChange={setConsent}
                text={autoChargeConsentText({
                  title: item.title,
                  months: draft.months,
                  chargeCents: cardCharge,
                  card: draftCard?.label ?? "seçilmiş",
                })}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!consent || busy || !draft.cardId}
                  onClick={() => void confirmCard()}
                  className="inline-flex items-center gap-2 rounded-full bg-violet-600 px-4 py-2 text-sm font-black text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Təsdiqlə — {fmtCents(cardCharge)}
                </button>
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  className="rounded-full px-3 py-2 text-sm font-bold text-zinc-500 transition hover:bg-zinc-100 dark:hover:bg-white/10"
                >
                  Ləğv et
                </button>
                <AddCardButton returnRef={item.ref} compact />
              </div>
            </>
          )}
        </div>
      )}

      {enabled && savedSource === "CARD" && !draft && chargeDate && (
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          Növbəti ödəniş: ~{fmtDate(chargeDate)} · {fmtCents(state?.approvedChargeCents ?? cardCharge)}
          {state?.noticeSentAt ? " · xəbərdarlıq göndərilib" : ""}
        </p>
      )}
      {short && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-500/30 dark:text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            Balans çatmır: {fmtCents(charge)} lazımdır, balansında {fmtCents(walletCents)} var.
          </span>
          <Link
            href="/profile/wallet"
            className="shrink-0 rounded-full bg-rose-600 px-3 py-1.5 font-black text-white transition hover:bg-rose-500"
          >
            Balansı artır
          </Link>
        </div>
      )}
      {errorShown && !draft && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{AUTO_RENEW_ERROR_NOTE[errorShown]}</p>
          {errorShown === "PRICE_UP" && cardsOn && (
            <button
              type="button"
              onClick={() => openDraft()}
              className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-black text-amber-800 transition hover:bg-amber-500/25 dark:text-amber-200"
            >
              Yeni məbləği təsdiqlə
            </button>
          )}
        </div>
      )}
      {err && <p className="mt-2 text-xs font-semibold text-rose-600">{err}</p>}
    </div>
  );
}

function SubscriptionCard({
  item,
  openRenewal,
  onPay,
  paying,
  focused = false,
  focusMode = "renew",
  tickets = [],
  autoRenew,
  walletCents,
  onAutoRenewChange,
  onProfileNameSaved,
}: {
  item: Item;
  openRenewal: Renewal | null;
  onPay: (item: Item, option: Option, payWith: PayWith) => void;
  paying: boolean;
  /** WhatsApp ödəniş linki (?uzat=<ref>) və ya Kömək-dən keçid (?bax=<ref>) bu abunəlik üçündür — kart vurğulanır */
  focused?: boolean;
  /** "renew" — uzatma ipucu; "view" — giriş məlumatları açıq gəlir (Kömək → "Giriş məlumatlarına bax") */
  focusMode?: "renew" | "view";
  /** Bu karta aid CRM müraciətləri (hesab problemi və ya müştəri bileti) */
  tickets?: SupportTicket[];
  autoRenew: AutoRenewState | undefined;
  walletCents: number;
  onAutoRenewChange: (ref: string, state: AutoRenewState) => void;
  onProfileNameSaved: () => void;
}) {
  const options = useMemo(() => item.renewal?.options ?? [], [item.renewal?.options]);
  const [selected, setSelected] = useState<number | null>(options[0]?.months ?? null);
  const [showCreds, setShowCreds] = useState(focused && focusMode === "view");
  const [showPayments, setShowPayments] = useState(false);
  const payments = item.payments ?? [];
  const lastPayment = payments[0] ?? null;
  useEffect(() => {
    if (selected != null && !options.some((o) => o.months === selected)) setSelected(options[0]?.months ?? null);
  }, [options, selected]);
  const option = options.find((o) => o.months === selected) ?? null;
  // Server (/api/abunelik/renew) eyni funksiyalarla hesablayır — düymədəki məbləğ tutulanla üst-üstə düşür.
  const charge = option ? renewalCharge(option.priceAzn) : null;
  // Balansdan: qiymət + 3%, kartın 5 ₼ minimumu yoxdur (avtomatik uzatma ilə eyni)
  const walletCharge = option ? walletRenewalCharge(option.priceAzn).chargeCents : null;
  const walletEnough = walletCharge != null && walletCents >= walletCharge;
  // Balansda pul var, amma çatmır → kartla YALNIZ çatmayan hissə (qalanı balansdan)
  const split = walletCharge != null && !walletEnough ? splitTopUp(walletCharge, walletCents) : null;
  // Balansdan ödəniş bank səhifəsiz dərhal gedir — təsadüfi klik olmasın deyə bir təsdiq addımı
  const [confirmWallet, setConfirmWallet] = useState(false);
  useEffect(() => setConfirmWallet(false), [selected]);
  // Ödəniş bitdi (uğurlu və ya xəta) → təsdiq qutusu bağlansın, köhnə balansla yenidən basılmasın
  const wasPaying = useRef(paying);
  useEffect(() => {
    if (wasPaying.current && !paying) setConfirmWallet(false);
    wasPaying.current = paying;
  }, [paying]);
  const creds = item.credentials;
  const hasCreds = !!creds && Object.values(creds).some(Boolean);
  const blocked = openRenewal ? "OPEN_RENEWAL" : item.blockedReason;
  const canRenew = !blocked && options.length > 0;
  const subtitleLabel = SUBTITLE_LABEL[item.kind];
  const brand = subBrandOf(item.title, item.category);
  const guide = crmLoginGuide(item.kind, brand, item.title, creds);
  // "Problem var?" → Kömək bu abunəlik seçilmiş halda (cihaz → ekranda nə görürsən → video); WhatsApp mesajı orada.
  const problemHref = helpHref({ ref: item.ref, service: helpServiceOf(item.title, item.category) });

  return (
    <article
      id={`abunelik-${item.ref}`}
      className={`${card} scroll-mt-28 ${focused ? "ring-2 ring-violet-500 dark:ring-violet-400" : ""}`}
    >
      {focused && focusMode === "renew" && canRenew && (
        <p className="mb-3 text-sm font-bold text-violet-700 dark:text-violet-300">
          Müddəti seç, balansdan və ya kartla ödə — abunəliyin dərhal uzadılır.
        </p>
      )}
      <CardIssueNotice kind={item.kind} problem={item.status === "EXPIRED" ? null : item.problem} tickets={tickets} />
      <CrmRefundNotice refund={item.refund} />
      <div className="flex items-start gap-3">
        <SubBrandIcon brand={brand} />
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-black leading-tight text-zinc-900 dark:text-white sm:text-lg">{item.title}</h3>
          {item.subtitle && (
            <p className="mt-0.5 truncate text-sm text-zinc-500 dark:text-zinc-400">
              {subtitleLabel ? `${subtitleLabel}: ` : ""}
              {item.subtitle}
            </p>
          )}
          {item.endDate && (
            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-400">
              <CalendarClock className="h-4 w-4 shrink-0" aria-hidden />
              {item.status === "EXPIRED" ? "Bitib" : "Bitir"}:
              <span className="font-bold text-zinc-900 dark:text-white">{fmtDate(item.endDate)}</span>
            </p>
          )}
          {lastPayment && (
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-zinc-600 dark:text-zinc-400">
              <Receipt className="h-4 w-4 shrink-0" aria-hidden />
              Son ödəniş:
              <span className="font-bold tabular-nums text-zinc-900 dark:text-white">{fmtDate(lastPayment.paidAt)}</span>
              <span aria-hidden>·</span>
              <span className="font-bold tabular-nums text-zinc-900 dark:text-white">
                {fmtCents(Math.round(lastPayment.amountAzn * 100))}
              </span>
            </p>
          )}
        </div>
        <DaysLeft {...daysOf(item)} />
      </div>

      <div className="mt-4">
          <div className="flex flex-wrap gap-2">
            {hasCreds && (
              <button
                type="button"
                onClick={() => setShowCreds((v) => !v)}
                aria-expanded={showCreds}
                className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-800 transition hover:border-violet-400/60 dark:border-white/10 dark:text-zinc-100"
              >
                <KeyRound className="h-4 w-4 text-violet-600 dark:text-violet-300" aria-hidden />
                Giriş məlumatları
                <ChevronDown className={`h-4 w-4 transition ${showCreds ? "rotate-180" : ""}`} aria-hidden />
              </button>
            )}
            {payments.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPayments((v) => !v)}
                aria-expanded={showPayments}
                className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-800 transition hover:border-violet-400/60 dark:border-white/10 dark:text-zinc-100"
              >
                <Receipt className="h-4 w-4 text-violet-600 dark:text-violet-300" aria-hidden />
                Ödənişlər
                <span className="rounded-md bg-zinc-100 px-1.5 text-xs tabular-nums text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
                  {payments.length}
                </span>
                <ChevronDown className={`h-4 w-4 transition ${showPayments ? "rotate-180" : ""}`} aria-hidden />
              </button>
            )}
            <ProblemLink href={problemHref} />
            {/* Rəy — hazırlanan (PENDING) abunəliyə yox; bitmişə yazmaq olar. */}
            {canReviewSubscription(item.status) && <SubscriptionReviewButton subscriptionRef={item.ref} title={item.title} />}
          </div>
          {/* Netflix otağı: master hesabın poçtuna gələn kodlar (CRM, son 15 dəq.) — müştəri bizə yazmadan görür.
              Hesabın poçtu sistemə qoşulmayıbsa (CRM "manual") kod heç vaxt gəlmir — blok yerinə "adminə yaz". */}
          {item.kind === "SLOT" && brand === "netflix" && item.status !== "EXPIRED" && (
            <div className="mt-2">
              {item.netflixCodes === "manual" ? (
                <NetflixCodeManualNotice
                  message={netflixCodeRequestMessage({
                    title: item.title,
                    account: [creds?.email, creds?.profile ? `profil ${creds.profile}` : item.subtitle].filter(Boolean).join(" · ") || null,
                  })}
                />
              ) : (
                <NetflixCodesBox itemRef={item.ref} />
              )}
            </div>
          )}
          {item.profileName && (
            <div className="mt-2 space-y-2">
              {item.profileName.tvAuto && <NetflixTvAutoGuide kabinet={creds?.profile ?? item.subtitle ?? "öz kabinetin"} />}
              <NetflixProfileName
                itemRef={item.ref}
                current={creds?.profile ?? item.subtitle ?? "—"}
                unknown={item.profileName.unknown}
                onSaved={onProfileNameSaved}
              />
            </div>
          )}
          {showPayments && <PaymentHistory payments={payments} />}
          {hasCreds && showCreds && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {creds!.email && <CopyField label="E-poçt" value={creds!.email} />}
              {creds!.password && <CopyField label="Şifrə" value={creds!.password} secret />}
              {creds!.profile && <CopyField label="Profil" value={creds!.profile} />}
              {creds!.pin && <CopyField label="PIN" value={creds!.pin} secret />}
              {creds!.plan && <CopyField label="Plan" value={creds!.plan} />}
              {item.passwordInfo && <PasswordHistory info={item.passwordInfo} />}
            </div>
          )}
          {guide.length > 0 && (
            <div className="mt-3">
              <LoginGuide steps={guide} />
            </div>
          )}
      </div>

      {item.renewal && (
        <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-white/10">
          {/* Avtomatik uzatma açıqdırsa seçim lazım deyil — balansdan özü uzanır, CRM sual göndərmir. */}
          {item.renewalPlan && !openRenewal && !autoRenew?.enabled && <RenewalPlanControl item={item} />}
          {openRenewal ? (
            <p className="flex items-center gap-2 text-sm font-semibold text-sky-700 dark:text-sky-300">
              <Loader2 className="h-4 w-4 animate-spin" /> Uzadılır… ({openRenewal.orderCode})
            </p>
          ) : canRenew ? (
            <>
              {/* "Uzat" — "Yenilə" siyahını yeniləyən düymə ilə qarışırdı. */}
              <p className="text-sm font-black text-zinc-900 dark:text-white">Uzat</p>
              <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-5">
                {options.map((o) => {
                  const active = o.months === selected;
                  const saving = savingPct(options, o);
                  return (
                    <button
                      key={o.months}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelected(o.months)}
                      className={`relative rounded-xl border px-2 py-2.5 text-center transition ${
                        active
                          ? "border-violet-500 bg-violet-500/10 ring-1 ring-violet-500"
                          : "border-zinc-200 hover:border-violet-400/50 dark:border-white/10"
                      }`}
                    >
                      {saving > 0 && (
                        <span className="absolute -top-2 right-1.5 rounded-md bg-emerald-500 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-white">
                          −{saving}%
                        </span>
                      )}
                      <span className="block text-sm font-black text-zinc-900 dark:text-white">{monthsLabel(o.months)}</span>
                      <span className="mt-0.5 block text-xs font-semibold tabular-nums text-zinc-600 dark:text-zinc-400">
                        {o.priceAzn.toFixed(2)} ₼
                      </span>
                    </button>
                  );
                })}
              </div>
              {option && (
                <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
                  Yeni bitmə tarixi: <span className="font-bold text-zinc-900 dark:text-white">{fmtDate(option.newEndDate)}</span>
                </p>
              )}
              {confirmWallet && walletEnough && option && walletCharge != null ? (
                <div className="mt-3 rounded-2xl border border-violet-300 bg-violet-50 p-3 dark:border-violet-500/40 dark:bg-violet-500/10">
                  <p className="text-sm text-zinc-800 dark:text-zinc-100">
                    Balansından <span className="font-black tabular-nums">{fmtCents(walletCharge)}</span> tutulacaq,{" "}
                    {item.title} {monthsLabel(option.months)} uzanacaq (yeni bitmə tarixi {fmtDate(option.newEndDate)}).
                  </p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={paying}
                      onClick={() => onPay(item, option, "wallet")}
                      className={primaryBtn}
                    >
                      {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                      Təsdiqlə və ödə
                    </button>
                    <button type="button" disabled={paying} onClick={() => setConfirmWallet(false)} className={secondaryBtn}>
                      Ləğv et
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {/* Balans çatırsa əsas yol balansdır (bank səhifəsi yoxdur, 5 ₼ minimumu yoxdur) */}
                  <button
                    type="button"
                    disabled={!option || paying || !walletEnough}
                    onClick={() => setConfirmWallet(true)}
                    className={`${walletEnough ? primaryBtn : secondaryBtn} flex-col !gap-0`}
                  >
                    <span>{walletCharge != null ? `${fmtCents(walletCharge)} balansdan ödə` : "Balansdan ödə"}</span>
                    <span className="text-[11px] font-semibold opacity-80">Balans: {fmtCents(walletCents)}</span>
                  </button>
                  {split ? (
                    <button
                      type="button"
                      disabled={!option || paying}
                      onClick={() => option && onPay(item, option, "split")}
                      className={`${primaryBtn} flex-col !gap-0`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        {fmtCents(split.topUpCents)} kartla ödə
                      </span>
                      <span className="text-[11px] font-semibold opacity-80">+ balansdan {fmtCents(split.fromBalanceCents)}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!option || paying}
                      onClick={() => option && onPay(item, option, "card")}
                      className={walletEnough ? secondaryBtn : primaryBtn}
                    >
                      {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      {charge ? `${fmtCents(charge.chargeCents)} kartla ödə` : "Müddət seç"}
                    </button>
                  )}
                </div>
              )}
              {option && walletCharge != null && !walletEnough && split && (
                <p className="mt-2 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Balansındakı {fmtCents(split.fromBalanceCents)} çıxılır — kartla yalnız çatmayan hissəni ödəyirsən.
                  {split.leftoverCents > 0 && ` Kartla minimum 5 ₼ olduğu üçün ${fmtCents(split.leftoverCents)} balansında qalacaq.`}
                </p>
              )}
              {option && walletCharge != null && !walletEnough && !split && (
                <p className="mt-2 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Balansdan ödəmək üçün daha {fmtCents(walletCharge - walletCents)} lazımdır —{" "}
                  <Link href="/profile/wallet" className="font-bold text-violet-700 underline dark:text-violet-300">
                    balansı artır
                  </Link>
                </p>
              )}
              {/* Xidmət haqqı ödənişdən ƏVVƏL görünməlidir (CLAUDE.md) — 3 sətirlik cədvəl əvəzinə bir sətir. */}
              {charge && (
                <p className="mt-2 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  {split ? `Cəmi ${fmtCents(walletCharge ?? 0)}: ` : ""}
                  {fmtCents(charge.priceCents)} + {fmtCents(charge.serviceFeeCents)} xidmət haqqı ({CART_SERVICE_FEE_PCT}%)
                  {item.renewal.mode ? ` · ${MODE_NOTE[item.renewal.mode]}` : ""}
                </p>
              )}
              {charge && charge.topUpCents > 0 && !split && (
                <p className="mt-1 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Kartla ödəsən minimum {fmtCents(charge.chargeCents)} tutulur — {fmtCents(charge.topUpCents)} balansına qayıdır.
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              {BLOCKED_NOTE[blocked ?? "NOT_RENEWABLE"] ?? BLOCKED_NOTE.NOT_RENEWABLE}
              {blocked === "SALES_CLOSED" && (
                <>
                  {" "}
                  <Link href="/streaming/netflix" className="font-bold text-violet-700 underline dark:text-violet-300">
                    Netflix paketlərinə bax
                  </Link>
                </>
              )}
            </p>
          )}
          {options.length > 0 && (
            <CrmAutoRenewControl
              item={item}
              options={options}
              state={autoRenew}
              walletCents={walletCents}
              onChange={onAutoRenewChange}
            />
          )}
        </div>
      )}
    </article>
  );
}

/**
 * `mode="profile"` — /profile/abunelikler: daxil olmuş istifadəçinin BÜTÜN abunəlikləri bir siyahıda — saytdan
 *   alınanlar (`siteCards`, server-də render olunmuş kartlar) + CRM-dəkilər, ən tez bitən yuxarıda; üstündə xülasə
 *   ("Netflix 4 gün sonra bitir → Uzat"). Nömrəsi təsdiqlənməyibsə (və ya müddəti keçibsə) CRM hissəsi üçün
 *   WhatsApp kodu ilə ÖZ hesabına bağlayır (`attach`) — sayt kartları onda da görünür.
 * `mode="login"` — /abunelik: nömrə + WhatsApp kodu ilə sayta giriş, sonra profilə keçid. Data göstərmir.
 */
export default function AbunelikClient({
  mode,
  initialVerified,
  defaultPhone = "",
  siteCards = [],
}: {
  mode: "profile" | "login";
  initialVerified: boolean;
  defaultPhone?: string;
  siteCards?: SiteCardSlot[];
}) {
  const isProfile = mode === "profile";
  const [phase, setPhase] = useState<"phone" | "code" | "list">(isProfile && initialVerified ? "list" : "phone");
  // Nömrə HƏMİŞƏ ölkə kodu ilə gedir (default +994) — seçici + yerli hissə → `composePhone`.
  const [country, setCountry] = useState<CountryCode>(() => splitPhone(defaultPhone).country);
  const [phone, setPhone] = useState(() => splitPhone(defaultPhone).local);
  const fullPhone = composePhone(country, phone);
  const [code, setCode] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [ambiguous, setAmbiguous] = useState(false);

  const [data, setData] = useState<ListData | null>(null);
  const [loading, setLoading] = useState(false);
  const [payingRef, setPayingRef] = useState<string | null>(null);
  const [payBanner, setPayBanner] = useState<{ kind: "ok" | "err" | "done"; text: string; txId?: string; depositId?: string } | null>(null);
  const [focusRef, setFocusRef] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState<"renew" | "view">("renew");
  const [autoRenew, setAutoRenew] = useState<Record<string, AutoRenewState>>({});
  const [cards, setCards] = useState<SavedCardView[]>([]);
  const [cardReturn, setCardReturn] = useState<{ cardId: string | null; ref: string | null } | null>(null);
  const pollRef = useRef(0);
  useEffect(() => {
    if (data?.cards) setCards(data.cards);
  }, [data?.cards]);
  const reloadCards = useCallback(async () => {
    const res = await fetch("/api/abunelik/cards", { cache: "no-store" }).catch(() => null);
    const json = res?.ok ? await res.json().catch(() => null) : null;
    if (json?.cards) setCards(json.cards as SavedCardView[]);
    return (json?.cards as SavedCardView[] | undefined) ?? null;
  }, []);
  useEffect(() => {
    if (data?.autoRenew) setAutoRenew(data.autoRenew);
  }, [data?.autoRenew]);
  const onAutoRenewChange = useCallback((ref: string, state: AutoRenewState) => {
    setAutoRenew((m) => ({ ...m, [ref]: state }));
  }, []);

  // Ödənişdən qayıdış: ?odenis=ugurlu|xeta&o=<txId>
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const odenis = sp.get("odenis");
    const tx = sp.get("o") || undefined;
    // Balans + kart (split): ?d=<deposit> — kartla çatmayan hissə balansa yüklənir, uzatma balansdan
    const dep = sp.get("d") || undefined;
    if (odenis === "ugurlu" && dep) setPayBanner({ kind: "ok", text: "Ödəniş qəbul edildi — balansdan uzadılır…", depositId: dep });
    else if (odenis === "ugurlu") setPayBanner({ kind: "ok", text: "Ödəniş qəbul edildi — yeniləmə emal olunur…", txId: tx });
    else if (odenis === "xeta" && dep) setPayBanner({ kind: "err", text: "Kartdan ödəniş alınmadı — balansına toxunulmayıb. Yenidən cəhd et." });
    else if (odenis === "xeta") setPayBanner({ kind: "err", text: "Ödəniş alınmadı. Kartdan pul tutulmayıbsa yenidən cəhd et." });
    // WhatsApp birbaşa giriş linkindən qayıdış (/abunelik/giris)
    if (sp.get("link") === "kohne") setError("Giriş linkinin vaxtı keçib. Nömrəni yazıb WhatsApp kodu ilə daxil ol.");
    if (sp.get("giris") === "coxlu") setAmbiguous(true);
    // CRM ödəniş xatırlatmasındakı link (?uzat=<ref>) — həmin abunəliyin kartı vurğulanır.
    // Kömək → "Giriş məlumatlarına bax" (?bax=<ref>) — kart vurğulanır, giriş məlumatları açıq gəlir.
    // Yalnız dəyər varsa yaz: aşağıda URL təmizlənir, effekt təkrar işləsə (dev StrictMode) boş URL fokusu silməsin.
    const bax = parseCardRef(sp.get("bax"));
    const focus = bax ?? parseRenewRef(sp.get("uzat"));
    if (focus) setFocusRef(focus);
    if (bax) setFocusMode("view");
    // Bank səhifəsindən qayıdış (kart əlavə et): ?kart=ok|xeta&c=<SavedCard.id>&uzat=<ref>
    const kart = sp.get("kart");
    if (kart === "ok") {
      setCardReturn({ cardId: sp.get("c"), ref: parseRenewRef(sp.get("uzat")) });
      setPayBanner({ kind: "done", text: "Kart əlavə olundu. Avtomatik uzatma üçün aşağıda təsdiqlə." });
    } else if (kart === "xeta") {
      setPayBanner({ kind: "err", text: "Kart əlavə olunmadı. Bank təsdiqi alınmayıbsa yenidən cəhd et — pul tutulmayıb." });
    }
    if (odenis || kart || sp.get("link") || sp.get("giris") || sp.get("uzat") || sp.get("bax")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/abunelik/subscriptions", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (res.status === 401) {
        setPhase("phone");
        setData(null);
        return null;
      }
      if (!res.ok) {
        setError(json?.error || "Abunəliklər yüklənmədi.");
        return null;
      }
      setError(null);
      setData(json as ListData);
      return json as ListData;
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (phase === "list") void load();
  }, [phase, load]);

  // Bankdan qayıdanda kart bir neçə saniyə "gözlənilir" ola bilər (callback gecikir) — 3 san. ara ilə yoxla.
  useEffect(() => {
    if (phase !== "list" || !cardReturn?.cardId || !data?.cardsEnabled) return;
    let tries = 0;
    let stop = false;
    const tick = async () => {
      const list = await reloadCards();
      const c = list?.find((x) => x.id === cardReturn.cardId);
      if (stop || (c && c.status !== "PENDING") || ++tries >= 8) {
        if (!stop && c?.status !== "ACTIVE") {
          setPayBanner({ kind: "err", text: "Kartın bank təsdiqi hələ gəlməyib. Bir az sonra səhifəni yenilə." });
        }
        return;
      }
      setTimeout(() => void tick(), 3000);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [phase, cardReturn, data?.cardsEnabled, reloadCards]);
  const savedCardsState = useMemo<SavedCardsState>(
    () => ({
      enabled: !!data?.cardsEnabled,
      cards,
      preferredCardId: cardReturn?.cardId ?? null,
      returnRef: cardReturn?.ref ?? null,
      reload: () => void load(true),
    }),
    [data?.cardsEnabled, cards, cardReturn, load],
  );

  // Ödənişdən sonra nəticəni izlə (5 san., ən çox 12 dəfə)
  useEffect(() => {
    if (phase !== "list" || payBanner?.kind !== "ok" || !payBanner.txId) return;
    pollRef.current = 0;
    const iv = setInterval(async () => {
      pollRef.current += 1;
      const d = await load(true);
      const r = d?.renewals.find((x) => x.paymentTransactionId === payBanner.txId);
      if (r && r.status !== "PENDING") {
        clearInterval(iv);
        setPayBanner(
          r.status === "SUCCESS"
            ? { kind: "done", text: `${r.title} yeniləndi${r.resultEndDate ? ` — yeni bitmə tarixi ${fmtDate(r.resultEndDate)}` : ""}. Təsdiq WhatsApp-a göndərildi.` }
            : { kind: "err", text: "Yeniləmə alınmadı — komandamız sizinlə əlaqə saxlayacaq, ödəniş geri qaytarılacaq." },
        );
      } else if (r && pollRef.current >= 3 && r.crmStatus && r.crmStatus !== "PROCESSING") {
        clearInterval(iv);
        setPayBanner({ kind: "done", text: "Ödəniş qəbul edildi. Yeniləmə hazır olan kimi WhatsApp-a təsdiq gələcək." });
      } else if (pollRef.current >= 12) {
        clearInterval(iv);
        setPayBanner({ kind: "done", text: "Ödəniş qəbul edildi. Yeniləmə hazır olan kimi WhatsApp-a təsdiq gələcək." });
      }
    }, 5000);
    return () => clearInterval(iv);
  }, [phase, payBanner?.kind, payBanner?.txId, load]);

  // Balans + kart: deposit → uzatma (3 san., ən çox 2 dəq.)
  useEffect(() => {
    if (phase !== "list" || payBanner?.kind !== "ok" || !payBanner.depositId) return;
    const depositId = payBanner.depositId;
    let n = 0;
    const REASON: Record<string, string> = {
      PRICE_CHANGED: "qiymət dəyişib",
      ALREADY_RENEWED: "abunəlik arada artıq uzadılıb",
      OPEN_RENEWAL: "bu abunəliyin yeniləməsi artıq emal olunur",
      BALANCE: "balans çatmadı",
      NOT_RENEWABLE: "abunəlik saytdan uzadıla bilmir",
      NOT_FOUND: "abunəlik tapılmadı",
    };
    const iv = setInterval(async () => {
      n += 1;
      const r = await fetch(`/api/wallet/topup-status?id=${encodeURIComponent(depositId)}`, { cache: "no-store" }).catch(() => null);
      const s = r && r.ok ? await r.json().catch(() => null) : null;
      const finish = (b: { kind: "done" | "err"; text: string }) => {
        clearInterval(iv);
        setPayBanner(b);
        void load(true);
        refreshSession();
      };
      if (s?.status === "FAILED") return finish({ kind: "err", text: "Kartdan ödəniş alınmadı — balansına toxunulmayıb. Yenidən cəhd et." });
      if (s?.status === "SUCCESS" && s.purposeState === "FAILED") {
        const why = REASON[String(s.purposeCode)] ?? "";
        return finish({
          kind: "err",
          text: `Kartla ödənən ${fmtCents(s.amountCents)} balansına yazıldı, amma uzatma alınmadı${why ? ` — ${why}` : ""}. Balansdan uzada bilərsən.`,
        });
      }
      if (s?.status === "SUCCESS" && s.purposeState === "DONE" && s.order) {
        if (s.order.status === "SUCCESS") {
          return finish({
            kind: "done",
            text: `${s.order.title} uzadıldı${s.order.resultEndDate ? ` — yeni bitmə tarixi ${fmtDate(s.order.resultEndDate)}` : ""}. Təsdiq WhatsApp-a göndərildi.`,
          });
        }
        if (s.order.status === "FAILED") {
          return finish({ kind: "err", text: `${s.order.title} uzadıla bilmədi — ${fmtCents(s.order.chargedCents)} balansına qaytarıldı. Bizə WhatsApp-da yaz.` });
        }
        if (n >= 4) return finish({ kind: "done", text: "Ödəniş qəbul edildi. Yeniləmə hazır olan kimi WhatsApp-a təsdiq gələcək." });
      }
      if (n >= 40) finish({ kind: "done", text: "Ödəniş qəbul edildi. Nəticə bir neçə dəqiqəyə görünəcək — səhifəni yenilə." });
    }, 3000);
    return () => clearInterval(iv);
  }, [phase, payBanner?.kind, payBanner?.depositId, load]);

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/abunelik/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: fullPhone, turnstileToken: captcha }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error || "Kod göndərilmədi.");
        if (json?.retryAfterSeconds) setResendIn(json.retryAfterSeconds);
        return;
      }
      setResendIn(json?.resendInSeconds ?? 45);
      setInfo("Nömrə sistemimizdə qeydiyyatdadırsa, WhatsApp-a 6 rəqəmli kod göndərildi.");
      setPhase("code");
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/abunelik/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: fullPhone, code, attach: isProfile }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error || "Kod yanlışdır.");
        return;
      }
      if (!isProfile) {
        // Sayta daxil olundu → hər şey profildədir
        window.location.href = typeof json?.redirect === "string" ? json.redirect : "/profile/abunelikler";
        return;
      }
      setInfo(null);
      setCode("");
      setPhase("list");
    } finally {
      setBusy(false);
    }
  };

  const startPayment = useCallback(
    async (item: Item, option: Option, payWith: PayWith) => {
      setPayingRef(item.ref);
      setError(null);
      try {
        const res = await fetch("/api/abunelik/renew", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ref: item.ref, months: option.months, expectedPriceAzn: option.priceAzn, payWith }),
        });
        const json = await res.json().catch(() => null);
        if (res.ok && json?.redirectUrl) {
          window.location.href = json.redirectUrl;
          return;
        }
        if (res.ok && json?.paidWith === "wallet") {
          // Balansdan: bank səhifəsi yoxdur — nəticə burada; Individual / PS hazırlanırsa kartdakı kimi izlənir.
          const paid = typeof json.chargedCents === "number" ? fmtCents(json.chargedCents) : "";
          if (json.status === "SUCCESS") {
            setPayBanner({
              kind: "done",
              text: `${item.title} uzadıldı${json.resultEndDate ? ` — yeni bitmə tarixi ${fmtDate(json.resultEndDate)}` : ""}. Balansından ${paid} tutuldu, təsdiq WhatsApp-a göndərildi.`,
            });
          } else if (json.status === "FAILED") {
            setPayBanner({
              kind: "err",
              text: json.refunded
                ? `${item.title} uzadıla bilmədi — ${paid} balansına qaytarıldı. Bizə WhatsApp-da yaz.`
                : `${item.title} uzadıla bilmədi — komandamız sizinlə əlaqə saxlayacaq, ödəniş geri qaytarılacaq.`,
            });
          } else {
            setPayBanner({ kind: "ok", text: `Balansından ${paid} tutuldu — yeniləmə emal olunur…`, txId: json.paymentTransactionId });
          }
          window.scrollTo({ top: 0, behavior: "smooth" });
          void load(true);
          refreshSession(); // header-dəki balans
          return;
        }
        if (json?.code === "PHONE_UNVERIFIED") {
          setPhase("phone");
          return;
        }
        setError(json?.error || "Ödəniş başlamadı. Yenidən cəhd et.");
        if (
          json?.code === "PRICE_CHANGED" ||
          json?.code === "OPEN_RENEWAL" ||
          json?.code === "MONTHS_UNAVAILABLE" ||
          json?.code === "LOW_BALANCE"
        ) {
          void load(true);
        }
      } finally {
        setPayingRef(null);
      }
    },
    [load],
  );

  // Siyahı gələndə vurğulanan karta sürüşdür (bir dəfə)
  const scrolledRef = useRef(false);
  useEffect(() => {
    if (!focusRef || scrolledRef.current || !data?.items.some((x) => x.ref === focusRef)) return;
    scrolledRef.current = true;
    document.getElementById(`abunelik-${focusRef}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusRef, data?.items]);

  const ticketsByRef = useMemo(() => {
    const m = new Map<string, SupportTicket[]>();
    for (const t of data?.tickets ?? []) {
      for (const ref of t.refs) m.set(ref, [...(m.get(ref) ?? []), t]);
    }
    return m;
  }, [data?.tickets]);

  const openByRef = useMemo(() => {
    const m = new Map<string, Renewal>();
    for (const r of data?.renewals ?? []) if (r.status === "PENDING" && !m.has(r.ref)) m.set(r.ref, r);
    return m;
  }, [data?.renewals]);

  // ── Vahid siyahı (profil): sayt kartları həmişə, CRM kartları siyahı yüklənəndə ──
  const crmLoaded = phase === "list" && !!data;
  const visibleSite = siteCards.filter((c) => !(crmLoaded && c.hideWhenCrmLoaded));
  const summaryEntries: SummaryEntry[] = [
    ...visibleSite.map((c) => c.summary),
    ...(crmLoaded ? data!.items.map((i) => crmSummaryEntry(i, autoRenew[i.ref], data!.walletCents ?? 0)) : []),
  ];
  const siteList = (
    <>
      {visibleSite.map((c) => (
        <div key={c.key}>{c.node}</div>
      ))}
    </>
  );

  // ── Giriş ekranları ──
  if (phase !== "list") {
    const form = (
      // Profildə bu, "Abunəliklərim" səhifəsinin bölməsidir (h2, tam en); /abunelik girişində mərkəzi kart (h1).
      <div className={isProfile ? `${card} max-w-xl` : `${card} mx-auto max-w-md`}>
        {isProfile ? (
          <h2 className="text-lg font-bold">WhatsApp ilə aldığın abunəliklər</h2>
        ) : (
          <h1 className="text-xl font-bold">Nömrə ilə daxil ol</h1>
        )}
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          {isProfile
            ? "Görmək və uzatmaq üçün WhatsApp nömrəni kodla təsdiqlə."
            : "WhatsApp nömrənə gələn kodla honsell.site hesabına daxil ol — abunəliklərin, giriş məlumatların və onlayn yeniləmə profilindədir."}
        </p>
        {!isProfile && ambiguous && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            Bu nömrəyə bir neçə hesab bağlıdır.{" "}
            <Link href="/login?next=/profile/abunelikler" className="font-bold underline">
              Nömrə və şifrə ilə daxil ol
            </Link>
            — şifrə hesabı ayırd edir.
          </p>
        )}
        {phase === "phone" ? (
          <form
            className="mt-5 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void sendCode();
            }}
          >
            <p className="text-sm font-semibold">WhatsApp nömrən</p>
            <PhoneField country={country} onCountryChange={setCountry} value={phone} onChange={setPhone} />
            <TurnstileWidget onToken={setCaptcha} action="abunelik" />
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <button type="submit" disabled={busy || fullPhone.replace(/\D/g, "").length < 10} className={primaryBtn}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Kod göndər
            </button>
            <p className="text-xs text-zinc-500">Kod bizimlə yazışdığın WhatsApp nömrəsinə gələcək.</p>
          </form>
        ) : (
          <form
            className="mt-5 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void verifyCode();
            }}
          >
            {info && <p className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-800 dark:bg-violet-500/10 dark:text-violet-200">{info}</p>}
            <label className="block text-sm font-semibold" htmlFor="abunelik-code">
              6 rəqəmli kod
            </label>
            <input
              id="abunelik-code"
              className={`${input} text-center font-mono text-2xl tracking-[0.4em]`}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              autoFocus
            />
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <button type="submit" disabled={busy || code.length !== 6} className={primaryBtn}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} {isProfile ? "Təsdiqlə" : "Daxil ol"}
            </button>
            <div className="flex items-center justify-between text-sm">
              <button
                type="button"
                className="font-semibold text-zinc-600 hover:underline dark:text-zinc-300"
                onClick={() => {
                  setPhase("phone");
                  setError(null);
                }}
              >
                Nömrəni dəyiş
              </button>
              <button
                type="button"
                disabled={resendIn > 0 || busy}
                onClick={() => void sendCode()}
                className="font-semibold text-violet-700 hover:underline disabled:text-zinc-400 disabled:no-underline dark:text-violet-300"
              >
                {resendIn > 0 ? `Yenidən göndər (${resendIn})` : "Kodu yenidən göndər"}
              </button>
            </div>
          </form>
        )}
      </div>
    );
    if (!isProfile || visibleSite.length === 0) return form;
    return (
      <div className="space-y-4">
        <SubscriptionSummary entries={summaryEntries} />
        <div className="space-y-3">{siteList}</div>
        {form}
      </div>
    );
  }

  const walletCents = data?.walletCents ?? 0;
  const rows: { key: string; order: [number, number]; node: ReactNode }[] = [
    ...visibleSite.map((c) => ({ key: c.key, order: listOrder(c.daysLeft, false), node: c.node })),
    ...(data?.items ?? []).map((item) => ({
      key: item.ref,
      order: listOrder(item.status === "EXPIRED" ? (item.daysLeft ?? -1) : item.daysLeft, item.status === "PENDING"),
      node: (
        <SubscriptionCard
          item={item}
          openRenewal={openByRef.get(item.ref) ?? null}
          onPay={startPayment}
          paying={payingRef === item.ref}
          focused={item.ref === focusRef}
          focusMode={focusMode}
          tickets={ticketsByRef.get(item.ref)}
          autoRenew={autoRenew[item.ref]}
          walletCents={walletCents}
          onAutoRenewChange={onAutoRenewChange}
          onProfileNameSaved={() => void load(true)}
        />
      ),
    })),
  ].sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]);

  // ── Siyahı ──
  return (
    <SavedCardsContext.Provider value={savedCardsState}>
    <div className="space-y-4">
      {/* Profildə ayrıca başlıq yoxdur — kartlar səhifənin "Abunəliklərim" siyahısının davamıdır. */}
      {isProfile ? (
        <h2 className="sr-only">WhatsApp ilə aldığın abunəliklər</h2>
      ) : (
        <h1 className="text-2xl font-bold">{data?.firstName ? `Salam, ${data.firstName}` : "Abunəliklərim"}</h1>
      )}

      {payBanner && (
        <div
          className={`rounded-xl px-4 py-3 text-sm font-semibold ${
            payBanner.kind === "err"
              ? "bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-200"
              : "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200"
          }`}
        >
          {payBanner.kind === "ok" && <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />}
          {payBanner.text}
        </div>
      )}
      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">{error}</p>}

      {isProfile && <SubscriptionSummary entries={summaryEntries} />}
      {/* Kartı siyahıda olmayan (hesab bağlanıb deaktiv edilib) geri ödənişlər — kartlı olanlar kartın üstündədir */}
      {isProfile && data && <CrmRefundsList refunds={(data.refunds ?? []).filter((r) => !data.items.some((i) => i.ref === r.ref))} />}

      {loading && !data ? (
        <>
          <div className="space-y-3">{siteList}</div>
          <div className={`${card} flex items-center justify-center gap-2 py-10 text-sm text-zinc-500`}>
            <Loader2 className="h-4 w-4 animate-spin" /> Yüklənir…
          </div>
        </>
      ) : data && rows.length === 0 ? (
        <div className={`${card} text-center`}>
          <p className="font-black text-zinc-900 dark:text-white">Hələ abunəliyin yoxdur</p>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Yeni abunəliyi aşağıdakı xidmətlərdən seç.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.key}>{r.node}</div>
          ))}
        </div>
      )}

      {/* Nömrə + siyahını təzələ + nömrəni dəyiş — əvvəl başlıqda iki düymə idi ("Yenilə" uzatma ilə qarışırdı). */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-sm text-zinc-500 dark:text-zinc-400">
        <span>
          WhatsApp nömrən: <span className="font-bold text-zinc-800 dark:text-zinc-200">{data?.phone ?? "—"}</span>
        </span>
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Siyahını təzələ"
            title="Siyahını təzələ"
            className="grid h-9 w-9 place-items-center rounded-full transition hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setPhase("phone");
            }}
            className="rounded-full px-3 py-2 font-bold text-violet-700 transition hover:bg-violet-500/10 dark:text-violet-300"
          >
            Nömrəni dəyiş
          </button>
        </span>
      </div>

      {isProfile && data && <SavedCardsPanel />}
    </div>
    </SavedCardsContext.Provider>
  );
}
