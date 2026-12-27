"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Info,
  KeyRound,
  Monitor,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Tv,
  UserRound,
  Users,
} from "lucide-react";
import type { NetflixCabinetTier, NetflixDurationOffer } from "./NetflixCabinetPicker";
import styles from "./NetflixCabinetExperience.module.css";

const money = (cents: number) => (cents / 100).toFixed(2);

const TIER_PRESENTATION: Record<string, {
  Icon: typeof Smartphone;
  devices: string;
  distinction: string;
}> = {
  yanimda: { Icon: Smartphone, devices: "Telefon, planşet və kompüter", distinction: "TV üçün nəzərdə tutulmayıb" },
  evimde: { Icon: Tv, devices: "Televizor da daxil", distinction: "Dövri texniki kəsinti ola bilər" },
  evimdevip: { Icon: Sparkles, devices: "Televizor da daxil", distinction: "Daha az texniki kəsinti" },
};

type Props = {
  tiers: NetflixCabinetTier[];
  tier: NetflixCabinetTier;
  seats: number;
  seatOptions: number[];
  offers: NetflixDurationOffer[];
  selected: NetflixDurationOffer | null;
  bestOfferMonths: number | null;
  inCart: boolean;
  summaryRef: RefObject<HTMLElement>;
  onTierChange: (key: string) => void;
  onSeatsChange: (seats: number) => void;
  onMonthsChange: (months: number) => void;
  onAdd: () => void;
};

export default function NetflixCabinetExperience({
  tiers, tier, seats, seatOptions, offers, selected, bestOfferMonths, inCart,
  summaryRef, onTierChange, onSeatsChange, onMonthsChange, onAdd,
}: Props) {
  const warning = tier.features.find((feature) => feature.tone === "warn");
  const deviceRestriction = tier.features.find((feature) => feature.tone === "bad");
  const selectedInfo = TIER_PRESENTATION[tier.key];

  return (
    <div className={styles.experience}>
      <header className={styles.intro}>
        <div className={styles.brandLine}>
          <Image src="/brands/netflix-n.webp" width={28} height={28} alt="" />
          <span>NETFLIX</span><i /><span>SƏNƏ AİD OTAQ</span>
        </div>
        <h2>Netflix otağını <span>seç.</span></h2>
        <p>Hesab bizim, otaq sənin. Üç sadə seçimlə abunəliyini hazırla.</p>
      </header>

      <div className={styles.layout}>
        <div className={styles.configuration}>
          <fieldset className={styles.step}>
            <legend className={styles.stepTitle}><span>01</span> Harada izləyəcəksən?</legend>
            <p className={styles.stepHint}>İstifadə edəcəyin cihazlara uyğun paketi seç.</p>
            <div className={styles.tiers}>
              {tiers.map((option) => {
                const active = option.key === tier.key;
                const presentation = TIER_PRESENTATION[option.key];
                const Icon = presentation?.Icon ?? Monitor;
                return (
                  <label key={option.key} className={`${styles.tier} ${active ? styles.selected : ""}`}>
                    <input type="radio" name="netflix-tier" value={option.key} checked={active} onChange={() => onTierChange(option.key)} className={styles.radioInput} />
                    <span className={styles.tierIcon}><Icon size={22} strokeWidth={1.6} aria-hidden="true" /></span>
                    <span className={styles.selectionMark} aria-hidden="true">{active && <Check size={12} strokeWidth={3} />}</span>
                    <span className={styles.tierText}>
                      <strong>{option.name}</strong>
                      <span className={styles.deviceText}>{presentation?.devices ?? option.features[0]?.text}</span>
                      <span className={styles.distinction}>{presentation?.distinction ?? option.features[1]?.text}</span>
                    </span>
                  </label>
                );
              })}
            </div>

            {(warning || deviceRestriction) && (
              <p className={styles.planNote}>
                <Info size={15} aria-hidden="true" />
                <span><strong>{tier.name}:</strong> {warning?.text ?? deviceRestriction?.text}.</span>
              </p>
            )}
            <details className={styles.comparison}>
              <summary>Paketlərin bütün fərqləri <ChevronDown size={14} aria-hidden="true" /></summary>
              <div className={styles.comparisonGrid}>
                {tiers.map((option) => (
                  <div key={option.key}>
                    <strong>{option.name}</strong>
                    <ul>{option.features.map((feature) => <li key={feature.text}>{feature.text}</li>)}</ul>
                  </div>
                ))}
              </div>
            </details>
          </fieldset>

          <fieldset className={`${styles.step} ${styles.seatStep}`}>
            <legend className={styles.stepTitle}><span>02</span> Neçə nəfər izləyəcək?</legend>
            <div className={styles.seatRow}>
              <div className={styles.seatOptions}>
                {seatOptions.map((count) => {
                  const Icon = count === 1 ? UserRound : Users;
                  return (
                    <label key={count} className={`${styles.seat} ${count === seats ? styles.selected : ""}`}>
                      <input type="radio" name="netflix-seats" value={count} checked={count === seats} onChange={() => onSeatsChange(count)} className={styles.radioInput} />
                      <Icon size={17} aria-hidden="true" /> {count} nəfər
                    </label>
                  );
                })}
              </div>
              <p>Hər nəfərə ayrıca otaq və PIN.</p>
            </div>
          </fieldset>

          <fieldset className={styles.step}>
            <legend className={styles.stepTitle}><span>03</span> Nə qədər davam etsin?</legend>
            <p className={styles.stepHint}>Göstərilən qiymət {seats} nəfər üçün bütün müddəti əhatə edir.</p>
            <div className={styles.durations} data-count={offers.length}>
              {offers.map((offer) => {
                const active = offer.id === selected?.id;
                return (
                  <label key={offer.months} className={`${styles.duration} ${active ? styles.selected : ""}`}>
                    <input type="radio" name="netflix-duration" value={offer.months} checked={active} onChange={() => onMonthsChange(offer.months)} className={styles.radioInput} />
                    <span className={styles.durationTop}><strong>{offer.months} ay</strong>{active && <Check size={13} aria-hidden="true" />}</span>
                    <span className={styles.durationPrice}>{money(offer.priceAznCents)} <span>₼</span></span>
                    <span className={styles.durationSaving}>
                      {offer.regularCents != null
                        ? `Endirim −${Math.round((1 - offer.priceAznCents / offer.regularCents) * 100)}%`
                        : offer.savingPct > 0
                          ? `−${offer.savingPct}% qənaət`
                          : "Standart qiymət"}
                    </span>
                    {offer.months === bestOfferMonths && <span className={styles.bestValue}>Ən sərfəli</span>}
                  </label>
                );
              })}
            </div>
            {bestOfferMonths != null && <p className={styles.durationFootnote}>Qənaət eyni paketi aylıq almaqla müqayisə olunur.</p>}
          </fieldset>
        </div>

        <aside ref={summaryRef} className={styles.summary} aria-labelledby="netflix-order-title">
          <div className={styles.preview} aria-hidden="true">
            <span className={styles.previewBrand}>NETFLIX</span>
            <span className={styles.quality}>4K UHD</span>
            <span className={styles.profileArt}>
              <span className={styles.profile}><i /><i /><b /></span>
              {seats > 1 && <span className={`${styles.profile} ${styles.secondProfile}`}><i /><i /><b /></span>}
            </span>
            <span className={styles.previewCaption}>SƏNİN OTAĞIN. SƏNİN HEKAYƏLƏRİN.</span>
          </div>

          <div className={styles.summaryContent}>
            <div className={styles.summaryHeading}><h3 id="netflix-order-title">Sifarişin xülasəsi</h3></div>
            <dl className={styles.breakdown}>
              <div><dt>Paket</dt><dd>{tier.name}</dd></div>
              <div><dt>İstifadəçi</dt><dd>{seats} nəfər · {seats} otaq</dd></div>
              <div><dt>Müddət</dt><dd>{selected?.months ?? "—"} ay</dd></div>
            </dl>

            {selected && (
              <div className={styles.priceBlock}>
                <div className={styles.totalLabel}><span>Yekun ödəniş</span>{selected.savingCents > 0 && <span className={styles.savings}>{money(selected.savingCents)} ₼ qənaət</span>}</div>
                <p className={styles.total}><strong>{money(selected.priceAznCents)} <span>₼</span></strong>{(selected.regularCents != null || selected.savingCents > 0) && <del>{money(selected.regularCents ?? selected.fullCents)} ₼</del>}</p>
                <p className={styles.monthly}>Ayda {money(selected.perMonthCents)} ₼ · {selected.months} ay üçün birdəfəlik ödəniş</p>
                {selected.renewalAznCents != null && <p className={styles.renewal}>Aktiv abunəçilər üçün uzatma: {money(selected.renewalAznCents)} ₼</p>}
              </div>
            )}

            <div className={styles.desktopAction}><PurchaseAction inCart={inCart} disabled={!selected} onAdd={onAdd} /></div>
            <p className={styles.paymentHint}>Ödəniş səbətdə tamamlanır.</p>
            <div className={styles.deliveryNote}><KeyRound size={17} aria-hidden="true" /><p>E-poçt, şifrə və otağının PIN kodu sifarişin tamamlandıqdan sonra təqdim olunur.</p></div>
          </div>
        </aside>
      </div>

      <div className={styles.bottomNote}>
        <p><ShieldCheck size={15} aria-hidden="true" /> {selectedInfo?.devices ?? "Seçdiyin paketə uyğun cihazlarda izləmə"}</p>
        <Link href="/faq"><CircleHelp size={15} aria-hidden="true" /> Sualın var? Kömək mərkəzi <ArrowRight size={13} aria-hidden="true" /></Link>
      </div>

      <div className={styles.mobilePurchase} aria-label="Sifarişi tamamla">
        <div><span>{tier.name} · {seats} nəfər · {selected?.months ?? "—"} ay</span><strong>{selected ? money(selected.priceAznCents) : "—"} <span>₼</span><small> cəmi</small></strong></div>
        <PurchaseAction inCart={inCart} disabled={!selected} onAdd={onAdd} />
      </div>
      <p className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
        {tier.name}, {seats} nəfər, {selected?.months ?? 0} ay. Yekun qiymət {selected ? money(selected.priceAznCents) : "0"} manat.
      </p>
    </div>
  );
}

function PurchaseAction({ inCart, disabled, onAdd }: { inCart: boolean; disabled: boolean; onAdd: () => void }) {
  return inCart ? (
    <Link href="/cart" className={`${styles.purchaseButton} ${styles.added}`}><Check size={17} aria-hidden="true" /> Səbətə keç <ArrowRight size={16} aria-hidden="true" /></Link>
  ) : (
    <button type="button" className={styles.purchaseButton} onClick={onAdd} disabled={disabled}><ShoppingBag size={17} aria-hidden="true" /> Səbətə əlavə et <ArrowRight size={16} aria-hidden="true" /></button>
  );
}

/** Reuse the existing consent rules inside a native, keyboard-accessible dialog. */
export function NetflixCabinetTermsDialog({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);
  return <dialog ref={dialogRef} className={styles.termsDialog} aria-label="Netflix paketinin istifadə qaydaları" onCancel={(event) => { event.preventDefault(); onClose(); }}>{children}</dialog>;
}
