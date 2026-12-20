import { ChevronDown, Tv } from "lucide-react";

/**
 * Netflix otağı, hesabda avtomatik TV təsdiqi açıqdır (CRM `profileName.tvAuto`, 2026-12): müştəri TV-də «Netflix Evini
 * yenilə» edir, CRM Netflix-in mail-ini özü təsdiqləyir. Addımlar CRM-in WhatsApp mesajı (`netflix_household_auto`) ilə
 * EYNİDİR — birini dəyişəndə o birini də dəyiş. Avtomatik olmayan hesabda göstərmə: orada bu düymə işçini gözləyir.
 */
export function NetflixTvAutoGuide({ kabinet }: { kabinet: string }) {
  const steps = [
    <>
      TV-də öz kabinetini aç: <b>{kabinet}</b>
    </>,
    <>«Netflix Evini yenilə» seç (Update Netflix Household / Netflix Hanesini Güncelle)</>,
    <>«E-poçt göndər» seç (Send Email / E-posta Gönder)</>,
    <>1–2 dəqiqə gözlə — sistem özü təsdiqləyir. Sonra TV-də davam et.</>,
  ];
  return (
    <details className="group w-full rounded-2xl bg-emerald-500/10 px-3 py-3 ring-1 ring-emerald-500/30">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-black text-emerald-900 dark:text-emerald-100 [&::-webkit-details-marker]:hidden">
        <Tv className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" aria-hidden />
        <span className="flex-1">TV «Netflix Evi» deyir? Bizə yazmadan özün aç</span>
        <ChevronDown className="h-4 w-4 transition group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-6 text-emerald-950/90 dark:text-emerald-50/90">
        {steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <p className="mt-2 text-xs leading-5 text-emerald-950/80 dark:text-emerald-50/80">
        Yazı yenidən çıxsa, eyni addımları təkrarla. 5 dəqiqəyə açılmasa, «Problem var?» ilə bizə yaz.
      </p>
    </details>
  );
}
