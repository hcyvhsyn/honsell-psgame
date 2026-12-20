"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Pencil } from "lucide-react";
import { PROFILE_NAME_MAX } from "@/lib/abunelik/profileName";

/**
 * Netflix otağı kartı: "kabinet adını Netflix-də dəyişmisənsə burada da düzəlt" (2026-12).
 * Sistem kodu və TV təsdiqini müştəriyə kabinet (Netflix profil) adı ilə bağlayır — ad fərqlidirsə sorğu tanınmır.
 * `unknown` — Netflix-in təsdiq səhifəsində görünən, hesabda heç kimə uyğun gəlməyən ad: xəbərdarlıq gücləndirilir
 * və forma həmin adla dolu gəlir (ortaq hesabdır — ad başqasının da ola bilər, ona görə müştəri özü təsdiqləyir).
 */
export function NetflixProfileName({
  itemRef,
  current,
  unknown,
  onSaved,
}: {
  itemRef: string;
  current: string;
  unknown: { name: string; at: string } | null;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const open = (prefill: string) => {
    setName(prefill);
    setError(null);
    setSaved(null);
    setEditing(true);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/abunelik/profile-name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: itemRef, name }),
      });
      const json = (await res.json().catch(() => null)) as { name?: string; error?: string } | null;
      if (!res.ok) {
        setError(json?.error || "Ad yadda saxlanmadı. Yenidən cəhd et.");
        return;
      }
      setSaved(json?.name ?? name.trim());
      setEditing(false);
      onSaved();
    } catch {
      setError("İnternet bağlantısını yoxla və yenidən cəhd et.");
    } finally {
      setBusy(false);
    }
  };

  if (saved) {
    return (
      <p className="flex items-start gap-2 rounded-2xl bg-emerald-500/10 px-3 py-3 text-sm font-bold text-emerald-800 ring-1 ring-emerald-500/30 dark:text-emerald-200">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        Kabinet adın sistemdə «{saved}» oldu.
      </p>
    );
  }

  return (
    <div
      className={`w-full rounded-2xl px-3 py-3 ring-1 ${
        unknown ? "bg-amber-500/15 ring-amber-500/50" : "bg-amber-500/10 ring-amber-500/30"
      }`}
    >
      <p className="flex items-start gap-2 text-sm font-black text-amber-900 dark:text-amber-100">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden />
        {unknown ? `Netflix-də «${unknown.name}» adlı kabinet səninkidir?` : "Netflix-də kabinet adını dəyişmisən?"}
      </p>
      <p className="mt-1 text-xs leading-5 text-amber-900/90 dark:text-amber-100/90">
        {unknown
          ? "Bu hesabda həmin addan TV təsdiqi istənilib, amma sistemdə belə kabinet yoxdur. Səninkidirsə, adı mütləq burada da düzəlt — yoxsa təsdiq gecikir."
          : "Dəyişmisənsə, adı mütləq burada da düzəlt — yoxsa sistem səni tanımır və TV təsdiqi gecikir."}{" "}
        Sistemdəki adın: <b>{current}</b>
      </p>
      {editing ? (
        <form
          className="mt-2.5 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void save();
          }}
        >
          <label className="block text-xs font-bold text-amber-900 dark:text-amber-100" htmlFor={`pn-${itemRef}`}>
            Netflix-də göründüyü kimi, hərfbəhərf yaz
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id={`pn-${itemRef}`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={PROFILE_NAME_MAX}
              autoFocus
              autoComplete="off"
              className="min-w-0 flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base text-zinc-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30 dark:border-white/10 dark:bg-zinc-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-black text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Yadda saxla
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(false)}
              className="rounded-xl px-3 py-2 text-sm font-bold text-zinc-600 hover:underline dark:text-zinc-300"
            >
              Ləğv et
            </button>
          </div>
          {error && (
            <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}
        </form>
      ) : (
        <button
          type="button"
          onClick={() => open(unknown?.name ?? current)}
          className="mt-2.5 inline-flex items-center gap-2 rounded-xl bg-amber-600 px-3 py-2 text-sm font-black text-white transition hover:bg-amber-700"
        >
          <Pencil className="h-4 w-4" aria-hidden />
          {unknown ? "Bəli, adı düzəlt" : "Adı düzəlt"}
        </button>
      )}
    </div>
  );
}
