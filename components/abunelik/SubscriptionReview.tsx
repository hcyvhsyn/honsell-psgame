"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, Clock, Loader2, MessageSquareQuote, PenLine, Star, X } from "lucide-react";
import {
  REVIEW_INPUT_ERROR_TEXT,
  SUBSCRIPTION_REVIEW_MAX,
  SUBSCRIPTION_REVIEW_MIN,
  canEditReview,
  validateReviewInput,
  type SubscriptionReviewView,
} from "@/lib/subscriptionReviewShared";

/**
 * Profil → Abunəliklərim → kartda "Rəy yaz" (2026-12). Müştəri aldığı xidmət haqqında fikrini yazır →
 * `POST /api/abunelik/reviews` → admin təsdiqi (/admin/testimonials) → ana səhifə / /reyler.
 * Rəylər səhifədə bir dəfə (server-də) yüklənir və `SubscriptionReviewsProvider` ilə həm sayt kartlarına
 * (server node-ları), həm CRM kartlarına (`AbunelikClient`) çatır.
 */

type Ctx = {
  reviews: Record<string, SubscriptionReviewView>;
  save: (review: SubscriptionReviewView) => void;
};

const ReviewsContext = createContext<Ctx | null>(null);

export function SubscriptionReviewsProvider({
  initial,
  children,
}: {
  initial: Record<string, SubscriptionReviewView>;
  children: ReactNode;
}) {
  const [reviews, setReviews] = useState(initial);
  const save = useCallback((review: SubscriptionReviewView) => {
    setReviews((prev) => ({ ...prev, [review.ref]: review }));
  }, []);
  const value = useMemo(() => ({ reviews, save }), [reviews, save]);
  return <ReviewsContext.Provider value={value}>{children}</ReviewsContext.Provider>;
}

function Stars({ value, size = "h-3.5 w-3.5" }: { value: number; size?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} ulduz`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`${size} ${n <= value ? "fill-amber-400 text-amber-400" : "fill-zinc-200 text-zinc-300 dark:fill-zinc-700 dark:text-zinc-600"}`}
          aria-hidden
        />
      ))}
    </span>
  );
}

const pill =
  "inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-800 transition hover:border-amber-400/70 dark:border-white/10 dark:text-zinc-100";

/** Kartın düymə sırasında: rəy yoxdursa "Rəy yaz", varsa ulduzlar + vəziyyət (basanda bax / redaktə et). */
export function SubscriptionReviewButton({ subscriptionRef, title }: { subscriptionRef: string; title: string }) {
  const ctx = useContext(ReviewsContext);
  const [local, setLocal] = useState<SubscriptionReviewView | null>(null);
  const review = ctx?.reviews[subscriptionRef] ?? local;
  const [open, setOpen] = useState(false);

  const onSaved = (r: SubscriptionReviewView) => {
    if (ctx) ctx.save(r);
    else setLocal(r);
  };

  return (
    <>
      {review ? (
        <button type="button" onClick={() => setOpen(true)} className={pill}>
          <Stars value={review.rating} />
          {review.status === "PUBLISHED" ? (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Rəyin dərc olunub
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-300">
              <Clock className="h-4 w-4" aria-hidden /> Təsdiq gözləyir
            </span>
          )}
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={pill}>
          <PenLine className="h-4 w-4 text-amber-500" aria-hidden />
          Rəy yaz
        </button>
      )}
      {open && (
        <ReviewDialog
          subscriptionRef={subscriptionRef}
          title={title}
          review={review}
          onClose={() => setOpen(false)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}

function ReviewDialog({
  subscriptionRef,
  title,
  review,
  onClose,
  onSaved,
}: {
  subscriptionRef: string;
  title: string;
  review: SubscriptionReviewView | null;
  onClose: () => void;
  onSaved: (r: SubscriptionReviewView) => void;
}) {
  const editable = !review || canEditReview(review.status);
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [hover, setHover] = useState<number | null>(null);
  const [text, setText] = useState(review?.text ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [busy, onClose]);

  const len = text.trim().length;
  const shown = hover ?? rating;

  async function submit() {
    setError(null);
    const check = validateReviewInput({ rating, text });
    if (!check.ok) {
      setError(REVIEW_INPUT_ERROR_TEXT[check.error]);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/abunelik/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: subscriptionRef, rating: check.rating, text: check.text }),
      });
      const data = (await res.json().catch(() => ({}))) as { review?: SubscriptionReviewView; error?: string };
      if (!res.ok || !data.review) {
        setError(data.error ?? "Rəy göndərmək alınmadı.");
        return;
      }
      onSaved(data.review);
      setText(data.review.text);
      setSent(true);
    } catch {
      setError("İnternet bağlantısını yoxla və yenidən cəhd et.");
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <div
      className="honsell-review-dialog fixed inset-0 z-[140] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sub-review-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-2xl dark:bg-zinc-950 sm:max-w-md sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 p-5 dark:border-white/10">
          <div className="min-w-0">
            <p id="sub-review-title" className="text-base font-black text-zinc-900 dark:text-white">
              {sent ? "Təşəkkür edirik!" : review && !editable ? "Sənin rəyin" : review ? "Rəyini dəyiş" : "Rəy yaz"}
            </p>
            <p className="mt-0.5 truncate text-sm text-zinc-500 dark:text-zinc-400">{title}</p>
          </div>
          <button
            type="button"
            aria-label="Bağla"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl p-2 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {sent ? (
          <div className="space-y-4 p-5">
            <div className="flex items-start gap-3 rounded-2xl bg-emerald-500/10 p-4 text-sm text-emerald-800 ring-1 ring-emerald-500/30 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <p>Rəyin bizə çatdı. Yoxlanandan sonra saytda «Müştərilər nə deyir» bölməsində görünəcək.</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex w-full items-center justify-center rounded-2xl border border-zinc-300 px-4 py-3 text-sm font-black text-zinc-900 transition hover:border-violet-400/70 dark:border-white/15 dark:text-white"
            >
              Bağla
            </button>
          </div>
        ) : !editable && review ? (
          <div className="space-y-4 p-5">
            <Stars value={review.rating} size="h-5 w-5" />
            <p className="whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-200">{review.text}</p>
            {review.reply && (
              <div className="rounded-2xl bg-violet-500/10 p-4 ring-1 ring-violet-500/25">
                <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-violet-700 dark:text-violet-300">
                  <MessageSquareQuote className="h-4 w-4" aria-hidden /> Honsell cavabı
                </p>
                <p className="mt-1.5 whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-200">{review.reply}</p>
              </div>
            )}
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Rəyin saytda dərc olunub. Dəyişmək istəsən, bizə yaz.</p>
          </div>
        ) : (
          <div className="space-y-4 p-5">
            <div>
              <p className="text-sm font-bold text-zinc-900 dark:text-white">Xidmətdən nə dərəcədə razısan?</p>
              <div className="mt-2 flex items-center gap-1" onMouseLeave={() => setHover(null)}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onMouseEnter={() => setHover(n)}
                    onClick={() => setRating(n)}
                    aria-label={`${n} ulduz`}
                    aria-pressed={rating === n}
                    className="rounded-lg p-1 transition hover:scale-110"
                  >
                    <Star
                      className={`h-8 w-8 ${n <= shown ? "fill-amber-400 text-amber-400" : "fill-zinc-200 text-zinc-300 dark:fill-zinc-800 dark:text-zinc-700"}`}
                    />
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="text-sm font-bold text-zinc-900 dark:text-white">Fikrin</span>
              <textarea
                rows={5}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={SUBSCRIPTION_REVIEW_MAX}
                placeholder="Xidmət necədir? Giriş, keyfiyyət, dəstək — nə bəyəndin, nəyi yaxşılaşdıraq?"
                className="mt-1.5 w-full resize-none rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-base text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <span
                className={`mt-1 block text-right text-xs tabular-nums ${len < SUBSCRIPTION_REVIEW_MIN ? "text-zinc-400" : "text-emerald-600 dark:text-emerald-400"}`}
              >
                {len < SUBSCRIPTION_REVIEW_MIN ? `ən azı ${SUBSCRIPTION_REVIEW_MIN} simvol · ` : ""}
                {len}/{SUBSCRIPTION_REVIEW_MAX}
              </span>
            </label>
            {review?.reply && (
              <div className="rounded-2xl bg-violet-500/10 p-3 text-sm ring-1 ring-violet-500/25">
                <p className="text-xs font-black uppercase tracking-wide text-violet-700 dark:text-violet-300">Honsell cavabı</p>
                <p className="mt-1 whitespace-pre-line text-zinc-700 dark:text-zinc-200">{review.reply}</p>
              </div>
            )}
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Rəyin adınla saytda görünəcək — yoxlanandan sonra. Giriş məlumatlarını (şifrə, e-poçt) yazma.
            </p>
            {error && (
              <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm font-semibold text-rose-700 ring-1 ring-rose-500/30 dark:text-rose-200">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={submit}
              disabled={busy || rating === 0 || len < SUBSCRIPTION_REVIEW_MIN}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-3.5 text-sm font-black text-white transition hover:from-violet-500 hover:to-fuchsia-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {review ? "Yadda saxla" : "Rəyi göndər"}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(body, document.body);
}
