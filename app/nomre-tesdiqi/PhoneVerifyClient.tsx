"use client";

import { useEffect, useState } from "react";
import { Loader2, MessageCircle, ShieldCheck } from "lucide-react";
import { clearCachedSession } from "@/components/SessionProvider";
import { PhoneField } from "@/components/auth/PhoneCountryField";
import type { CountryCode } from "@/lib/countryCodes";
import { composePhone, splitPhone } from "@/lib/phoneCountry";

const input =
  "h-12 w-full rounded-xl border border-zinc-300 bg-white px-4 text-base outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30 dark:border-white/10 dark:bg-zinc-900";
const primaryBtn =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60";

export default function PhoneVerifyClient({
  next,
  changing,
  defaultPhone,
  verifiedPhone,
}: {
  next: string;
  changing: boolean;
  defaultPhone: string;
  verifiedPhone: string | null;
}) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  // Nömrə HƏMİŞƏ ölkə kodu ilə gedir (default +994) — seçici + yerli hissə → `composePhone`.
  const [country, setCountry] = useState<CountryCode>(() => splitPhone(defaultPhone).country);
  const [phone, setPhone] = useState(() => splitPhone(defaultPhone).local);
  const fullPhone = composePhone(country, phone);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    const res = await fetch("/api/auth/phone/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: fullPhone }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      if (typeof data.retryAfterSeconds === "number") setResendIn(data.retryAfterSeconds);
      setError(data.error ?? "Kod göndərilmədi.");
      return;
    }
    setStep("code");
    setCode("");
    setInfo(`${fullPhone} nömrəsinə WhatsApp ilə 6 rəqəmli kod göndərdik (${data.expiresInMinutes ?? 10} dəqiqə etibarlıdır).`);
    setResendIn(data.resendInSeconds ?? 45);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/phone/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: fullPhone, code }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      clearCachedSession();
      window.location.href = next;
      return;
    }
    setBusy(false);
    setError(data.error ?? "Təsdiq alınmadı.");
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    clearCachedSession();
    window.location.href = "/login";
  }

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#111116] sm:p-6">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/25 dark:text-emerald-300">
        <MessageCircle className="h-6 w-6" />
      </span>
      <h1 className="mt-4 text-2xl font-black tracking-tight">
        {changing ? "WhatsApp nömrəni dəyiş" : "WhatsApp nömrəni təsdiqlə"}
      </h1>
      <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">
        {changing
          ? `Hazırkı nömrən: ${verifiedPhone ?? "—"}. Yeni nömrəyə kod göndərəcəyik — təsdiqdən sonra girişdə onu işlədəcəksən.`
          : "Hesabına WhatsApp nömrəsi məcburidir: girişdə, şifrə bərpasında və sifariş təsdiqlərində işlənir. Bir dəfəlik təsdiqdir."}
      </p>

      {step === "phone" ? (
        <form onSubmit={sendCode} className="mt-5 space-y-3">
          <div>
            <span className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">WhatsApp nömrəsi</span>
            <PhoneField country={country} onCountryChange={setCountry} value={phone} onChange={setPhone} />
          </div>
          <button type="submit" disabled={busy || resendIn > 0} className={primaryBtn}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {resendIn > 0 ? `${resendIn} san. sonra` : "WhatsApp-a kod göndər"}
          </button>
        </form>
      ) : (
        <form onSubmit={verify} className="mt-5 space-y-3">
          {info && (
            <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5 text-sm text-emerald-800 dark:text-emerald-200">
              {info}
            </p>
          )}
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            placeholder="••••••"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            className={`${input} text-center font-mono text-xl tracking-[0.5em]`}
          />
          <button type="submit" disabled={busy || code.length !== 6} className={primaryBtn}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Təsdiqlə
          </button>
          <div className="flex items-center justify-between text-sm">
            <button
              type="button"
              onClick={() => {
                setStep("phone");
                setError(null);
                setInfo(null);
              }}
              className="font-semibold text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
            >
              ← Nömrəni dəyiş
            </button>
            <button
              type="button"
              disabled={busy || resendIn > 0}
              onClick={() => sendCode()}
              className="font-semibold text-violet-700 disabled:text-zinc-400 dark:text-violet-300"
            >
              {resendIn > 0 ? `Yenidən göndər (${resendIn})` : "Yenidən göndər"}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="mt-3 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:border-rose-400/25 dark:bg-rose-500/10 dark:text-rose-200">
          {error}
        </p>
      )}

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-zinc-100 pt-4 text-xs text-zinc-500 dark:border-white/5">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4" /> Nömrən heç kimə göstərilmir.
        </span>
        {changing ? (
          <a href={next} className="font-semibold hover:text-zinc-900 dark:hover:text-white">
            Ləğv et
          </a>
        ) : (
          <button type="button" onClick={logout} className="font-semibold hover:text-zinc-900 dark:hover:text-white">
            Hesabdan çıx
          </button>
        )}
      </div>
    </div>
  );
}
