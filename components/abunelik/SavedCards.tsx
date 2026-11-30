"use client";

import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { CreditCard, Loader2, Plus, Trash2 } from "lucide-react";
import {
  AUTO_PAYMENT_TERMS_PATH,
  SAVED_CARD_CONSENT_TEXT,
  SAVED_CARD_CONSENT_VERSION,
  type SavedCardView,
} from "@/lib/savedCards/shared";

/**
 * Yadda saxlanmış kartlar (Profil → Abunəliklərim). Kart nömrəsini müştəri bankın / Epoint-in səhifəsində yazır —
 * bu komponentlər heç vaxt kart nömrəsi görmür, yalnız "•••• 1234". Server: /api/abunelik/cards.
 */
export type SavedCardsState = {
  enabled: boolean;
  cards: SavedCardView[];
  /** Bank səhifəsindən yenicə qayıdılan kart (?kart=ok&c=) — avtomatik uzatmada default seçilir. */
  preferredCardId: string | null;
  /** Kart hansı abunəliyin avtomatik uzatmasından əlavə olunub (?uzat=) — həmin kartın razılıq paneli açılır. */
  returnRef: string | null;
  reload: () => void;
};

export const SavedCardsContext = createContext<SavedCardsState>({
  enabled: false,
  cards: [],
  preferredCardId: null,
  returnRef: null,
  reload: () => {},
});

export const useSavedCards = () => useContext(SavedCardsContext);

/** Razılıq checkbox-u — əvvəlcədən işarəli DEYİL (açıq razılıq). */
export function ConsentCheckbox({
  checked,
  onChange,
  text,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  text: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-zinc-700 dark:text-zinc-300">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
      />
      <span>
        {text}{" "}
        <Link href={AUTO_PAYMENT_TERMS_PATH} target="_blank" className="font-bold text-violet-700 underline dark:text-violet-300">
          Avtomatik ödəniş şərtləri
        </Link>
      </span>
    </label>
  );
}

/** "+ Kart əlavə et" → razılıq → Epoint / bank səhifəsi (3-D Secure). Qayıdış: /profile/abunelikler?kart=ok. */
export function AddCardButton({ returnRef, compact = false }: { returnRef: string | null; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 font-black text-violet-700 transition hover:bg-violet-500/10 dark:text-violet-300 ${
          compact ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"
        }`}
      >
        <Plus className="h-4 w-4" aria-hidden /> Kart əlavə et
      </button>
    );
  }

  const start = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/abunelik/cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent: true, consentVersion: SAVED_CARD_CONSENT_VERSION, returnRef }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.redirectUrl) {
        setErr(json?.error || "Bank səhifəsi açılmadı. Yenidən cəhd et.");
        return;
      }
      window.location.href = json.redirectUrl;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl bg-zinc-50 p-3 ring-1 ring-zinc-200 dark:bg-white/[0.03] dark:ring-white/10">
      <p className="text-xs text-zinc-600 dark:text-zinc-400">
        Kart nömrəsini bankın təhlükəsiz səhifəsində yazacaqsan (3-D Secure). Bu addımda pul tutulmur.
      </p>
      <ConsentCheckbox checked={checked} onChange={setChecked} text={SAVED_CARD_CONSENT_TEXT} />
      {err && <p className="text-xs font-semibold text-rose-600">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!checked || busy}
          onClick={() => void start()}
          className="inline-flex items-center gap-2 rounded-full bg-violet-600 px-4 py-2 text-sm font-black text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Bank səhifəsinə keç
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setChecked(false);
          }}
          className="rounded-full px-3 py-2 text-sm font-bold text-zinc-500 transition hover:bg-zinc-100 dark:hover:bg-white/10"
        >
          Ləğv et
        </button>
      </div>
    </div>
  );
}

const STATUS_NOTE: Partial<Record<SavedCardView["status"], string>> = {
  PENDING: "Bank təsdiqi gözlənilir…",
  DECLINED: "Bank rədd etdi — işlədilmir",
};

/** Abunəliklərim-in altında: yadda saxlanmış kartlar + sil + əlavə et. */
export function SavedCardsPanel() {
  const { enabled, cards, reload } = useSavedCards();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!enabled) return null;

  const remove = async (c: SavedCardView) => {
    if (!window.confirm(`${c.label} kartını silək? Bu kartla açıq avtomatik uzatmalar söndürüləcək.`)) return;
    setBusyId(c.id);
    setErr(null);
    try {
      const res = await fetch(`/api/abunelik/cards?id=${encodeURIComponent(c.id)}`, { method: "DELETE" });
      const json = await res.json().catch(() => null);
      if (!res.ok) setErr(json?.error || "Kart silinmədi. Yenidən cəhd et.");
      reload();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="honsell-glow-card rounded-3xl p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <CreditCard className="h-5 w-5 text-violet-600 dark:text-violet-300" aria-hidden />
        <h3 className="font-black text-zinc-900 dark:text-white">Kartlarım</h3>
      </div>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        Avtomatik uzatma üçün. Kart nömrəsi bizdə saxlanılmır — kart Epoint ödəniş sistemindədir. Silinən kart bir daha
        işlədilmir.
      </p>
      {cards.length > 0 && (
        <ul className="mt-3 space-y-2">
          {cards.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between gap-3 rounded-2xl bg-zinc-50 px-3 py-2.5 ring-1 ring-zinc-200 dark:bg-white/[0.03] dark:ring-white/10"
            >
              <span className="min-w-0">
                <span className="font-black text-zinc-900 dark:text-white">{c.label}</span>
                {c.cardName && <span className="ml-2 text-xs text-zinc-500">{c.cardName}</span>}
                {STATUS_NOTE[c.status] && (
                  <span className="mt-0.5 block text-xs font-semibold text-amber-700 dark:text-amber-300">{STATUS_NOTE[c.status]}</span>
                )}
              </span>
              <button
                type="button"
                onClick={() => void remove(c)}
                disabled={busyId === c.id}
                aria-label={`${c.label} kartını sil`}
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-500/10 disabled:opacity-50"
              >
                {busyId === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Sil
              </button>
            </li>
          ))}
        </ul>
      )}
      {err && <p className="mt-2 text-xs font-semibold text-rose-600">{err}</p>}
      <div className="mt-3">
        <AddCardButton returnRef={null} />
      </div>
    </section>
  );
}
