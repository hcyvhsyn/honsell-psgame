import { CheckCircle2, Wallet } from "lucide-react";
import Link from "next/link";
import type { CrmRefundEntry, CrmSubscriptionItem } from "@/lib/crmRenewals";
import { fmtAzDate } from "@/lib/savedCards/shared";

// "az-AZ" locale-i brauzerdə ay adı vermir ("M12 22") — ayları özümüz yazırıq, Bakı günü ilə (UTC+4)
const fmtDay = (iso: string | null) => (iso ? fmtAzDate(new Date(Date.parse(iso) + 4 * 3600_000).toISOString()) : "");
const manat = (n: number) => `${n.toFixed(2)} ₼`;

/**
 * Bağlanan hesabın geri ödənişi (CRM "Geri ödənişlər" → `item.refund`). Pul HƏMİŞƏ sayt balansına qaytarılır
 * (CRM işçisi «Balansa qaytar» basanda — POST /api/partner/refund-credits). `pending` məbləğ təxminidir.
 */
export function CrmRefundNotice({ refund }: { refund: CrmSubscriptionItem["refund"] }) {
  if (!refund || !(refund.amountAzn > 0)) return null;
  if (refund.status === "credited") {
    return (
      <div className="mb-3 flex gap-2.5 rounded-2xl bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-900 ring-1 ring-emerald-500/30 dark:text-emerald-100">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" aria-hidden />
        <div className="min-w-0">
          <p className="font-bold">
            {manat(refund.amountAzn)} balansına qaytarıldı{refund.at ? ` — ${fmtDay(refund.at)}` : ""}
          </p>
          <p className="mt-0.5 text-xs">
            Bu hesab Netflix tərəfindən bağlandığı üçün istifadə etmədiyin müddətin pulu balansındadır. Onu saytda istənilən
            alış və ya abunəliyi uzatmaq üçün işlədə bilərsən.{" "}
            <Link href="/profile/wallet" className="font-semibold underline underline-offset-2">
              Balansa bax
            </Link>
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="mb-3 flex gap-2.5 rounded-2xl bg-sky-500/10 px-3 py-2.5 text-sm text-sky-900 ring-1 ring-sky-500/30 dark:text-sky-100">
      <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-300" aria-hidden />
      <div className="min-w-0">
        <p className="font-bold">Geri ödəniş: təxminən {manat(refund.amountAzn)} — balansına qaytarılacaq</p>
        <p className="mt-0.5 text-xs">
          Bu hesab Netflix tərəfindən bağlanıb. İstifadə etmədiyin müddətin pulu 1 ay ərzində növbə ilə honsell.site
          balansına yazılacaq — yazılanda burada görünəcək.
        </p>
      </div>
    </div>
  );
}

/** Kartı siyahıda olmayan geri ödənişlər (hesab bağlanıb, CRM onu artıq göstərmir) — Abunəliklərim-in yuxarısında. */
export function CrmRefundsList({ refunds }: { refunds: CrmRefundEntry[] }) {
  if (!refunds.length) return null;
  return (
    <section className="rounded-2xl bg-sky-500/10 p-4 text-sm text-sky-950 ring-1 ring-sky-500/30 dark:text-sky-50">
      <p className="flex items-center gap-2 font-bold">
        <Wallet className="h-4 w-4 text-sky-600 dark:text-sky-300" aria-hidden /> Geri ödənişlər
      </p>
      <p className="mt-0.5 text-xs">
        Netflix tərəfindən bağlanan hesablarda istifadə etmədiyin müddətin pulu honsell.site balansına qaytarılır — 1 ay ərzində,
        növbə ilə.
      </p>
      <ul className="mt-2 divide-y divide-sky-500/20">
        {refunds.map((r) => (
          <li key={r.ref} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0 truncate font-medium">{r.title}</span>
            <span className="shrink-0 text-right">
              <span className="block font-bold tabular-nums">{manat(r.amountAzn)}</span>
              <span className="block text-[11px] opacity-80">
                {r.status === "credited" ? `✓ balansına qaytarıldı${r.at ? ` · ${fmtDay(r.at)}` : ""}` : "növbədədir (təxmini)"}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
