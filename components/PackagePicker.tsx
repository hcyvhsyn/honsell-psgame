"use client";

import { Suspense, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, CircleAlert, Dot, ShoppingCart, X } from "lucide-react";
import GiftCard from "./GiftCard";
import InstallmentHint from "./InstallmentHint";
import ServiceFeeNote from "./cart/ServiceFeeNote";
import { useStreamingAvailability } from "./useStreamingAvailability";
import { useCart } from "@/lib/cart";
import { availableFor, canSellSeats } from "@/lib/streamingStockShared";
import type { GiftCardSkin } from "@/lib/homeGiftCards";
import type { StreamingFeature } from "@/lib/streamingAccess";

/**
 * Abunəlik alış səhifəsi (PS Plus, EA Play, HBO Max, Prime Video, Gain…) — hamısı eyni sadə ekran:
 * solda seçilmiş paketin hədiyyə kartı, sağda plan → nəfər → müddət → qiymət və səbət düyməsi.
 *
 * Tək variantı olan addım GÖSTƏRİLMİR (bir plan / yalnız 1 nəfər). Müddətin yanında tam qiymət yazılır,
 * "ayda X ₼" yoxdur (2026-12, sahibin qərarı). E-poçt/şifrə istəyən paketlər bura düşmür — onlar
 * `StreamingPlanPicker`-dədir; Netflix otağı şərt modalı ilə `NetflixCabinetPicker`-dədir.
 *
 * `?mehsul=<id>` (ana səhifə kartı) paketi seçili açır. URL client-də oxunur ki, statik səhifələr
 * (`/ps-plus`, `/ea-play`) statik qalsın.
 */

export type PickerPlan = { key: string; name: string; skin: GiftCardSkin; points: StreamingFeature[] };
export type PickerPackage = {
  id: string;
  title: string;
  imageUrl: string | null;
  productType: string;
  planKey: string;
  months: number;
  seats: number;
  priceAznCents: number;
  /** Endirimdən əvvəlki qiymət; yoxdursa null. */
  originalAznCents: number | null;
  /** CRM slot stokunun açarı (streaming planı); null = limitsiz. */
  stockKey: string | null;
};

type Props = {
  brand: string;
  plans: PickerPlan[];
  packages: PickerPackage[];
  defaultPlanKey?: string;
  /** Düymənin altında bir cümləlik vacib qeyd. */
  note?: ReactNode;
  installment?: boolean;
};

const azn = (cents: number) => `${(cents / 100).toFixed(2)} ₼`;
const uniqueSorted = (values: number[]) => Array.from(new Set(values)).sort((a, b) => a - b);

export default function PackagePicker(props: Props) {
  return (
    <Suspense fallback={<PickerView {...props} initialId="" />}>
      <FromUrl {...props} />
    </Suspense>
  );
}

function FromUrl(props: Props) {
  const id = useSearchParams().get("mehsul") ?? "";
  const plan = useSearchParams().get("paket") ?? "";
  // Açar: eyni səhifədə başqa paketin linki açılanda seçim sıfırlansın.
  return <PickerView key={`${id}|${plan}`} {...props} defaultPlanKey={plan || props.defaultPlanKey} initialId={id} />;
}

function PointIcon({ tone }: { tone: StreamingFeature["tone"] }) {
  const cls = "mt-0.5 h-4 w-4 shrink-0";
  if (tone === "bad") return <X aria-label="Yoxdur:" className={`${cls} text-rose-600 dark:text-rose-400`} />;
  if (tone === "warn") return <CircleAlert aria-label="Diqqət:" className={`${cls} text-amber-600 dark:text-amber-300`} />;
  if (tone === "neutral") return <Dot aria-hidden className={`${cls} text-zinc-500`} />;
  return <Check aria-hidden className={`${cls} text-emerald-600 dark:text-emerald-400`} />;
}

function PickerView({ brand, plans, packages, defaultPlanKey, note, installment = false, initialId }: Props & { initialId: string }) {
  const { add, has, hydrated } = useCart();
  const availability = useStreamingAvailability(packages.some((p) => p.stockKey));
  const live = useMemo(() => plans.filter((plan) => packages.some((p) => p.planKey === plan.key)), [plans, packages]);
  const initial = packages.find((p) => p.id === initialId);

  const [planWanted, setPlanWanted] = useState(initial?.planKey ?? defaultPlanKey ?? "");
  const [seatsWanted, setSeatsWanted] = useState(initial?.seats ?? 1);
  const [monthsWanted, setMonthsWanted] = useState(initial?.months ?? 1);

  // Seçim mövcud birləşməyə düşmürsə (plan dəyişəndə) ən yaxın mövcud dəyər götürülür.
  const plan = live.find((p) => p.key === planWanted) ?? live[0] ?? null;
  const inPlan = packages.filter((p) => p.planKey === plan?.key);
  const seatOptions = uniqueSorted(inPlan.map((p) => p.seats));
  const seats = seatOptions.includes(seatsWanted) ? seatsWanted : seatOptions[0] ?? 1;
  const inSeats = inPlan.filter((p) => p.seats === seats);
  // Eyni müddətə iki paket düşərsə müştərinin seçdiyi, yoxsa ucuzu.
  const offers = uniqueSorted(inSeats.map((p) => p.months)).map((m) => {
    const same = inSeats.filter((p) => p.months === m).sort((a, b) => a.priceAznCents - b.priceAznCents);
    return same.find((p) => p.id === initialId) ?? same[0];
  });
  const selected = offers.find((o) => o.months === monthsWanted) ?? offers[0] ?? null;

  if (!plan || !selected) {
    return (
      <>
        <h1 className="text-3xl font-black tracking-tight text-zinc-950 dark:text-white sm:text-4xl">{brand}</h1>
        <p className="mt-6 rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-600 dark:border-white/15 dark:text-zinc-400">
          Hazırda satışda {brand} paketi yoxdur.
        </p>
      </>
    );
  }

  const oneMonth = offers.find((o) => o.months === 1);
  /** Kampaniya varsa onun endirimi, yoxsa eyni müddəti 1 aylıq paketlərlə almağa nisbətən qənaət. */
  const savingPct = (o: PickerPackage) => {
    const full = o.originalAznCents ?? (oneMonth && o.months > 1 ? oneMonth.priceAznCents * o.months : o.priceAznCents);
    return Math.max(0, Math.round((1 - o.priceAznCents / full) * 100));
  };
  const stockFor = (o: PickerPackage) => (o.stockKey ? canSellSeats(availableFor(availability, o.stockKey), o.seats) : true);
  const inStock = stockFor(selected);
  // 2 nəfərə yer çatmır, amma 1 yer var → neçə yer qaldığını de.
  const seatsLeft = selected.stockKey ? availableFor(availability, selected.stockKey) : null;
  const inCart = hydrated && has(selected.id);

  const label = "mb-2.5 text-sm font-bold text-zinc-700 dark:text-zinc-300";
  const option = (on: boolean) =>
    `rounded-2xl border text-left transition ${
      on
        ? "border-violet-600 bg-violet-50 ring-1 ring-violet-600 dark:border-violet-400 dark:bg-violet-500/15 dark:ring-violet-400"
        : "border-zinc-200 bg-white hover:border-violet-300 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-white/30"
    }`;

  return (
    <div className="grid gap-5 sm:gap-7 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] md:gap-10 lg:gap-14">
      <div className="mx-auto w-full max-w-[13.5rem] sm:max-w-sm md:mx-0 md:max-w-none">
        <GiftCard
          skin={plan.skin}
          brand={brand}
          plan={live.length > 1 ? plan.name : ""}
          months={selected.months}
          detail={seats > 1 ? `${seats} nəfər` : ""}
          discountPct={selected.originalAznCents ? savingPct(selected) : 0}
          className="shadow-[0_24px_48px_-24px_rgba(24,24,27,0.6)] md:sticky md:top-28"
        />
      </div>

      <div className="min-w-0 space-y-5 sm:space-y-6">
        <h1 className="text-3xl font-black tracking-tight text-zinc-950 dark:text-white sm:text-4xl">{brand}</h1>

        {live.length > 1 && (
          <section aria-label="Paket">
            <p className={label}>Paket</p>
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(live.length, 3)}, minmax(0, 1fr))` }}>
              {live.map((p) => (
                <button key={p.key} type="button" aria-pressed={p.key === plan.key} onClick={() => setPlanWanted(p.key)} className={`${option(p.key === plan.key)} px-3 py-3 text-center`}>
                  <span className="text-sm font-black text-zinc-950 dark:text-white sm:text-base">{p.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {plan.points.length > 0 && (
          <ul className="space-y-1.5">
            {plan.points.map((point) => (
              <li key={point.text} className="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                <PointIcon tone={point.tone} />
                {point.text}
              </li>
            ))}
          </ul>
        )}

        {seatOptions.length > 1 && (
          <section aria-label="Neçə nəfər">
            <p className={label}>Neçə nəfər?</p>
            <div className="flex flex-wrap gap-2">
              {seatOptions.map((n) => (
                <button key={n} type="button" aria-pressed={n === seats} onClick={() => setSeatsWanted(n)} className={`${option(n === seats)} px-5 py-2.5 text-sm font-black text-zinc-950 dark:text-white`}>
                  {n} nəfər
                </button>
              ))}
            </div>
          </section>
        )}

        <section aria-label="Müddət">
          <p className={label}>Müddət</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(8.25rem,1fr))]">
            {offers.map((o) => {
              const saving = savingPct(o);
              return (
                <button key={o.id} type="button" aria-pressed={o.id === selected.id} onClick={() => setMonthsWanted(o.months)} className={`${option(o.id === selected.id)} px-3 py-3`}>
                  <span className="flex flex-wrap items-center gap-x-1.5 text-base font-black text-zinc-950 dark:text-white">
                    {o.months} ay
                    {saving > 0 && <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">−{saving}%</span>}
                  </span>
                  <span className="mt-0.5 flex flex-wrap gap-x-1.5 text-sm font-semibold tabular-nums text-zinc-600 dark:text-zinc-400">
                    {azn(o.priceAznCents)}
                    {o.originalAznCents != null && <del className="text-xs leading-5 text-zinc-500">{azn(o.originalAznCents)}</del>}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="border-t border-zinc-200 pt-5 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <p className="flex items-baseline gap-2">
              <span className="text-3xl font-black tabular-nums text-zinc-950 dark:text-white sm:text-4xl">{azn(selected.priceAznCents)}</span>
              {selected.originalAznCents != null && (
                <span className="text-sm font-semibold tabular-nums text-zinc-500 line-through">{azn(selected.originalAznCents)}</span>
              )}
            </p>
            {inCart ? (
              <Link
                href="/cart"
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-7 text-sm font-black text-emerald-700 dark:text-emerald-300 sm:w-auto"
              >
                <Check className="h-4 w-4" />
                Səbətdədir, keç
              </Link>
            ) : (
              <button
                type="button"
                disabled={!inStock}
                onClick={() =>
                  add({
                    id: selected.id,
                    title: selected.title,
                    imageUrl: selected.imageUrl,
                    finalAzn: selected.priceAznCents / 100,
                    productType: selected.productType,
                  })
                }
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 px-7 text-sm font-black text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {inStock && <ShoppingCart className="h-4 w-4" />}
                {inStock ? "Səbətə əlavə et" : seatsLeft ? `Yalnız ${seatsLeft} yer qalıb` : "Stokda yoxdur"}
              </button>
            )}
          </div>
          {installment && <InstallmentHint priceAzn={selected.priceAznCents / 100} variant="card" className="mt-3" />}
          <ServiceFeeNote className="mt-3" />
          {note && <div className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">{note}</div>}
        </section>
      </div>
    </div>
  );
}
