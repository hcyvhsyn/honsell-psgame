"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, CircleAlert, Dot, ShoppingCart, Users, X } from "lucide-react";
import { useCart } from "@/lib/cart";
// Faylın öz `fmtManat`-ı "₼"-suzdur — ipucu sətri lib/format-ın "12.00 ₼" formatını işlədir.
import { fmtManat as fmtManatSign } from "@/lib/format";
import { TermsModal, netflixTheme, resolveTerms } from "@/components/StreamingPlanPicker";
import { regularPriceCents } from "@/lib/crmSubscriptionPrice";
import type { VariantFeature } from "@/lib/streamingVariants";
import { availableFor, canSellSeats } from "@/lib/streamingStockShared";
import { useStreamingAvailability } from "@/components/useStreamingAvailability";
import NetflixCabinetExperience, { NetflixCabinetTermsDialog } from "./NetflixCabinetExperience";

export type NetflixCabinetTier = {
  /** `?paket=` dəyəri. */
  key: string;
  /** `metadata.service`, məs. NETFLIX_YANIMDA. */
  code: string;
  name: string;
  features: VariantFeature[];
};

export type NetflixCabinetProduct = {
  id: string;
  title: string;
  imageUrl: string | null;
  priceAznCents: number;
  metadata: Record<string, unknown> | null;
  /**
   * CRM-də aktiv abunəçinin uzatma qiyməti (`crmRenewalHintCents`) — yalnız saytınkından ucuzdursa
   * dolu; seçilmiş paketin qiymətinin altında solğun sətir. Netflix-dən başqa xidmətlər ötürmür.
   */
  renewalAznCents?: number | null;
};

type Row = NetflixCabinetProduct & {
  code: string;
  seats: number;
  months: number;
  /** Kampaniya: üstündən xətlənən adi qiymət (`metadata.originalPriceAznCents`, CRM göndərir), yoxsa null. */
  regularCents: number | null;
};

function toRow(p: NetflixCabinetProduct): Row {
  const m = p.metadata ?? {};
  return {
    ...p,
    code: String(m.service ?? "").toUpperCase(),
    seats: Number(m.seats) || 1,
    months: Number(m.durationMonths) || 0,
    regularCents: regularPriceCents(m, p.priceAznCents),
  };
}

const uniqueSorted = (values: number[]) => Array.from(new Set(values)).sort((a, b) => a - b);

const fmtManat = (cents: number) => (cents / 100).toFixed(2);
/** Qənaət məbləği: tam manatdırsa kəsrsiz ("24 ₼"), deyilsə iki rəqəm. */
const fmtSaving = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : fmtManat(cents));

// Tailwind statik sinif tələb edir — müddət sayına görə desktop sütunu.
const LG_COLS = ["", "lg:grid-cols-1", "lg:grid-cols-2", "lg:grid-cols-3", "lg:grid-cols-4", "lg:grid-cols-5", "lg:grid-cols-6"];

export type NetflixDurationOffer = Row & {
  perMonthCents: number;
  /** Eyni müddəti aylıq alsaydı ödəyəcəyi məbləğ (1 aylıq qiymət × ay). */
  fullCents: number;
  savingCents: number;
  savingPct: number;
};

/**
 * Hər müddət üçün cəm, aylıq və 1 aylığa nisbətən qənaət — müştəri uzun müddətin sərfəli
 * olduğunu seçim etmədən görsün. 1 aylıq paket yoxdursa baza ən baha aylıq qiymətdir.
 */
function buildDurationOffers(rows: Row[]): NetflixDurationOffer[] {
  if (rows.length === 0) return [];
  const one = rows.find((r) => r.months === 1);
  const basePpm = one ? one.priceAznCents : Math.max(...rows.map((r) => r.priceAznCents / r.months));
  return rows
    .slice()
    .sort((a, b) => a.months - b.months)
    .map((r) => {
      const fullCents = Math.round(basePpm * r.months);
      const savingCents = Math.max(0, fullCents - r.priceAznCents);
      return {
        ...r,
        perMonthCents: r.priceAznCents / r.months,
        fullCents,
        savingCents,
        savingPct: fullCents > 0 ? Math.round((savingCents / fullCents) * 100) : 0,
      };
    });
}

function FeatureIcon({ tone }: { tone: VariantFeature["tone"] }) {
  const cls = "mt-1 h-3 w-3 shrink-0";
  if (tone === "bad") return <X aria-label="Yoxdur:" className={`${cls} text-rose-600 dark:text-rose-400`} />;
  if (tone === "warn") return <CircleAlert aria-label="Diqqət:" className={`${cls} text-amber-600 dark:text-amber-300`} />;
  if (tone === "neutral") return <Dot aria-hidden className={`${cls} text-zinc-500`} />;
  return <Check aria-hidden className={`${cls} text-emerald-600 dark:text-emerald-400`} />;
}

/**
 * İkinci addım (otaq): paket → nəfər → müddət, hamısı bir səhifədə.
 * Admin-dən qurulan "Paylaşımlı hesab" planları (HBO Max və s.) da eyni ekranı işlədir — `serviceLabel`.
 */
export default function NetflixCabinetPicker({
  tiers,
  products,
  initialKey,
  initialProductId,
  serviceLabel = "Netflix",
}: {
  tiers: NetflixCabinetTier[];
  products: NetflixCabinetProduct[];
  initialKey?: string;
  /** Ana səhifə vitrinindən (`?mehsul=`) gələn paket: paket + nəfər + müddət onunla seçili açılır. */
  initialProductId?: string;
  serviceLabel?: string;
}) {
  const cart = useCart();
  const rows = useMemo(() => products.map(toRow).filter((r) => r.months > 0), [products]);
  const available = useMemo(() => tiers.filter((t) => rows.some((r) => r.code === t.code)), [tiers, rows]);
  // Yalnız ilk render üçün — sonra müştərinin öz seçimi keçərlidir.
  const initialRow = initialProductId ? rows.find((r) => r.id === initialProductId) : undefined;
  const initialTierKey = initialRow ? tiers.find((t) => t.code === initialRow.code)?.key : undefined;

  const [tierKey, setTierKey] = useState(initialTierKey ?? initialKey ?? "");
  const [seatsWanted, setSeatsWanted] = useState(initialRow?.seats ?? 1);
  const [monthsWanted, setMonthsWanted] = useState(initialRow?.months ?? 0);
  const [termsOpen, setTermsOpen] = useState(false);
  const summaryRef = useRef<HTMLElement>(null);
  // Boş yer CRM slotlarıdır; Netflix stoksuzdur. Yüklənənə qədər və ya cavabda olmayan plan satışda sayılır.
  const availability = useStreamingAvailability(serviceLabel !== "Netflix");
  const freeSeats = (code: string) => availableFor(availability, code);
  const preselected = Boolean(initialRow);

  // Vitrindən konkret paketə gəlibsə seçim artıq hazırdır — səbət düyməsi olan xülasəni göstər.
  useEffect(() => {
    if (preselected && serviceLabel !== "Netflix") {
      summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [preselected, serviceLabel]);

  // Seçim mövcud birləşməyə düşmürsə ən yaxın mövcud dəyər götürülür (paket dəyişəndə də).
  const tier = available.find((t) => t.key === tierKey) ?? available[0] ?? null;
  const tierRows = rows.filter((r) => r.code === tier?.code);
  const seatOptions = uniqueSorted(tierRows.map((r) => r.seats));
  const seats = seatOptions.includes(seatsWanted) ? seatsWanted : seatOptions[0] ?? 1;
  const seatRows = tierRows.filter((r) => r.seats === seats);
  // Eyni müddətə iki paket düşərsə ucuzu götürülür.
  const offers = buildDurationOffers(
    uniqueSorted(seatRows.map((r) => r.months)).map(
      (m) => seatRows.filter((r) => r.months === m).sort((a, b) => a.priceAznCents - b.priceAznCents)[0],
    ),
  );
  const monthOptions = offers.map((o) => o.months);
  const months = monthOptions.includes(monthsWanted) ? monthsWanted : monthOptions[0] ?? 0;
  const selected = offers.find((o) => o.months === months) ?? null;
  const cheapest =
    offers.length > 1
      ? offers.reduce((min, o) => (o.perMonthCents < min.perMonthCents ? o : min), offers[0])
      : null;
  const bestOfferMonths = cheapest && cheapest.savingCents > 0 ? cheapest.months : null;

  if (!tier) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-8 text-center text-sm text-zinc-400">
        {serviceLabel} üçün aktiv paket yoxdur.
      </div>
    );
  }

  const terms = resolveTerms(tier.code, tier.name);
  const soldOut = !canSellSeats(freeSeats(tier.code), seats);
  const inCart = cart.hydrated && !!selected && cart.items.some((i) => i.id === selected.id);

  function addToCart() {
    if (!selected) return;
    cart.add({
      id: selected.id,
      title: selected.title,
      imageUrl: selected.imageUrl,
      finalAzn: selected.priceAznCents / 100,
      productType: "STREAMING",
    });
    setTermsOpen(false);
  }

  if (serviceLabel === "Netflix") {
    return (
      <>
        <NetflixCabinetExperience
          tiers={available}
          tier={tier}
          seats={seats}
          seatOptions={seatOptions}
          offers={offers}
          selected={selected}
          bestOfferMonths={bestOfferMonths}
          inCart={inCart}
          summaryRef={summaryRef}
          onTierChange={setTierKey}
          onSeatsChange={setSeatsWanted}
          onMonthsChange={setMonthsWanted}
          onAdd={() => (terms ? setTermsOpen(true) : addToCart())}
        />
        {termsOpen && terms && (
          <NetflixCabinetTermsDialog onClose={() => setTermsOpen(false)}>
            <TermsModal
              terms={terms}
              serviceLabel={`Netflix ${tier.name}`}
              theme={netflixTheme}
              mode="confirm"
              onClose={() => setTermsOpen(false)}
              onConfirm={addToCart}
            />
          </NetflixCabinetTermsDialog>
        )}
      </>
    );
  }

  const chip = (active: boolean) =>
    `rounded-full border px-4 py-2 text-sm font-bold transition ${
      active ? "border-violet-600 bg-violet-600 text-white" : "border-zinc-200 dark:border-white/15 bg-zinc-100 dark:bg-white/[0.04] text-zinc-200 hover:border-zinc-200 dark:hover:border-white/30"
    }`;

  return (
    // Eni səhifə konteyneridir (navbar/footer ilə eyni kənar) — burada max-w VERMƏ.
    <div className="space-y-8">
      <h2 className="text-3xl font-black text-white sm:text-4xl">Otağını seç</h2>

      <section aria-label="Paket">
        <p className="mb-3 text-sm font-bold text-zinc-300">Paket</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {available.map((t) => {
            const active = t.key === tier.key;
            // Birinci ekrandakı "ayda X ₼-dan" ilə eyni hesab: nəfərə bölünmür.
            const fromPpm = Math.min(
              ...rows.filter((r) => r.code === t.code).map((r) => r.priceAznCents / r.months),
            );
            return (
              <button
                key={t.key}
                type="button"
                aria-pressed={active}
                onClick={() => setTierKey(t.key)}
                className={`relative flex flex-col rounded-2xl border p-4 text-left transition ${
                  active ? "border-violet-500 bg-violet-500/10" : "border-zinc-200 dark:border-white/10 bg-zinc-950 hover:border-zinc-200 dark:hover:border-white/25"
                }`}
              >
                <span className="pr-6 text-lg font-black text-white">{t.name}</span>
                {active && <Check className="absolute right-3 top-4 h-5 w-5 text-violet-700 dark:text-violet-300" />}
                <span className="mt-1 text-xs font-semibold text-zinc-400">
                  {!canSellSeats(freeSeats(t.code), 1) ? (
                    <span className="text-amber-700 dark:text-amber-300">Stokda yoxdur</span>
                  ) : (
                    <>Ayda {(fromPpm / 100).toFixed(2)} ₼-dan</>
                  )}
                </span>
                {t.features.length > 0 && (
                  <ul className="mt-3 space-y-1.5 text-xs leading-5 text-zinc-300">
                    {t.features.map((f) => (
                      <li key={f.text} className="flex items-start gap-1.5">
                        <FeatureIcon tone={f.tone} />
                        {f.text}
                      </li>
                    ))}
                  </ul>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="Neçə nəfər">
        <p className="mb-3 text-sm font-bold text-zinc-300">Neçə nəfər?</p>
        <div className="flex flex-wrap items-center gap-2">
          {seatOptions.map((n) => (
            <button key={n} type="button" aria-pressed={n === seats} onClick={() => setSeatsWanted(n)} className={`inline-flex items-center gap-1.5 ${chip(n === seats)}`}>
              <Users className="h-4 w-4" />
              {n} nəfər
            </button>
          ))}
          <span className="text-xs text-zinc-500">Hər nəfərə ayrıca otaq verilir</span>
        </div>
      </section>

      <section aria-label="Neçə ay">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-sm font-bold text-zinc-300">Neçə ay?</p>
          {bestOfferMonths != null && (
            <p className="text-xs text-zinc-500">Uzun müddət götürəndə ayda daha az ödəyirsən</p>
          )}
        </div>
        <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${LG_COLS[Math.min(offers.length, 6)]}`}>
          {offers.map((o, i) => {
            const active = o.months === months;
            const best = o.months === bestOfferMonths;
            // Mobil 2 sütunda tək qalan son kart tam enə yayılır (adətən ən sərfəli müddət).
            const lastAlone = i === offers.length - 1 && offers.length % 2 === 1;
            return (
              <button
                key={o.months}
                type="button"
                aria-pressed={active}
                onClick={() => setMonthsWanted(o.months)}
                className={`relative flex flex-col rounded-2xl border p-4 text-left transition ${
                  lastAlone ? "col-span-2 sm:col-span-1" : ""
                } ${
                  active
                    ? "border-violet-500 bg-violet-500/10"
                    : best
                      ? "border-emerald-500/40 bg-zinc-950 hover:border-emerald-500/70"
                      : "border-zinc-200 dark:border-white/10 bg-zinc-950 hover:border-zinc-200 dark:hover:border-white/25"
                }`}
              >
                {best && (
                  // `uppercase` YOX — "Ə" böyük hərfi şriftdə kiçik "ə" kimi görünür.
                  <span className="absolute -top-2.5 left-3 rounded-full bg-emerald-500 px-2 py-0.5 text-[11px] font-black text-white">
                    Ən sərfəli
                  </span>
                )}
                <span className="flex items-center gap-2">
                  <span className="text-sm font-black text-white">{o.months} ay</span>
                  {o.savingPct > 0 && (
                    <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-black tabular-nums text-emerald-700 dark:text-emerald-300">
                      −{o.savingPct}%
                    </span>
                  )}
                  {active && <Check className="ml-auto h-4 w-4 text-violet-700 dark:text-violet-300" />}
                </span>
                <span className="mt-2 flex flex-wrap items-baseline gap-x-2">
                  <span className="text-2xl font-black tabular-nums text-white">{fmtManat(o.priceAznCents)} ₼</span>
                  {o.regularCents != null && (
                    <del className="text-sm font-bold tabular-nums text-zinc-500">{fmtManat(o.regularCents)} ₼</del>
                  )}
                </span>
                <span className="mt-0.5 text-xs font-semibold tabular-nums text-zinc-400">
                  ayda {fmtManat(o.perMonthCents)} ₼
                </span>
                <span
                  className={`mt-3 text-xs font-bold tabular-nums ${
                    o.savingCents > 0 || o.regularCents != null ? "text-emerald-600 dark:text-emerald-400" : "text-zinc-500"
                  }`}
                >
                  {o.regularCents != null
                    ? `Endirim −${Math.round((1 - o.priceAznCents / o.regularCents) * 100)}%`
                    : o.savingCents > 0
                      ? `${fmtSaving(o.savingCents)} ₼ qənaət`
                      : "Aylıq ödəniş"}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        ref={summaryRef}
        className="flex scroll-mt-24 flex-col gap-4 rounded-2xl border border-zinc-200 dark:border-white/10 bg-zinc-900/60 p-5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <p className="text-sm font-semibold text-zinc-300">
            {tier.name} · {seats} nəfər · {months} ay
          </p>
          {selected && (
            <>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-3xl font-black tabular-nums text-white">{fmtManat(selected.priceAznCents)} ₼</span>
                {(selected.regularCents != null || selected.savingCents > 0) && (
                  <span className="text-base font-bold tabular-nums text-zinc-500 line-through">
                    {fmtManat(selected.regularCents ?? selected.fullCents)} ₼
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs font-semibold tabular-nums text-zinc-400">
                ayda {fmtManat(selected.perMonthCents)} ₼
                {selected.savingCents > 0 && (
                  <span className="text-emerald-600 dark:text-emerald-400"> · {fmtSaving(selected.savingCents)} ₼ qənaət</span>
                )}
              </p>
              {selected.renewalAznCents != null && (
                <p className="mt-1 text-xs tabular-nums text-zinc-500">
                  Aktiv abunəçilər uzadanda: {fmtManatSign(selected.renewalAznCents)}
                </p>
              )}
            </>
          )}
        </div>
        {inCart ? (
          <Link href="/cart" className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-6 text-sm font-black text-emerald-700 dark:text-emerald-50">
            <Check className="h-4 w-4" />
            Səbətdədir, keç
          </Link>
        ) : (
          <button
            type="button"
            disabled={!selected || soldOut}
            onClick={() => (terms ? setTermsOpen(true) : addToCart())}
            className={`inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r px-6 text-sm font-black text-white disabled:opacity-50 ${netflixTheme.cta}`}
          >
            {soldOut ? (
              canSellSeats(freeSeats(tier.code), 1) ? (
                `Yalnız ${freeSeats(tier.code)} yer qalıb`
              ) : (
                "Stokda yoxdur"
              )
            ) : (
              <>
                <ShoppingCart className="h-4 w-4" />
                Səbətə əlavə et
              </>
            )}
          </button>
        )}
      </section>

      {termsOpen && terms && (
        <TermsModal
          terms={terms}
          serviceLabel={`${serviceLabel} ${tier.name}`}
          theme={netflixTheme}
          mode="confirm"
          onClose={() => setTermsOpen(false)}
          onConfirm={addToCart}
        />
      )}
    </div>
  );
}
