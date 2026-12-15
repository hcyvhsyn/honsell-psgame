import { MailX, MessageCircle } from "lucide-react";
import { supportWhatsAppHref } from "@/lib/supportContact";

/**
 * Netflix otağı, kod sayta AVTOMATİK GƏLMİR (CRM `netflixCodes: "manual"` — master hesabın poçtu sistemə hələ
 * qoşulmayıb, 2026-12). `NetflixCodesBox` əvəzinə göstərilir: müştəri "kod mənə mail-lə gələcək" deyə boş yerə
 * gözləməsin — kod onun poçtuna yox, hesabın (bizim) poçtuna gedir. Hazır mətnli WhatsApp ilə adminə yazır.
 * Hook YOXDUR — kart və Kömək işlədir.
 */
export function NetflixCodeManualNotice({ message, label }: { message: string; label?: string }) {
  return (
    <div className="w-full rounded-2xl bg-amber-500/10 px-3 py-3 ring-1 ring-amber-500/30">
      <p className="flex items-start gap-2 text-sm font-black text-amber-900 dark:text-amber-100">
        <MailX className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden />
        {label ? `${label}: kod avtomatik gəlmir` : "Bu hesabda Netflix kodu avtomatik gəlmir"}
      </p>
      <p className="mt-1 text-xs leading-5 text-amber-900/90 dark:text-amber-100/90">
        Netflix kodu sənin e-poçtuna yox, hesabın öz poçtuna gedir — bu hesabın poçtu sistemə hələ qoşulmayıb. Netflix
        kod istəsə, gözləmə: adminə yaz, kodu sənə göndərək.
      </p>
      <a
        href={supportWhatsAppHref(message)}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2.5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-black text-white transition hover:bg-emerald-500"
      >
        <MessageCircle className="h-4 w-4" aria-hidden />
        Adminə yaz
      </a>
    </div>
  );
}
