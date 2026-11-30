"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Gamepad2,
  Gift,
  KeyRound,
  Mail,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import TurnstileWidget from "@/components/auth/TurnstileWidget";
import { PhoneField } from "@/components/auth/PhoneCountryField";
import type { CountryCode } from "@/lib/countryCodes";
import { composePhone, DEFAULT_PHONE_COUNTRY } from "@/lib/phoneCountry";

type LoginFormVariant = "card" | "page";
type Mode = "phone" | "code" | "email";

/**
 * Giriş (2026-11): WhatsApp nömrəsi + şifrə, və ya şifrəsiz WhatsApp kodu ilə (`code` — /api/auth/phone-login; CRM-in
 * açdığı telefon hesablarının şifrəsi yoxdur). "E-poçtla daxil ol" — yalnız köhnə hesablar üçün ehtiyat yol.
 * `card` — modal (AppModals), `page` — /login (AuthPageShell fon/başlığı verir). Hər ikisi eyni məntiqdir.
 * Nömrəsi WhatsApp ilə təsdiqlənməmiş hesab girişdən sonra /nomre-tesdiqi-yə aparılır.
 */
export default function LoginForm({
  next = "/",
  onSuccess,
  onSwitchToRegister,
  onForgotPassword,
  variant = "card",
}: {
  next?: string;
  onSuccess?: () => void;
  onSwitchToRegister?: () => void;
  onForgotPassword?: () => void;
  variant?: LoginFormVariant;
}) {
  const isPage = variant === "page";
  const [mode, setMode] = useState<Mode>("phone");
  const [phone, setPhone] = useState("");
  // Nömrə HƏMİŞƏ ölkə kodu ilə gedir (default +994) — seçici + yerli hissə → `composePhone`.
  const [country, setCountry] = useState<CountryCode>(DEFAULT_PHONE_COUNTRY);
  const fullPhone = composePhone(country, phone);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<"noPassword" | "unverified" | null>(null);

  const forgotHref = `/forgot-password${mode === "phone" && fullPhone ? `?phone=${encodeURIComponent(fullPhone)}` : ""}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setHint(null);

    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mode === "phone" ? { phone: fullPhone, password } : { email, password }),
    });
    const data = await res.json().catch(() => ({}));

    if (res.ok) {
      if (data.needsPhoneVerification) {
        // WhatsApp nömrəsi məcburidir — təsdiqdən sonra gəldiyi yerə qayıdır.
        const back = onSuccess ? `${window.location.pathname}${window.location.search}` : next;
        window.location.href = `/nomre-tesdiqi?next=${encodeURIComponent(back)}`;
        return;
      }
      if (onSuccess) onSuccess();
      else window.location.href = next;
      return;
    }

    if (data.noPassword) setHint("noPassword");
    else if (res.status === 403 && data.needsVerification) setHint("unverified");
    setError(data.error ?? "Daxil olmaq alınmadı.");
    setBusy(false);
  }

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    setHint(null);
  }

  const linkCls = isPage
    ? "font-semibold text-white/80 underline-offset-4 transition hover:text-white hover:underline"
    : "font-bold text-violet-600 transition hover:text-violet-500 dark:text-violet-300 dark:hover:text-violet-200";

  return (
    <div
      className={
        isPage
          ? "mx-auto w-full max-w-[39rem]"
          : "relative isolate overflow-hidden rounded-[20px] border border-violet-400/25 bg-white dark:bg-[linear-gradient(145deg,rgba(17,18,32,0.98),rgba(7,8,17,0.99))] p-4 text-zinc-900 dark:text-zinc-100 shadow-[0_22px_68px_-42px_rgba(124,58,237,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] dark:shadow-[0_22px_68px_-42px_rgba(124,58,237,0.95),inset_0_1px_0_rgba(255,255,255,0.08)] sm:p-5"
      }
    >
      {!isPage && (
        <>
          <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_82%_12%,rgba(124,58,237,0.26),transparent_32%),radial-gradient(circle_at_16%_0%,rgba(168,85,247,0.14),transparent_28%)]" />
          <div className="pointer-events-none absolute right-0 top-0 -z-10 hidden h-36 w-[46%] overflow-hidden sm:block">
            <Image
              src="/ps-controller.png"
              alt=""
              fill
              priority
              sizes="420px"
              className="object-cover object-right-top opacity-55 saturate-125 [mask-image:linear-gradient(to_left,black_12%,rgba(0,0,0,0.78)_54%,transparent_96%)]"
            />
          </div>

          <header className="relative mb-4 flex items-center gap-3.5 pr-12">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-[16px] border border-violet-300/30 bg-violet-500/15 text-violet-200 shadow-[0_0_26px_-14px_rgba(168,85,247,0.95),inset_0_1px_0_rgba(255,255,255,0.12)] sm:h-16 sm:w-16">
              <Gamepad2 className="h-7 w-7" strokeWidth={1.7} />
            </span>
            <div className="min-w-0">
              <h2 className="text-2xl font-black tracking-tight text-zinc-900 dark:text-white sm:text-3xl">Daxil ol</h2>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                {mode === "phone"
                  ? "WhatsApp nömrən və şifrənlə daxil ol."
                  : mode === "code"
                    ? "Şifrəsiz — WhatsApp-a gələn kodla daxil ol."
                    : "Köhnə hesab: e-poçt və şifrə ilə."}
              </p>
            </div>
          </header>

          <div className="mb-4 grid gap-2 sm:grid-cols-3">
            <FeaturePill icon={<Zap className="h-5 w-5" />} label="Sürətli giriş" />
            <FeaturePill icon={<Gift className="h-5 w-5" />} label="Bonusların hazırdır" />
            <FeaturePill icon={<ShieldCheck className="h-5 w-5" />} label="Təhlükəsiz hesab" />
          </div>
        </>
      )}

      {mode === "code" ? (
        <CodeLogin
          isPage={isPage}
          phone={phone}
          onPhoneChange={setPhone}
          country={country}
          onCountryChange={setCountry}
          onLoggedIn={() => {
            if (onSuccess) onSuccess();
            else window.location.href = next;
          }}
          onUsePassword={() => switchMode("phone")}
          linkCls={linkCls}
        />
      ) : (
      <form onSubmit={submit} className={isPage ? "space-y-3" : "space-y-2.5"}>
        {mode === "phone" ? (
          <PhoneField
            variant={isPage ? "page" : "card"}
            country={country}
            onCountryChange={setCountry}
            value={phone}
            onChange={setPhone}
          />
        ) : (
          <Field
            isPage={isPage}
            icon={<Mail className="h-5 w-5" />}
            type="email"
            placeholder="E-poçt"
            value={email}
            onChange={setEmail}
            autoComplete="email"
            required
          />
        )}
        <Field
          isPage={isPage}
          icon={<KeyRound className="h-5 w-5" />}
          type={showPassword ? "text" : "password"}
          placeholder="Şifrə"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          required
          trailing={
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? "Şifrəni gizlət" : "Şifrəni göstər"}
              className={
                isPage
                  ? "absolute right-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-white transition hover:bg-white/[0.06]"
                  : "absolute right-5 top-1/2 -translate-y-1/2 text-zinc-400 transition hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200"
              }
              tabIndex={-1}
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          }
        />

        <div className="flex justify-end">
          {onForgotPassword ? (
            <button type="button" onClick={onForgotPassword} className={`text-xs sm:text-sm ${linkCls}`}>
              Şifrəni unutmusan?
            </button>
          ) : (
            <Link href={forgotHref} className={`text-xs sm:text-sm ${linkCls}`}>
              Şifrəni unutmusan?
            </Link>
          )}
        </div>

        {error && (
          <div
            className={
              isPage
                ? "rounded-[22px] border border-rose-400/25 bg-rose-500/10 px-5 py-4 text-sm text-rose-200"
                : "rounded-[14px] border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200"
            }
          >
            <p>{error}</p>
            {hint === "noPassword" && (
              <button
                type="button"
                onClick={() => switchMode("code")}
                className="mt-2 inline-flex rounded-full bg-amber-400 px-4 py-2 text-xs font-black text-zinc-950 transition hover:bg-amber-300"
              >
                WhatsApp kodu ilə daxil ol
              </button>
            )}
            {hint === "unverified" && (
              <Link
                href={forgotHref}
                className="mt-2 inline-flex rounded-full bg-amber-400 px-4 py-2 text-xs font-black text-zinc-950 transition hover:bg-amber-300"
              >
                Şifrəni WhatsApp kodu ilə yenilə
              </Link>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className={
            isPage
              ? "mt-4 flex h-12 w-full items-center justify-center gap-3 rounded-full bg-gradient-to-r from-[#7a00ff] to-[#4b00a8] px-6 text-sm font-semibold text-white shadow-[0_20px_58px_-30px_rgba(122,0,255,0.95)] transition hover:from-[#8c20ff] hover:to-[#5c0bc0] disabled:cursor-not-allowed disabled:opacity-55 sm:h-14 sm:text-base"
              : "mt-1.5 flex h-12 w-full items-center justify-center gap-2 rounded-[13px] bg-gradient-to-r from-violet-600 via-purple-500 to-violet-700 px-4 text-base font-black text-white shadow-[0_0_28px_-12px_rgba(168,85,247,0.95),inset_0_1px_0_rgba(255,255,255,0.22)] transition hover:from-violet-500 hover:via-purple-400 hover:to-violet-600 disabled:cursor-not-allowed disabled:opacity-55 sm:h-14 sm:text-lg"
          }
        >
          {busy ? (
            "Daxil olunur..."
          ) : (
            <>
              Daxil ol <ArrowRight className="h-5 w-5" />
            </>
          )}
        </button>
      </form>
      )}

      {mode === "phone" && (
        <button
          type="button"
          onClick={() => switchMode("code")}
          className={
            isPage
              ? "mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-6 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-500/15 sm:h-14 sm:text-base"
              : "mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-[13px] border border-emerald-400/30 bg-emerald-500/10 px-4 text-sm font-bold text-emerald-700 transition hover:bg-emerald-500/15 dark:text-emerald-300"
          }
        >
          <MessageCircle className="h-5 w-5" />
          Şifrəsiz — WhatsApp kodu ilə daxil ol
        </button>
      )}

      <p className={`mt-4 text-center text-xs ${isPage ? "text-white/55" : "text-zinc-500 dark:text-zinc-400"}`}>
        {mode !== "email" ? (
          <>
            Köhnə hesabın e-poçtla idi?{" "}
            <button type="button" onClick={() => switchMode("email")} className={linkCls}>
              E-poçtla daxil ol
            </button>
          </>
        ) : (
          <button type="button" onClick={() => switchMode("phone")} className={linkCls}>
            ← Nömrə ilə daxil ol
          </button>
        )}
      </p>

      {!isPage && (
        <>
          <p className="mt-3 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Yeni istifadəçisən?{" "}
            {onSwitchToRegister ? (
              <button type="button" onClick={onSwitchToRegister} className={`font-black ${linkCls}`}>
                Hesab yarat
              </button>
            ) : (
              <Link href="/register" className={`font-black ${linkCls}`}>
                Hesab yarat
              </Link>
            )}
          </p>

          <div className="mt-4 border-t border-zinc-200 pt-3 text-center text-xs text-zinc-500 dark:border-white/10">
            <span className="inline-flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-300/80" />
              Endirimlər, balans və sifarişlərin səni gözləyir.
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Şifrəsiz giriş: nömrə → WhatsApp kodu (`PhoneOtp` LOGIN) → hesaba daxil (app/api/auth/phone-login). Kod yalnız
 * nömrəyə uyğun mövcud hesab varsa gedir — cavab isə həmişə eynidir, ona görə "kod gəlmədi" halına ipucu var.
 */
function CodeLogin({
  isPage,
  phone,
  onPhoneChange,
  country,
  onCountryChange,
  onLoggedIn,
  onUsePassword,
  linkCls,
}: {
  isPage: boolean;
  phone: string;
  onPhoneChange: (v: string) => void;
  country: CountryCode;
  onCountryChange: (c: CountryCode) => void;
  onLoggedIn: () => void;
  onUsePassword: () => void;
  linkCls: string;
}) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [code, setCode] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const fullPhone = composePhone(country, phone);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function sendCode(e?: React.FormEvent, resend = false) {
    e?.preventDefault();
    setError(null);
    setInfo(null);
    // "Yenidən göndər" captcha-sız gedir — server bu IP-dən son kodu yoxlayır (Turnstile tokeni birdəfəlikdir).
    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !captchaToken && !resend) {
      setError("Zəhmət olmasa captcha-nı tamamla.");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/auth/phone-login/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: fullPhone, captchaToken, resend }),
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
    setInfo(`${fullPhone} nömrəsinə WhatsApp ilə 6 rəqəmli kod göndərildi (${data.expiresInMinutes ?? 10} dəqiqə etibarlıdır).`);
    setResendIn(data.resendInSeconds ?? 45);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/phone-login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: fullPhone, code }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      onLoggedIn();
      return;
    }
    setBusy(false);
    setError(data.error ?? "Daxil olmaq alınmadı.");
  }

  const submitCls = isPage
    ? "mt-4 flex h-12 w-full items-center justify-center gap-3 rounded-full bg-gradient-to-r from-[#7a00ff] to-[#4b00a8] px-6 text-sm font-semibold text-white shadow-[0_20px_58px_-30px_rgba(122,0,255,0.95)] transition hover:from-[#8c20ff] hover:to-[#5c0bc0] disabled:cursor-not-allowed disabled:opacity-55 sm:h-14 sm:text-base"
    : "mt-1.5 flex h-12 w-full items-center justify-center gap-2 rounded-[13px] bg-gradient-to-r from-violet-600 via-purple-500 to-violet-700 px-4 text-base font-black text-white shadow-[0_0_28px_-12px_rgba(168,85,247,0.95),inset_0_1px_0_rgba(255,255,255,0.22)] transition hover:from-violet-500 hover:via-purple-400 hover:to-violet-600 disabled:cursor-not-allowed disabled:opacity-55 sm:h-14 sm:text-lg";
  const alertCls = (tone: "error" | "info") =>
    isPage
      ? `rounded-[22px] border px-5 py-4 text-sm ${
          tone === "error" ? "border-rose-400/25 bg-rose-500/10 text-rose-200" : "border-emerald-400/25 bg-emerald-500/10 text-emerald-200"
        }`
      : `rounded-[14px] border px-4 py-3 text-sm ${
          tone === "error"
            ? "border-red-300 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200"
            : "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200"
        }`;
  const mutedCls = isPage ? "text-white/55" : "text-zinc-500 dark:text-zinc-400";

  if (step === "phone") {
    return (
      <form onSubmit={sendCode} className={isPage ? "space-y-3" : "space-y-2.5"}>
        <PhoneField
          variant={isPage ? "page" : "card"}
          country={country}
          onCountryChange={onCountryChange}
          value={phone}
          onChange={onPhoneChange}
        />
        <p className={`text-xs ${mutedCls}`}>
          6 rəqəmli kod bu nömrənin WhatsApp-ına gələcək. Ölkə kodunu soldan seç.
        </p>
        <div className="flex justify-center pt-1">
          <TurnstileWidget onToken={setCaptchaToken} action="phone-login" />
        </div>
        {error && <div className={alertCls("error")}>{error}</div>}
        <button type="submit" disabled={busy} className={submitCls}>
          {busy ? (
            "Göndərilir..."
          ) : (
            <>
              Kod göndər <ArrowRight className="h-5 w-5" />
            </>
          )}
        </button>
        <p className={`pt-1 text-center text-xs ${mutedCls}`}>
          <button type="button" onClick={onUsePassword} className={linkCls}>
            ← Şifrə ilə daxil ol
          </button>
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={verify} className={isPage ? "space-y-3" : "space-y-2.5"}>
      {info && <div className={alertCls("info")}>{info}</div>}
      <input
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        autoFocus
        required
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        placeholder="••••••"
        aria-label="WhatsApp kodu"
        className={
          isPage
            ? "auth-page-input h-12 w-full rounded-full text-center text-2xl font-black tracking-[0.5em] outline-none transition sm:h-14"
            : "h-14 w-full rounded-[13px] border border-violet-300/30 bg-zinc-100 text-center text-2xl font-black tracking-[0.55em] text-emerald-600 outline-none placeholder:text-zinc-400 focus:border-violet-400/70 focus:bg-white dark:border-violet-300/20 dark:bg-black/20 dark:text-emerald-300 dark:placeholder:text-zinc-700 dark:focus:border-violet-300/55 dark:focus:bg-black/30"
        }
      />
      {error && <div className={alertCls("error")}>{error}</div>}
      <button type="submit" disabled={busy || code.length !== 6} className={submitCls}>
        {busy ? (
          "Daxil olunur..."
        ) : (
          <>
            Daxil ol <ArrowRight className="h-5 w-5" />
          </>
        )}
      </button>
      <div className="flex items-center justify-between gap-4 pt-1 text-sm">
        <button
          type="button"
          onClick={() => {
            setStep("phone");
            setError(null);
            setInfo(null);
            setCaptchaToken("");
          }}
          className={`inline-flex items-center gap-1.5 font-medium ${mutedCls} transition hover:opacity-80`}
        >
          <ArrowLeft className="h-4 w-4" />
          Nömrəni dəyiş
        </button>
        <button
          type="button"
          onClick={() => sendCode(undefined, true)}
          disabled={resendIn > 0 || busy}
          className="font-bold text-violet-500 transition hover:text-violet-400 disabled:text-zinc-500 dark:text-violet-300 dark:hover:text-violet-200"
        >
          {resendIn > 0 ? `${resendIn}s sonra göndər` : "Kodu yenidən göndər"}
        </button>
      </div>
      <p className={`text-center text-xs ${mutedCls}`}>
        Kod gəlmədi? Nömrəni yoxla — bu nömrə ilə hesabın yoxdursa, “Hesab yarat” ilə qeydiyyatdan keç.
      </p>
    </form>
  );
}

function FeaturePill({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex h-10 items-center justify-center gap-2 rounded-[11px] border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.045] px-2.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:h-12 sm:text-sm">
      <span className="text-violet-300">{icon}</span>
      <span className="truncate">{label}</span>
    </div>
  );
}

function Field({
  isPage,
  icon,
  trailing,
  type,
  inputMode,
  placeholder,
  value,
  onChange,
  required,
  autoComplete,
}: {
  isPage: boolean;
  icon: React.ReactNode;
  trailing?: React.ReactNode;
  type: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  autoComplete?: string;
}) {
  return (
    <label className="relative block">
      {!isPage && (
        <span className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-violet-300">{icon}</span>
      )}
      <input
        type={type}
        inputMode={inputMode}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        autoComplete={autoComplete}
        className={
          isPage
            ? `auth-page-input h-12 w-full rounded-full px-5 text-sm font-medium outline-none transition sm:h-14 sm:text-base ${trailing ? "pr-14" : ""}`
            : `h-12 w-full rounded-[13px] border border-violet-300/30 dark:border-violet-300/20 bg-zinc-100 dark:bg-black/20 pl-14 text-sm font-medium text-zinc-900 dark:text-white outline-none shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition placeholder:text-zinc-500 focus:border-violet-400/70 dark:focus:border-violet-300/55 focus:bg-white dark:focus:bg-black/30 sm:h-14 sm:pl-16 sm:text-base ${
                trailing ? "pr-14" : "pr-5"
              }`
        }
      />
      {trailing}
    </label>
  );
}
