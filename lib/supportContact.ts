/**
 * Müştəri dəstəyinin WhatsApp nömrəsi (SiteFooter / CartView ilə eyni). Client-safe.
 * Hazır mətnli link: müştəri "nə alım / nə problemim var" deyə yazmağa başlamasın — mesaj hazır gəlsin.
 */
export const SUPPORT_WHATSAPP_MSISDN = "994702560509";

export function supportWhatsAppHref(text?: string): string {
  const base = `https://wa.me/${SUPPORT_WHATSAPP_MSISDN}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
