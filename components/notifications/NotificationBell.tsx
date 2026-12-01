"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellRing, Check, Copy, KeyRound, RefreshCw, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { useSecondTicker } from "@/lib/useSecondTicker";
import type { NotificationsResponse, SiteNotification } from "@/lib/notifications/shared";

/**
 * Header 🔔 (2026-11-30) — Netflix kodları, abunəlik bitir/bitdi, şifrə dəyişdi, yeniləmə nəticəsi.
 * Data: GET /api/notifications (lib/notifications). Sorğu yalnız görünən tabda: panel açıqkən 5 san., aktiv
 * Netflix otağı olana 15 san. (kod TV-də istənəndən ~20–40 san. sonra gəlir), qalanına 60 san.
 * Yeni Netflix kodu gələndə brauzer icazə veribsə sistem bildirişi də göstərilir.
 */

const POLL_OPEN_MS = 5_000;
const POLL_NETFLIX_MS = 15_000;
const POLL_IDLE_MS = 60_000;

function leftLabel(expiresAt: string | undefined, now: number): string | null {
  if (!expiresAt) return null;
  const sec = Math.floor((new Date(expiresAt).getTime() - now) / 1000);
  if (sec <= 0) return null;
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")} qalıb`;
}

function ago(at: string, now: number): string {
  const min = Math.floor((now - new Date(at).getTime()) / 60_000);
  if (min < 1) return "indicə";
  if (min < 60) return `${min} dəq. əvvəl`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} saat əvvəl`;
  const d = Math.floor(h / 24);
  return `${d} gün əvvəl`;
}

const TONE_ICON: Record<SiteNotification["tone"], { icon: typeof Bell; cls: string }> = {
  info: { icon: Bell, cls: "bg-sky-500/15 text-sky-600 dark:text-sky-300" },
  success: { icon: Check, cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300" },
  warning: { icon: TriangleAlert, cls: "bg-amber-500/15 text-amber-600 dark:text-amber-300" },
  danger: { icon: TriangleAlert, cls: "bg-rose-500/15 text-rose-600 dark:text-rose-300" },
};

export default function NotificationBell() {
  const [data, setData] = useState<NotificationsResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("unsupported");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inFlight = useRef(false);
  const seenCodes = useRef<Set<string> | null>(null);
  const tick = useSecondTicker(open);
  const now = tick && tick > 0 ? tick : Date.now();

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) setPerm(Notification.permission);
  }, []);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as NotificationsResponse;
      // Yeni Netflix kodu → sistem bildirişi (ilk yükləmədə yox — köhnə kodlar üçün səs-küy olmasın)
      const codes = next.items.filter((n) => n.kind === "netflix_code");
      if (seenCodes.current) {
        const fresh = codes.filter((c) => !seenCodes.current!.has(c.id));
        if (fresh.length && "Notification" in window && Notification.permission === "granted") {
          for (const c of fresh) {
            try {
              new Notification(`${c.title}: ${c.code}`, { body: c.body, tag: c.id });
            } catch {
              /* bəzi mobil brauzerlər konstruktoru dəstəkləmir */
            }
          }
        }
      }
      seenCodes.current = new Set(codes.map((c) => c.id));
      setData(next);
    } catch {
      /* şəbəkə — növbəti sorğuda */
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  // İlk yükləmə + tab yenidən görünəndə
  useEffect(() => {
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const pollMs = open ? POLL_OPEN_MS : data?.hasNetflix ? POLL_NETFLIX_MS : POLL_IDLE_MS;
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, pollMs);
    return () => clearInterval(t);
  }, [pollMs, load]);

  // Kənara toxunuş / Escape bağlayır
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      void load();
      if (data && data.unread > 0) {
        setData({ ...data, unread: 0, readAt: new Date().toISOString() });
        void fetch("/api/notifications/read", { method: "POST" }).catch(() => undefined);
      }
    }
  }

  function copy(n: SiteNotification) {
    if (!n.code) return;
    navigator.clipboard?.writeText(n.code).then(
      () => {
        setCopied(n.id);
        setTimeout(() => setCopied((c) => (c === n.id ? null : c)), 1500);
      },
      () => undefined,
    );
  }

  async function askPermission() {
    if (!("Notification" in window)) return;
    try {
      setPerm(await Notification.requestPermission());
    } catch {
      /* ignore */
    }
  }

  const items = (data?.items ?? []).filter((n) => n.kind !== "netflix_code" || leftLabel(n.expiresAt, now) != null);
  const codes = items.filter((n) => n.kind === "netflix_code");
  const rest = items.filter((n) => n.kind !== "netflix_code");
  const unread = data?.unread ?? 0;
  const readAtMs = data?.readAt ? new Date(data.readAt).getTime() : -Infinity;
  const hasLiveCode = codes.length > 0;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={unread > 0 ? `Bildirişlər (${unread} yeni)` : "Bildirişlər"}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-[18px] border border-zinc-200 bg-white/70 text-zinc-900 transition hover:border-violet-400/35 hover:bg-white dark:border-white/10 dark:bg-white/[0.045] dark:text-zinc-100 dark:hover:bg-white/[0.075]"
      >
        {hasLiveCode ? (
          <BellRing className="h-[18px] w-[18px] text-emerald-600 dark:text-emerald-300" />
        ) : (
          <Bell className="h-[18px] w-[18px] text-violet-600 dark:text-violet-200" />
        )}
        {unread > 0 && (
          <span className="absolute -right-1 -top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Bildirişlər"
          className="fixed inset-x-3 top-[4.5rem] z-[60] max-h-[min(75vh,36rem)] overflow-y-auto rounded-2xl border border-zinc-200 bg-white shadow-[0_24px_70px_-28px_rgba(0,0,0,0.45)] dark:border-white/10 dark:bg-[#111118] sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+0.6rem)] sm:w-[24rem]"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-3 dark:border-white/10 dark:bg-[#111118]">
            <p className="text-sm font-black text-zinc-900 dark:text-white">Bildirişlər</p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void load()}
                className="grid h-8 w-8 place-items-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 dark:hover:bg-white/5"
                aria-label="Yenilə"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 dark:hover:bg-white/5"
                aria-label="Bağla"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {codes.length > 0 && (
            <ul className="space-y-2 border-b border-zinc-200 p-3 dark:border-white/10">
              {codes.map((c) => (
                <li key={c.id} className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-500/10">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-sm font-bold text-zinc-900 dark:text-white">
                        <KeyRound className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
                        {c.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-zinc-600 dark:text-zinc-300">{c.body}</p>
                      <p className="mt-0.5 text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                        {leftLabel(c.expiresAt, now)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copy(c)}
                      className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-violet-600 px-3 py-1.5 font-mono text-xl font-black tracking-[0.2em] text-white transition hover:bg-violet-700"
                      aria-label={`Kodu kopyala: ${c.code}`}
                    >
                      {c.code}
                      {copied === c.id ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                </li>
              ))}
              <li className="px-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                Ortaq hesabdır — öz profilinin kodunu götür. Kod 15 dəqiqə etibarlıdır.
              </li>
            </ul>
          )}

          {data?.hasNetflix && perm === "default" && (
            <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-2.5 text-xs dark:border-white/10">
              <span className="text-zinc-600 dark:text-zinc-300">Netflix kodu gələndə brauzer xəbər versin?</span>
              <button
                type="button"
                onClick={askPermission}
                className="shrink-0 rounded-lg bg-violet-600 px-2.5 py-1 font-bold text-white hover:bg-violet-700"
              >
                Aç
              </button>
            </div>
          )}

          {rest.length > 0 ? (
            <ul className="divide-y divide-zinc-100 dark:divide-white/5">
              {rest.map((n) => {
                const { icon: Icon, cls } = n.kind === "verify_phone" ? { icon: ShieldCheck, cls: TONE_ICON.info.cls } : TONE_ICON[n.tone];
                const isNew = new Date(n.at).getTime() > readAtMs && n.kind !== "verify_phone";
                const inner = (
                  <div className="flex gap-3 px-4 py-3">
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${cls}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-bold text-zinc-900 dark:text-white">
                        <span className="min-w-0">{n.title}</span>
                        {isNew && <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" aria-label="yeni" />}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">{n.body}</p>
                      {n.kind !== "verify_phone" && (
                        <p className="mt-0.5 text-[11px] text-zinc-400">{ago(n.at, now)}</p>
                      )}
                    </div>
                  </div>
                );
                return (
                  <li key={n.id}>
                    {n.href ? (
                      <Link href={n.href} onClick={() => setOpen(false)} className="block transition hover:bg-zinc-50 dark:hover:bg-white/[0.03]">
                        {inner}
                      </Link>
                    ) : (
                      inner
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            codes.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
                {data ? "Yeni bildiriş yoxdur." : "Yüklənir…"}
                {data?.hasNetflix && (
                  <span className="mt-1 block text-xs">Netflix-də kod istəsən, 20–40 saniyəyə burada görünəcək.</span>
                )}
              </p>
            )
          )}

          <div className="border-t border-zinc-200 px-4 py-2.5 text-center dark:border-white/10">
            <Link
              href="/profile/abunelikler"
              onClick={() => setOpen(false)}
              className="text-xs font-bold text-violet-700 hover:underline dark:text-violet-300"
            >
              Bütün abunəliklərim →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
