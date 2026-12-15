import { AlertTriangle, CheckCircle2, Clock, Hourglass, Wrench } from "lucide-react";
import type { CrmSupportTicket } from "@/lib/crmRenewals";

/**
 * CRM müraciətləri (`SupportTicket`) müştəri görünüşündə (2026-12) — Profil → Kömək siyahısı və Abunəliklərim
 * kartındakı "bu hesabda problem var" bildirişi. Hook YOXDUR (server + client işlədir).
 * Məqsəd: müştəri "problemim nə oldu?" deyə WhatsApp-a yazmasın — kod, mərhələ, təxmini vaxt burada.
 */

export type SupportTicket = CrmSupportTicket;

const STAGE: Record<SupportTicket["stage"], { label: string; cls: string; Icon: typeof Clock }> = {
  RECEIVED: { label: "Qəbul olunub", cls: "bg-sky-500/10 text-sky-700 ring-sky-500/30 dark:text-sky-300", Icon: Clock },
  IN_PROGRESS: {
    label: "Üzərində işləyirik",
    cls: "bg-violet-500/10 text-violet-700 ring-violet-500/30 dark:text-violet-300",
    Icon: Wrench,
  },
  WAITING: { label: "Gözləmədə", cls: "bg-amber-500/10 text-amber-700 ring-amber-500/35 dark:text-amber-300", Icon: Hourglass },
  RESOLVED: {
    label: "Həll olundu",
    cls: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300",
    Icon: CheckCircle2,
  },
};

/** dd.mm.yyyy, HH:MM (Asia/Baku, UTC+4) — brauzerin saat qurşağından asılı deyil. */
export function fmtBakuDateTime(iso: string | null): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  const d = new Date(t + 4 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export function StageChip({ stage }: { stage: SupportTicket["stage"] }) {
  const m = STAGE[stage];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${m.cls}`}>
      <m.Icon className="h-3.5 w-3.5" aria-hidden />
      {m.label}
    </span>
  );
}

/** ETA keçibsə "təxmini" yazmırıq — müştəriyə keçmiş vaxt göstərmək yalnız əsəbiləşdirir. */
function etaLine(t: SupportTicket): string | null {
  if (t.stage === "RESOLVED") return t.resolvedAt ? `Həll olundu: ${fmtBakuDateTime(t.resolvedAt)}` : null;
  if (t.etaAt && Date.parse(t.etaAt) > Date.now()) return `Təxmini həll: ${fmtBakuDateTime(t.etaAt)}`;
  return `Qeydə alınıb: ${fmtBakuDateTime(t.createdAt)}`;
}

export function TicketRow({ ticket, subscriptionTitle }: { ticket: SupportTicket; subscriptionTitle?: string | null }) {
  const account = ticket.scope === "ACCOUNT";
  return (
    <li className="rounded-2xl bg-zinc-100 px-3 py-2.5 dark:bg-white/[0.05]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm font-black text-zinc-900 dark:text-white">
          {account ? "Hesab problemi" : ticket.issue} · {ticket.platform}
          {subscriptionTitle ? <span className="font-semibold text-zinc-500 dark:text-zinc-400"> — {subscriptionTitle}</span> : null}
        </p>
        <StageChip stage={ticket.stage} />
      </div>
      <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
        <span className="font-mono font-bold">№ {ticket.code}</span>
        {etaLine(ticket) ? ` · ${etaLine(ticket)}` : ""}
      </p>
      {account && ticket.stage !== "RESOLVED" && (
        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
          Hesabın özündə problem var, komandamız məşğuldur. Həll olunanda WhatsApp-a xəbər gələcək — ayrıca yazmağa ehtiyac yoxdur.
        </p>
      )}
    </li>
  );
}

/**
 * Abunəlik kartının üstündə: slot "problemli" işarələnib (CRM `hasProblem` — mətn CRM-in `streaming_slot_problem`
 * mesajı ilə eynidir) və ya bu karta aid açıq müraciət var. Heç biri yoxdursa heç nə göstərmir.
 */
export function CardIssueNotice({
  kind,
  problem,
  tickets,
}: {
  kind: string;
  problem?: { since: string | null } | null;
  tickets: SupportTicket[];
}) {
  const open = tickets.filter((t) => t.stage !== "RESOLVED");
  if (!problem && open.length === 0) return null;
  const t = open[0] ?? null;
  return (
    <div className="mb-3 flex gap-2.5 rounded-2xl bg-amber-500/10 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-amber-500/30 dark:text-amber-100">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden />
      <div className="min-w-0">
        {problem ? (
          <>
            <p className="font-bold">Bu hesabda texniki problem var — komandamız məşğuldur.</p>
            <p className="mt-0.5 text-xs">
              {kind === "SLOT"
                ? "Sənə yeni kabinet təyin edib giriş məlumatlarını WhatsApp-a göndərəcəyik. "
                : "Həll olunan kimi WhatsApp-a xəbər gələcək. "}
              İstifadə edə bilmədiyin günlər müddətinə əlavə olunacaq — bizə yazmağa ehtiyac yoxdur.
            </p>
          </>
        ) : (
          <p className="font-bold">
            {t!.scope === "ACCOUNT" ? "Bu hesabda problem var, üzərində işləyirik" : `Müraciətin: ${t!.issue}`} — № {t!.code}
          </p>
        )}
        {t && (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <StageChip stage={t.stage} />
            {t.etaAt && Date.parse(t.etaAt) > Date.now() ? <span>Təxmini həll: {fmtBakuDateTime(t.etaAt)}</span> : null}
          </p>
        )}
      </div>
    </div>
  );
}
