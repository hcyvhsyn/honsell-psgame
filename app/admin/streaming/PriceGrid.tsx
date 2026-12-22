"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, MoreHorizontal, RotateCcw } from "lucide-react";
import { STREAMING_DURATION_OPTIONS } from "@/lib/streamingAccess";
import { CRM_PAUSED_NOTE, CRM_PRICE_LOCK_NOTE, CRM_PRICE_PENDING_NOTE, isCrmPaused, isCrmPriced, waitsCrmPrice } from "@/lib/crmSubscriptionPrice";
import { btn, postStreaming } from "./adminUi";
import { formatAzn, readProductMeta, type AdminProduct, type TierView } from "./streamingAdminModel";

type CellKey = `${number}:${number}`;

const cellKey = (months: number, seats: number): CellKey => `${months}:${seats}`;

/**
 * Plan üçün satış cədvəli: müddət × nəfər. **Qiymət burada yazılmır** — CRM /pricing tək mənbədir
 * (`isAdminPriceLocked`, 2026-11-30). Xana yalnız "satışda / söndürülüb" açarıdır; dəyişikliklər "Yadda saxla"
 * ilə bir sorğuda gedir (SAVE_PRICE_GRID).
 *
 * Xana növləri: CRM qiyməti var ("CRM") · köhnə sayt qiyməti, CRM-də plan bağlanmayıb (sarı) · qiymət yoxdur —
 * açılsa "CRM qiyməti gözlənilir" (CRM ilk qiyməti göndərəndə paket özü satışa çıxır).
 */
export default function PriceGrid({
  tier,
  onSaved,
  onOpenPackage,
}: {
  tier: TierView;
  onSaved: () => Promise<void>;
  onOpenPackage: (product: AdminProduct) => void;
}) {
  // Hər xana üçün paket: əvvəl aktiv, sonra qiymətli, sonra istənilən.
  const cells = useMemo(() => {
    const map = new Map<CellKey, AdminProduct[]>();
    for (const p of tier.products) {
      const m = readProductMeta(p);
      const key = cellKey(m.durationMonths, m.seats);
      map.set(key, [...(map.get(key) ?? []), p]);
    }
    const pick = new Map<CellKey, AdminProduct>();
    for (const [key, list] of map) {
      const chosen =
        list.find((p) => p.isActive) ?? list.find((p) => p.priceAznCents > 0) ?? list.find((p) => waitsCrmPrice(p.metadata)) ?? list[0];
      pick.set(key, chosen);
    }
    return pick;
  }, [tier.products]);

  const initial = useMemo(() => {
    const out: Record<string, boolean> = {};
    for (const months of STREAMING_DURATION_OPTIONS) {
      for (const seats of tier.seats) {
        const p = cells.get(cellKey(months, seats));
        out[cellKey(months, seats)] = Boolean(p && (p.isActive || waitsCrmPrice(p.metadata)));
      }
    }
    return out;
  }, [cells, tier.seats]);

  const [draft, setDraft] = useState<Record<string, boolean>>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Server təzə data qaytaranda cədvəl yenilənir — yalnız BU planın vəziyyəti dəyişibsə.
  const initialSig = JSON.stringify(initial);
  useEffect(() => {
    setDraft(JSON.parse(initialSig) as Record<string, boolean>);
  }, [initialSig]);

  const changed = Object.keys(initial).filter((k) => Boolean(draft[k]) !== initial[k]);

  async function save() {
    if (changed.length === 0) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const res = await postStreaming<{ created: number; updated: number; disabled: number; waitingCrm?: number }>({
      action: "SAVE_PRICE_GRID",
      service: tier.code,
      variantSlug: tier.variantSlug,
      cells: changed.map((k) => {
        const [months, seats] = k.split(":").map(Number);
        return { durationMonths: months, seats, on: Boolean(draft[k]) };
      }),
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    const parts = [
      res.data.updated ? `${res.data.updated} satışa çıxdı` : "",
      res.data.disabled ? `${res.data.disabled} satışdan çıxdı` : "",
      res.data.waitingCrm ? `${res.data.waitingCrm} CRM qiymətini gözləyir` : "",
    ].filter(Boolean);
    setNotice(parts.length ? parts.join(" · ") : "Dəyişiklik yoxdur");
    await onSaved();
  }

  function cell(months: number, seats: number) {
    const key = cellKey(months, seats);
    const on = Boolean(draft[key]);
    const dirty = changed.includes(key);
    const product = cells.get(key) ?? null;
    const price = product && product.priceAznCents > 0 ? product.priceAznCents : null;
    const crm = product != null && isCrmPriced(product.metadata);
    const perMonth = price != null && months > 1 ? price / 100 / months : null;
    const label = `${months} ay${seats > 1 ? `, ${seats} nəfər` : ""}`;

    let state: { text: string; cls: string; title: string };
    if (!on && product && !product.isActive && isCrmPaused(product.metadata)) {
      state = { text: "CRM-dən dayandırılıb", cls: "text-rose-600", title: CRM_PAUSED_NOTE };
    } else if (price == null) {
      state = on
        ? { text: "CRM qiyməti gözlənilir", cls: "text-amber-700", title: CRM_PRICE_PENDING_NOTE }
        : { text: "qiymət yoxdur", cls: "text-zinc-400", title: CRM_PRICE_PENDING_NOTE };
    } else if (!crm) {
      state = {
        text: "CRM-də bağlanmayıb",
        cls: "text-amber-700",
        title: "Köhnə sayt qiyməti — CRM /pricing → Sayt qiymətləri-ndə planı bağla, qiymət oradan gələcək",
      };
    } else {
      state = { text: perMonth != null ? `≈ ${perMonth.toFixed(2)} ₼/ay` : "", cls: "text-zinc-500", title: CRM_PRICE_LOCK_NOTE };
    }

    return (
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <div
            title={state.title}
            className={`flex min-w-0 flex-1 items-center justify-between gap-1 rounded-lg border px-2.5 py-1.5 text-sm tabular-nums ${
              on ? "bg-admin-card" : "bg-admin-chip text-zinc-400"
            } ${dirty ? "border-amber-500" : "border-admin-line"}`}
          >
            <span className={on ? "text-zinc-900" : "line-through"}>{price != null ? `${formatAzn(price)} ₼` : "—"}</span>
            {crm && <span className="rounded bg-sky-500/15 px-1 text-[10px] font-bold leading-4 text-sky-700">CRM</span>}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`${label}: ${on ? "satışdan çıxar" : "satışa çıxar"}`}
            title={on ? "Satışdadır — söndür" : "Söndürülüb — satışa çıxar"}
            onClick={() => {
              setNotice(null);
              setDraft((d) => ({ ...d, [key]: !on }));
            }}
            className={`relative h-5 w-9 shrink-0 rounded-full transition ${on ? "bg-emerald-600" : "bg-zinc-300"}`}
          >
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${on ? "left-[18px]" : "left-0.5"}`} />
          </button>
          {product ? (
            <button
              type="button"
              onClick={() => onOpenPackage(product)}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-zinc-500 hover:bg-admin-chip hover:text-violet-700"
              title="Paket detalları (ad, şəkil)"
              aria-label="Paket detalları"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          ) : (
            // Xanalar eyni endə qalsın.
            <span className="h-7 w-7 shrink-0" aria-hidden />
          )}
        </div>
        <p className={`mt-0.5 h-4 truncate text-[10px] tabular-nums ${state.cls}`} title={state.title}>
          {dirty ? (on ? "satışa çıxacaq" : "satışdan çıxacaq") : state.text}
        </p>
      </div>
    );
  }

  const singleSeat = tier.seats.length === 1;

  return (
    <div>
      <p className="mb-2 text-xs text-zinc-500">
        Qiymətlər CRM /pricing-dən gəlir — burada yalnız hansı müddətin satışda olduğunu seçirsən.
      </p>
      {singleSeat ? (
        <div className="grid max-w-3xl grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-5">
          {STREAMING_DURATION_OPTIONS.map((months) => (
            <div key={months}>
              <p className="mb-1 text-[11px] font-semibold text-zinc-500">{months} ay</p>
              {cell(months, 1)}
            </div>
          ))}
        </div>
      ) : (
        <div className="max-w-xl overflow-x-auto">
          <table className="w-full min-w-[300px] border-separate border-spacing-x-2 border-spacing-y-0.5">
            <thead>
              <tr className="text-left text-[11px] font-semibold text-zinc-500">
                <th className="w-16 pb-1 font-semibold">Müddət</th>
                {tier.seats.map((s) => (
                  <th key={s} className="pb-1 font-semibold">
                    {s} nəfər
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {STREAMING_DURATION_OPTIONS.map((months) => (
                <tr key={months}>
                  <td className="pt-1.5 align-top text-sm font-semibold text-zinc-700">{months} ay</td>
                  {tier.seats.map((s) => (
                    <td key={s} className="align-top">
                      {cell(months, s)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={save} disabled={saving || changed.length === 0} className={btn.primary}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Yadda saxla{changed.length > 0 ? ` (${changed.length})` : ""}
        </button>
        {changed.length > 0 && !saving && (
          <button type="button" onClick={() => setDraft(initial)} className={btn.ghost}>
            <RotateCcw className="h-3.5 w-3.5" /> Geri qaytar
          </button>
        )}
        {error && <span className="text-xs text-rose-600">{error}</span>}
        {notice && !error && <span className="text-xs text-emerald-700">✓ {notice}</span>}
      </div>
    </div>
  );
}
