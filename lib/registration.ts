import { prisma } from "@/lib/prisma";
import { normalizeAzPhone } from "@/lib/abunelik/phoneFormat";
import { normalizeHeardAboutSource } from "@/lib/heardAbout";
import { normalizeFullName, validateFullName } from "@/lib/nameFormat";

/**
 * Qeydiyyat formasının server yoxlaması — `/api/auth/register` (kod göndərir) və `/api/auth/register/verify`
 * (kodu yoxlayıb hesabı yaradır) EYNİ funksiyanı işlədir: ikinci mərhələ formanı yenidən göndərir, hesab yalnız kod
 * doğru olandan sonra yaranır (yarımçıq "təsdiqlənməmiş" hesab qalmır). E-poçt YOXDUR (2026-11).
 */
export type RegistrationInput = {
  name: string;
  phone: { e164: string; phone9: string };
  password: string;
  heardAboutSource: string;
  referredById: string | null;
};

export async function readRegistration(
  body: Record<string, unknown>,
): Promise<{ ok: true; data: RegistrationInput } | { ok: false; error: string }> {
  const name = normalizeFullName(body.name != null ? String(body.name) : "");
  if (!name) return { ok: false, error: "Ad Soyad tələb olunur" };
  const nameError = validateFullName(name);
  if (nameError) return { ok: false, error: nameError };

  const phone = normalizeAzPhone(typeof body.phone === "string" ? body.phone : "");
  if (!phone) return { ok: false, error: "WhatsApp nömrəsini düzgün yaz (məs. 050 123 45 67)." };

  const password = String(body.password ?? "");
  if (password.length < 8) return { ok: false, error: "Şifrə ən azı 8 simvol olmalıdır" };

  const heardAboutSource = normalizeHeardAboutSource(body.heardAboutSource);
  if (!heardAboutSource) return { ok: false, error: "Bizi haradan eşitdiyini seç" };

  let referredById: string | null = null;
  const referralCode = body.referralCode ? String(body.referralCode).trim().toUpperCase() : "";
  if (referralCode) {
    const referrer = await prisma.user.findUnique({ where: { referralCode }, select: { id: true } });
    if (!referrer) return { ok: false, error: "Referal kodu səhvdir" };
    referredById = referrer.id;
  }

  return { ok: true, data: { name, phone, password, heardAboutSource, referredById } };
}

export const PHONE_TAKEN_MESSAGE =
  "Bu nömrə ilə hesab artıq var. Daxil ol və ya “Şifrəni unutmusan?” ilə WhatsApp kodu alıb şifrəni yenilə.";
