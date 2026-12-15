"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { useSecondTicker } from "@/lib/useSecondTicker";

/**
 * Abunəliklərim → Netflix otağı kartı: Netflix-in master hesabın poçtuna göndərdiyi kodlar (son 15 dəq., CRM).
 * Müştəri bizə yazmadan kodu özü görür. Blok açılanda 3 dəqiqə ərzində hər 5 saniyədən bir yoxlanılır —
 * kod Netflix-də istənəndən ~20–40 san. sonra gəlir (mail → CRM yığıcısı → link oxunur).
 * Ortaq hesabda bütün otaqlar eyni kodları görür — profil və cihaz yazılır ki, müştəri özününkünü tanısın.
 * Profil → Kömək də işlədir ("TV kod istəyir" həllinin içində, bir neçə otaq varsa `label` ilə).
 */

type NetflixCode = {
  id: string;
  refs: string[];
  code: string;
  kind: string;
  profileName: string | null;
  deviceName: string | null;
  receivedAt: string;
  expiresAt: string;
};

const POLL_MS = 5_000;
const POLL_FOR_MS = 3 * 60_000;

const KIND_LABEL: Record<string, string> = {
  netflix_household_code: "Doğrulama kodu",
  netflix_travel: "Müvəqqəti giriş kodu",
  netflix_signin: "Giriş kodu",
  netflix_code_other: "Netflix kodu",
};

function leftLabel(expiresAt: string, now: number): string | null {
  const sec = Math.floor((new Date(expiresAt).getTime() - now) / 1000);
  if (sec <= 0) return null;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")} qalıb`;
}

export function NetflixCodesBox({ itemRef, label = "Netflix kodu" }: { itemRef: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [codes, setCodes] = useState<NetflixCode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollUntil, setPollUntil] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const inFlight = useRef(false);
  const tick = useSecondTicker(open);
  // Taymer ilk render-də hələ abunə olmayıb (0/null) — onda indiki an
  const now = tick && tick > 0 ? tick : Date.now();

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const res = await fetch("/api/abunelik/netflix-codes", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { codes?: NetflixCode[]; error?: string } | null;
      if (!res.ok) throw new Error(data?.error || "Kodlar yüklənmədi.");
      setCodes((data?.codes ?? []).filter((c) => c.refs.includes(itemRef)));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kodlar yüklənmədi.");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [itemRef]);

  const start = useCallback(() => {
    setPollUntil(Date.now() + POLL_FOR_MS);
    void load();
  }, [load]);

  const polling = open && now < pollUntil;
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [polling, load]);

  const toggle = () => {
    setOpen((v) => {
      if (!v) start();
      return !v;
    });
  };

  const copy = (code: NetflixCode) => {
    navigator.clipboard?.writeText(code.code).then(
      () => {
        setCopied(code.id);
        setTimeout(() => setCopied((c) => (c === code.id ? null : c)), 1500);
      },
      () => undefined,
    );
  };

  const live = codes.filter((c) => leftLabel(c.expiresAt, now) != null);

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-800 transition hover:border-violet-400/60 dark:border-white/10 dark:text-zinc-100"
      >
        <ShieldCheck className="h-4 w-4 text-violet-600 dark:text-violet-300" aria-hidden />
        {label}
        <ChevronDown className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>

      {open && (
        <div className="mt-2 rounded-xl border border-zinc-200 p-3 dark:border-white/10">
          {live.length > 0 ? (
            <ul className="space-y-2">
              {live.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-zinc-50 px-3 py-2 dark:bg-white/5"
                >
                  <div className="min-w-0 text-sm">
                    <p className="font-bold text-zinc-900 dark:text-white">{KIND_LABEL[c.kind] ?? "Kod"}</p>
                    <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {[c.profileName && `Profil: ${c.profileName}`, c.deviceName].filter(Boolean).join(" · ") ||
                        "Netflix hesabına gələn kod"}
                    </p>
                    <p className="text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {leftLabel(c.expiresAt, now)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copy(c)}
                    className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-1.5 font-mono text-2xl font-black tracking-[0.25em] text-white transition hover:bg-violet-700"
                    aria-label={`Kodu kopyala: ${c.code}`}
                  >
                    {c.code}
                    {copied === c.id ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-600 dark:text-zinc-300">
              Hələ kod yoxdur. Netflix-də kodu istə (&quot;Kodu göndər&quot; / &quot;Müvəqqəti giriş&quot;) — kod
              20–40 saniyəyə burada görünəcək.
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            {polling ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden />
                Yeni kod gözlənilir…
              </span>
            ) : (
              <button
                type="button"
                onClick={start}
                className="inline-flex items-center gap-1.5 font-semibold text-violet-700 hover:underline dark:text-violet-300"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                Yenidən yoxla
              </button>
            )}
            <span>Kod 15 dəqiqə etibarlıdır. Ortaq hesabdır — öz profilinin kodunu götür.</span>
          </div>
          {error && <p className="mt-1 text-xs font-semibold text-rose-600">{error}</p>}
        </div>
      )}
    </div>
  );
}
