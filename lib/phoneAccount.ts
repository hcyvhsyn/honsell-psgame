import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { generateReferralCode } from "@/lib/auth";
import {
  CRM_PLACEHOLDER_EMAIL_SUFFIX,
  crmPlaceholderEmail,
  isCrmPlaceholderEmail,
  sitePlaceholderEmail,
} from "@/lib/crmAccountEmail";
import { belongsToPhone, type PhoneAccountCandidate } from "@/lib/phoneAuthShared";

/**
 * Nömrə ilə hesab (2026-11): giriş nömrə + şifrə, qeydiyyat e-poçtsuz (WhatsApp kodu ilə), şifrə bərpası WhatsApp
 * kodu ilə. Saf seçim məntiqi lib/phoneAuthShared.ts-dədir.
 */

type Phone = { e164: string; phone9: string };

const CANDIDATE_SELECT = {
  id: true,
  email: true,
  phone: true,
  passwordHash: true,
  disabled: true,
  emailVerified: true,
  verifiedPhone: true,
  role: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

/**
 * Nömrəyə uyğun hesablar: `verifiedPhone` dəqiq bərabər VƏ YA `phone`-un son 9 rəqəmi (SQL-də — sərbəst format),
 * sonra JS-də `belongsToPhone` ilə dəqiq E.164 süzgəci (başqa ölkənin eyni son 9 rəqəmli nömrəsi düşməsin).
 */
export async function findPhoneCandidates(phone: Phone, limit = 10): Promise<PhoneAccountCandidate[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "User"
    WHERE "verifiedPhone" = ${phone.e164}
       OR (phone IS NOT NULL AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = ${phone.phone9})
    ORDER BY "createdAt" ASC
    LIMIT ${limit}
  `;
  if (rows.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: CANDIDATE_SELECT,
  });
  return users.filter((u) => belongsToPhone(u, phone.e164));
}

function isUniqueViolation(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === "P2002";
}

/** Bu nömrə üçün boş sayt placeholder e-poçtu (toqquşmada təsadüfi əlavə ilə). */
async function freeSitePlaceholderEmail(e164: string): Promise<string> {
  const base = sitePlaceholderEmail(e164);
  const taken = await prisma.user.findUnique({ where: { email: base }, select: { id: true } });
  return taken ? sitePlaceholderEmail(e164, crypto.randomBytes(3).toString("hex")) : base;
}

/**
 * CRM telefon hesabına şifrə təyin olundu → o artıq real hesabdır: e-poçt CRM domenindən sayt domeninə keçir
 * (yoxsa başqa hesab nömrəni bağlayanda `retireUnusedCrmAccounts` onu "istifadə olunmamış" sayıb bloklaya bilərdi).
 */
export async function promoteCrmAccount(userId: string, email: string, e164: string): Promise<void> {
  if (!isCrmPlaceholderEmail(email)) return;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await prisma.user.update({ where: { id: userId }, data: { email: await freeSitePlaceholderEmail(e164) } });
      return;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
}

export type NewPhoneAccount = {
  e164: string;
  name: string;
  passwordHash: string;
  heardAboutSource: string;
  referredById: string | null;
};

/**
 * Qeydiyyat (nömrə WhatsApp kodu ilə SÜBUT olunduqdan sonra çağır): bu nömrə üçün CRM-in açdığı telefon hesabı
 * varsa o hesab müştəriyə VERİLİR (balans, abunəliklər, sifarişlər itməsin — ikinci hesab yaranmasın), yoxsa yeni
 * hesab yaranır. Hər iki halda: şifrə, ad, `verifiedPhone`, `emailVerified: true` (hesab təsdiqlənib).
 */
export async function createOrClaimPhoneAccount(input: NewPhoneAccount): Promise<{ userId: string; claimed: boolean }> {
  const now = new Date();
  const crm = await prisma.user.findFirst({
    where: {
      disabled: false,
      email: { endsWith: CRM_PLACEHOLDER_EMAIL_SUFFIX },
      OR: [{ email: crmPlaceholderEmail(input.e164) }, { verifiedPhone: input.e164 }],
    },
    select: { id: true, email: true, referredById: true },
    orderBy: { createdAt: "asc" },
  });
  if (crm && isCrmPlaceholderEmail(crm.email)) {
    await prisma.user.update({
      where: { id: crm.id },
      data: {
        name: input.name,
        passwordHash: input.passwordHash,
        heardAboutSource: input.heardAboutSource,
        referredById: crm.referredById ?? (input.referredById !== crm.id ? input.referredById : null),
        phone: input.e164,
        verifiedPhone: input.e164,
        phoneVerifiedAt: now,
        emailVerified: true,
      },
    });
    await promoteCrmAccount(crm.id, crm.email, input.e164);
    return { userId: crm.id, claimed: true };
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const user = await prisma.user.create({
        data: {
          email: await freeSitePlaceholderEmail(input.e164),
          name: input.name,
          phone: input.e164,
          verifiedPhone: input.e164,
          phoneVerifiedAt: now,
          passwordHash: input.passwordHash,
          emailVerified: true,
          referralCode: generateReferralCode(),
          referredById: input.referredById,
          heardAboutSource: input.heardAboutSource,
        },
        select: { id: true },
      });
      return { userId: user.id, claimed: false };
    } catch (e) {
      // Referal kodu və ya placeholder e-poçt paralel toqquşub → yenidən.
      if (!isUniqueViolation(e)) throw e;
    }
  }
  throw new Error("Hesab yaradıla bilmədi (unikal dəyər tapılmadı)");
}
