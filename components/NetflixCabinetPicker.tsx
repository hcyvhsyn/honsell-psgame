"use client";

import { useMemo, useRef, useState } from "react";
import { useCart } from "@/lib/cart";
import { TermsModal, netflixTheme, resolveTerms } from "@/components/StreamingPlanPicker";
import { regularPriceCents } from "@/lib/crmSubscriptionPrice";
import type { VariantFeature } from "@/lib/streamingVariants";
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
   * dolu; seçilmiş paketin qiymətinin altında solğun sətir.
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

/**
 * Netflix otağı: paket → nəfər → müddət, sonra istifadə qaydalarının təsdiqi.
 * Digər xidmətlərin paylaşımlı planları (HBO Max, Prime…) `PackagePicker`-dədir.
 */
export default function NetflixCabinetPicker({
  tiers,
  products,
  initialKey,
  initialProductId,
}: {
  tiers: NetflixCabinetTier[];
  products: NetflixCabinetProduct[];
  initialKey?: string;
  /** Ana səhifə vitrinindən (`?mehsul=`) gələn paket: paket + nəfər + müddət onunla seçili açılır. */
  initialProductId?: string;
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
        Netflix üçün aktiv paket yoxdur.
      </div>
    );
  }

  const terms = resolveTerms(tier.code, tier.name);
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
