import "server-only";
import { SITE_URL } from "@/lib/site";
import { createLinkToken } from "@/lib/abunelik/token";
import { isWasenderConfigured, sendWasenderText } from "@/lib/wasender";
import { AUTO_RENEW_DAYS_BEFORE } from "@/lib/abunelik/autoRenewShared";
import { fmtAzDate, fmtAzn } from "@/lib/savedCards/shared";

/**
 * Kartla avtomatik uzatmanın müştəri bildirişləri (WhatsApp, mağazanın Wasender sessiyası). Kart sxemlərinin
 * təkrar ödəniş qaydaları: tutmadan ƏVVƏL xəbərdarlıq, SONRA qəbz, uğursuzluqda bildiriş — hər birində ləğv yolu.
 * Link müştərini şifrəsiz öz kartına aparır (`/abunelik/giris?t=…&uzat=<ref>`, 24 saat).
 */

function manageLink(phoneE164: string, ref: string): string {
  try {
    const digits = phoneE164.replace(/\D/g, "");
    const token = createLinkToken({ e164: phoneE164, phone9: digits.slice(-9) });
    return `${SITE_URL}/abunelik/giris?t=${encodeURIComponent(token)}&uzat=${encodeURIComponent(ref)}`;
  } catch {
    return `${SITE_URL}/profile/abunelikler`;
  }
}

// Eyni nömrəyə ardıcıl mesajlar arasında fasilə (Wasender eyni alıcıya tez-tez göndərişi rədd edə bilər).
const lastSentAt = new Map<string, number>();
const SAME_RECIPIENT_GAP_MS = 9_000;

export async function sendAutoRenewWhatsApp(phoneE164: string, text: string): Promise<{ ok: boolean; error?: string }> {
  if (!isWasenderConfigured()) return { ok: false, error: "WASENDER_NOT_CONFIGURED" };
  const wait = (lastSentAt.get(phoneE164) ?? 0) + SAME_RECIPIENT_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  try {
    const res = await sendWasenderText({ to: phoneE164, text });
    lastSentAt.set(phoneE164, Date.now());
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "unknown" };
  }
}

type Base = { phone: string; ref: string; title: string; card: string };

/** Tutmadan əvvəl (bitməyə ~7 gün qalmış). Tutma ən azı 20 saat sonra olur. */
export function cardNoticeText(p: Base & { endDate: string; months: number; chargeCents: number }): string {
  return (
    `Salam! 👋\n\n` +
    `*${p.title}* abunəliyin ${fmtAzDate(p.endDate)} tarixində bitir. Razılığına əsasən bitməyə ` +
    `${AUTO_RENEW_DAYS_BEFORE} gün qalmış ${p.card} kartından *${fmtAzn(p.chargeCents)}* ` +
    `(${p.months} ay, 3% xidmət haqqı daxil) avtomatik tutulacaq.\n\n` +
    `Uzatmaq istəmirsənsə və ya kartı dəyişmək istəyirsənsə, tutmadan əvvəl buradan söndür:\n${manageLink(p.phone, p.ref)}\n\n` +
    `Honsell`
  );
}

export function cardReceiptText(p: Base & { months: number; chargeCents: number; orderCode: string; newEndDate: string | null }): string {
  return (
    `✅ *${p.title}* ${p.months} ay uzadıldı${p.newEndDate ? ` (yeni bitmə tarixi: ${fmtAzDate(p.newEndDate)})` : ""}.\n` +
    `${p.card} kartından ${fmtAzn(p.chargeCents)} tutuldu. Sifariş: ${p.orderCode}\n\n` +
    `Avtomatik uzatmanı idarə et:\n${manageLink(p.phone, p.ref)}\n\n` +
    `Honsell`
  );
}

export function cardFailedText(p: Base & { endDate: string; reason: string; willRetry: boolean }): string {
  return (
    `⚠️ *${p.title}*: ${p.card} kartından ödəniş alınmadı — ${p.reason}.\n` +
    (p.willRetry
      ? `Sabah yenidən cəhd edəcəyik. `
      : `Bu kartla avtomatik uzatma dayandırıldı. `) +
    `Abunəliyin ${fmtAzDate(p.endDate)} tarixində bitir — kartı yeniləmək və ya indi ödəmək üçün:\n${manageLink(p.phone, p.ref)}\n\n` +
    `Honsell`
  );
}

export function priceUpText(p: Omit<Base, "card"> & { endDate: string; approvedCents: number; newCents: number }): string {
  return (
    `Salam! *${p.title}* abunəliyinin qiyməti dəyişib: ${fmtAzn(p.approvedCents)} → *${fmtAzn(p.newCents)}*.\n` +
    `Razılığın olmadan kartdan baha məbləğ tutmuruq. Yeni qiymətlə avtomatik davam etmək və ya indi uzatmaq üçün:\n` +
    `${manageLink(p.phone, p.ref)}\n\nAbunəliyin ${fmtAzDate(p.endDate)} tarixində bitir.\n\nHonsell`
  );
}

export function cardMissingText(p: Omit<Base, "card"> & { endDate: string }): string {
  return (
    `Salam! *${p.title}* abunəliyin ${fmtAzDate(p.endDate)} tarixində bitir, amma avtomatik ödəniş üçün seçdiyin ` +
    `kart artıq aktiv deyil. Yeni kart əlavə et və ya indi uzat:\n${manageLink(p.phone, p.ref)}\n\nHonsell`
  );
}
