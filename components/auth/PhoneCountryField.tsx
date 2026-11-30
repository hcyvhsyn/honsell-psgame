"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Phone, Search } from "lucide-react";
import { COUNTRY_CODES, type CountryCode } from "@/lib/countryCodes";

/**
 * WhatsApp nömrəsi sahəsi — ölkə kodu seçicisi + yerli nömrə. Qeydiyyat, giriş (şifrə / kod) və şifrə bərpası
 * eyni komponenti işlədir ki, nömrə HƏMİŞƏ ölkə kodu ilə getsin. Tam nömrə: `composePhone` (lib/phoneCountry.ts).
 */
export type PhoneFieldVariant = "card" | "page";

export function PhoneField({
  variant = "card",
  country,
  onCountryChange,
  value,
  onChange,
}: {
  variant?: PhoneFieldVariant;
  country: CountryCode;
  onCountryChange: (country: CountryCode) => void;
  value: string;
  onChange: (v: string) => void;
}) {
  const isPage = variant === "page";

  return (
    <label className="relative block">
      <span
        className={
          isPage
            ? "hidden"
            : "pointer-events-none absolute left-5 top-1/2 z-10 -translate-y-1/2 text-violet-300"
        }
      >
        <Phone className="h-5 w-5" />
      </span>
      <div
        className={
          isPage
            ? "auth-page-input relative flex h-11 items-center rounded-full px-2.5 pr-4 transition sm:h-12"
            : "relative flex h-12 items-center rounded-[13px] border border-violet-300/30 bg-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition focus-within:border-violet-400/70 focus-within:bg-white dark:border-violet-300/20 dark:bg-black/20 dark:focus-within:border-violet-300/55 dark:focus-within:bg-black/30 sm:h-14"
        }
      >
        <CountryCodePicker variant={variant} value={country} onChange={onCountryChange} />
        <span className={isPage ? "mx-2 h-7 w-px shrink-0 bg-white/16" : "mx-2 h-6 w-px shrink-0 bg-zinc-300 dark:bg-white/10"} />
        <input
          type="tel"
          inputMode="tel"
          placeholder={isPage ? "WhatsApp nömrən" : "WhatsApp nömrəni yaz"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          autoComplete="tel"
          className={
            isPage
              ? "auth-page-inner-input min-w-0 flex-1 bg-transparent py-2 pl-0 pr-1 text-sm font-medium text-white outline-none placeholder:text-white/64 sm:text-base"
              : "min-w-0 flex-1 bg-transparent py-2 pl-0 pr-4 text-sm font-medium text-zinc-900 outline-none placeholder:text-zinc-500 dark:text-white sm:text-base"
          }
        />
      </div>
    </label>
  );
}

export function CountryCodePicker({
  variant = "card",
  value,
  onChange,
}: {
  variant?: PhoneFieldVariant;
  value: CountryCode;
  onChange: (country: CountryCode) => void;
}) {
  const isPage = variant === "page";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRY_CODES;
    return COUNTRY_CODES.filter((country) => {
      return (
        country.name.toLowerCase().includes(q) ||
        country.code.includes(q) ||
        country.iso2.toLowerCase().includes(q) ||
        country.keywords?.toLowerCase().includes(q)
      );
    });
  }, [query]);

  return (
    <div
      ref={rootRef}
      className={
        isPage
          ? "relative z-20 ml-1.5 shrink-0 sm:ml-2"
          : "relative z-20 ml-[50px] shrink-0 sm:ml-[56px]"
      }
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={
          isPage
            ? "group inline-flex h-8 min-w-[70px] items-center justify-center gap-1 rounded-full px-2 text-xs font-bold text-white transition hover:bg-white/[0.06] focus:outline-none focus:ring-2 focus:ring-violet-300/35 sm:h-9 sm:text-sm"
            : "group inline-flex h-9 min-w-[74px] items-center justify-center gap-1 rounded-[9px] px-1.5 text-sm font-bold text-zinc-900 transition hover:bg-zinc-200 focus:outline-none focus:ring-2 focus:ring-violet-300/35 dark:text-white dark:hover:bg-white/[0.06]"
        }
        aria-expanded={open}
        aria-label="Ölkə kodu seç"
      >
        <span className="tabular-nums">{value.code}</span>
        <ChevronDown
          className={`h-4 w-4 transition group-hover:text-violet-200 ${
            isPage ? "text-white/75" : "text-zinc-500"
          }`}
        />
      </button>

      {open && (
        <div
          className={
            isPage
              ? "absolute -left-3 top-[calc(100%+0.65rem)] z-30 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-[22px] border border-white/15 bg-[#151516]/95 shadow-[0_24px_80px_-30px_rgba(0,0,0,0.9),0_0_50px_-30px_rgba(122,0,255,0.72)] backdrop-blur-xl"
              : "absolute left-0 top-[calc(100%+0.55rem)] z-30 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-[15px] border border-violet-300/30 bg-white/95 shadow-[0_24px_80px_-30px_rgba(0,0,0,0.2),0_0_50px_-30px_rgba(168,85,247,0.45)] backdrop-blur-xl dark:border-violet-300/20 dark:bg-[#0b0c18]/95 dark:shadow-[0_24px_80px_-30px_rgba(0,0,0,0.9),0_0_50px_-30px_rgba(168,85,247,0.95)]"
          }
        >
          <div className={isPage ? "relative border-b border-white/10 p-2.5" : "relative border-b border-zinc-200 p-2.5 dark:border-white/10"}>
            <Search className="pointer-events-none absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ölkə və ya kod axtar..."
              className={
                isPage
                  ? "auth-page-dropdown-input h-10 w-full rounded-full pl-8 pr-3 text-sm text-white outline-none placeholder:text-white/45"
                  : "h-9 w-full rounded-[10px] border border-zinc-200 bg-zinc-50 pl-8 pr-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-500 focus:border-violet-400/70 dark:border-white/10 dark:bg-black/25 dark:text-white dark:placeholder:text-zinc-600 dark:focus:border-violet-300/45"
              }
            />
          </div>
          <div className="max-h-64 overflow-y-auto p-1.5">
            {filtered.map((country) => (
              <button
                type="button"
                key={`${country.iso2}-${country.code}`}
                onClick={() => {
                  onChange(country);
                  setQuery("");
                  setOpen(false);
                }}
                className={`grid w-full grid-cols-[2.5rem_1fr_auto] items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-sm transition ${
                  country.iso2 === value.iso2 && country.code === value.code
                    ? isPage
                      ? "bg-violet-500/25 text-white"
                      : "bg-violet-500/15 text-violet-900 dark:bg-violet-500/20 dark:text-white"
                    : isPage
                      ? "text-white/72 hover:bg-white/[0.06] hover:text-white"
                      : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-white/[0.06] dark:hover:text-white"
                }`}
              >
                <span
                  className={
                    isPage
                      ? "rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-1 text-center text-[11px] font-bold text-violet-200"
                      : "rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-1 text-center text-[11px] font-bold text-violet-700 dark:border-white/10 dark:bg-white/[0.045] dark:text-violet-200"
                  }
                >
                  {country.iso2}
                </span>
                <span className="truncate">{country.name}</span>
                <span className="inline-flex items-center gap-2 font-mono text-xs text-violet-300">
                  {country.code}
                  {country.iso2 === value.iso2 && country.code === value.code && (
                    <Check className="h-3.5 w-3.5" />
                  )}
                </span>
              </button>
            ))}
            {filtered.length === 0 && (
              <p className={`px-3 py-5 text-center text-sm ${isPage ? "text-white/45" : "text-zinc-500"}`}>
                Nəticə tapılmadı
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
