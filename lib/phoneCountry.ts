// Saf (client-safe) — test: npm run test:phonecountry
import { COUNTRY_CODES, type CountryCode } from "@/lib/countryCodes";

/** Default ölkə — Azərbaycan (+994). */
export const DEFAULT_PHONE_COUNTRY: CountryCode =
  COUNTRY_CODES.find((c) => c.iso2 === "AZ") ?? COUNTRY_CODES[0];

/**
 * Seçilmiş ölkə kodu + yazılan nömrə → tam beynəlxalq nömrə (`+9945…`).
 * - "+…" və ya "00…" ilə yazılıbsa yazılan tam nömrədir, seçici nəzərə alınmır.
 * - Qabaqdakı sıfırlar atılır (050 → 50).
 * - Müştəri seçili kodu nömrəyə özü də yazıbsa (994 50 123 45 67) iki dəfə qoşulmur — yalnız AZ üçün, uzunluq
 *   dəqiq olanda (başqa ölkədə kodla başlayan yerli nömrə ola bilər).
 */
export function composePhone(country: CountryCode, raw: string): string {
  const input = String(raw ?? "").trim();
  if (!input) return "";
  if (input.startsWith("+")) return `+${input.replace(/\D/g, "")}`;
  let digits = input.replace(/\D/g, "");
  if (digits.startsWith("00") && /^[1-9]\d{6,}$/.test(digits.slice(2))) return `+${digits.slice(2)}`;
  const codeDigits = country.code.replace(/\D/g, "");
  if (codeDigits === "994" && digits.startsWith("994") && (digits.length === 12 || digits.length === 13)) {
    return `+994${digits.slice(digits.length - 9)}`;
  }
  digits = digits.replace(/^0+/, "");
  if (!digits) return "";
  return `+${codeDigits}${digits}`;
}

/**
 * Tam nömrəni (`+994501234567`) seçici + yerli hissəyə bölür — `?phone=` ilə gələn nömrəni formaya qoymaq üçün.
 * Ən uzun uyğun kod seçilir (+1 / +1268). Tanınmasa default ölkə + yazılan olduğu kimi.
 */
export function splitPhone(full: string): { country: CountryCode; local: string } {
  const input = String(full ?? "").trim();
  if (!input.startsWith("+")) return { country: DEFAULT_PHONE_COUNTRY, local: input };
  const digits = input.replace(/\D/g, "");
  if (digits.startsWith("994")) return { country: DEFAULT_PHONE_COUNTRY, local: digits.slice(3) };
  let best: CountryCode | null = null;
  for (const c of COUNTRY_CODES) {
    const cd = c.code.replace(/\D/g, "");
    if (cd && digits.startsWith(cd) && (!best || cd.length > best.code.replace(/\D/g, "").length)) best = c;
  }
  if (!best) return { country: DEFAULT_PHONE_COUNTRY, local: input };
  return { country: best, local: digits.slice(best.code.replace(/\D/g, "").length) };
}
