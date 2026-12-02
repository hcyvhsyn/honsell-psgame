"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowRight, Check, Headphones, Info, KeyRound, UserRound, Users, X } from "lucide-react";
import { useCart, type PlatformAccountCredential } from "@/lib/cart";
import { SPOTIFY_PLAN_LABELS, SPOTIFY_PLAN_TIERS, type SpotifyPlanTier } from "@/lib/platformSubscriptions";
import SpotifyAccountsModal from "./SpotifyAccountsModal";
import SpotifyPurchaseDialog from "./SpotifyPurchaseDialog";
import styles from "./SpotifyPlanPicker.module.css";

type Product = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  priceAznCents: number;
  metadata: Record<string, unknown> | null;
  renewalAznCents?: number | null;
};

type Props = {
  products: Product[];
  service: { code: string; slug: string; label: string; tagline: string; description: string; heroImageUrl: string | null };
};

type PlanItem = {
  product: Product;
  tier: SpotifyPlanTier;
  months: number | null;
  slots: number;
  originalCents: number | null;
  terms: string | null;
};

const money = (cents: number) => (cents / 100).toFixed(2);
const duration = (months: number | null) => months ? `${months} ay` : "Abunəlik";
const PLAN_COPY: Record<SpotifyPlanTier, { Icon: typeof UserRound; description: string }> = {
  INDIVIDUAL: { Icon: UserRound, description: "Yalnız sən və sevdiyin musiqilər." },
  DUO: { Icon: Users, description: "İki ayrı hesab, hərəyə öz musiqisi." },
  FAMILY: { Icon: Users, description: "Hər kəsin öz hesabı və pleylisti." },
};

function readProduct(product: Product): PlanItem | null {
  const meta = product.metadata ?? {};
  const tier = String(meta.planTier ?? "").toUpperCase() as SpotifyPlanTier;
  if (!SPOTIFY_PLAN_TIERS.includes(tier)) return null;
  const months = Number(meta.durationMonths);
  const slots = Number(meta.accountSlots);
  const original = Number(meta.originalPriceAznCents);
  return {
    product, tier,
    months: Number.isInteger(months) && months > 0 ? months : null,
    slots: Number.isInteger(slots) && slots >= 1 ? slots : 1,
    originalCents: Number.isFinite(original) && original > product.priceAznCents ? original : null,
    terms: typeof meta.terms === "string" && meta.terms.trim() ? meta.terms.trim() : null,
  };
}

export default function SpotifyPlanPicker(props: Props) {
  const searchParams = useSearchParams();
  const productId = searchParams.get("mehsul") ?? "";
  // Also reset selection when another product link opens within this same route.
  return <SpotifyPlanSelection key={productId} {...props} initialProductId={productId} />;
}

function SpotifyPlanSelection({ products, service, initialProductId }: Props & { initialProductId: string }) {
  const cart = useCart();
  const items = useMemo(() => products.map(readProduct).filter((item): item is PlanItem => item !== null), [products]);
  const groups = useMemo(() => SPOTIFY_PLAN_TIERS.flatMap((tier) => {
    const plans = items.filter((item) => item.tier === tier).sort((a, b) => (a.months ?? 0) - (b.months ?? 0) || a.product.priceAznCents - b.product.priceAznCents);
    return plans.length ? [{ tier, plans }] : [];
  }), [items]);
  const [selectedId, setSelectedId] = useState(initialProductId);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const selected = items.find((item) => item.product.id === selectedId) ?? groups[0]?.plans[0];

  if (!selected) return <div className={`${styles.theme} ${styles.empty}`}>Hazırda aktiv Premium paketi yoxdur.</div>;

  const currentPlans = groups.find((group) => group.tier === selected.tier)!.plans;
  const { product, tier, slots, months } = selected;
  const planLabel = SPOTIFY_PLAN_LABELS[tier];
  const inCart = cart.hydrated && cart.has(product.id);
  const hasTerms = items.some((item) => item.terms);

  function selectTier(nextTier: SpotifyPlanTier) {
    const plans = groups.find((group) => group.tier === nextTier)!.plans;
    setSelectedId((plans.find((item) => item.months === months) ?? plans[0]).product.id);
  }

  function add(accounts: PlatformAccountCredential[], hasAccount: boolean) {
    cart.add({
      id: product.id, title: product.title,
      imageUrl: product.imageUrl ?? service.heroImageUrl,
      finalAzn: product.priceAznCents / 100, productType: "PLATFORM",
      streaming: { accounts, platformKind: "SPOTIFY", hasAccount },
    });
    cart.updateStreaming(product.id, { accounts, platformKind: "SPOTIFY", hasAccount });
    setAccountsOpen(false);
  }

  const purchaseAction = inCart ? (
    <Link href="/cart" className={styles.primary}><Check size={17} aria-hidden="true" /> Səbətə keç <ArrowRight size={16} aria-hidden="true" /></Link>
  ) : (
    <button type="button" className={styles.primary} onClick={() => setAccountsOpen(true)}>Davam et <ArrowRight size={17} aria-hidden="true" /></button>
  );

  return (
    <div className={`${styles.theme} ${styles.experience}`}>
      <header className={styles.intro}>
        <div className={styles.brand}><Image src="/brands/spotify.webp" alt="" width={28} height={28} /><span>{service.label}</span><i /> MUSİQİ SƏNİN RİTMİNDƏ</div>
        <h1>Premium planını <span>seç.</span></h1>
        <p>Öz hesabın, öz pleylistlərin. Sənə uyğun planla dinləməyə davam et.</p>
      </header>

      <div className={styles.layout}>
        <div className={styles.configuration}>
          <fieldset className={styles.step}>
            <legend className={styles.stepTitle}><span>01</span> Kimlər dinləyəcək?</legend>
            <p className={styles.hint}>Hər kəs öz hesabından istifadə edir.</p>
            <div className={styles.plans}>
              {groups.map((group) => {
                const { Icon, description } = PLAN_COPY[group.tier];
                const active = group.tier === tier;
                const counts = Array.from(new Set(group.plans.map((item) => item.slots))).sort((a, b) => a - b);
                const countLabel = counts.length === 1 ? String(counts[0]) : `${counts[0]}–${counts[counts.length - 1]}`;
                return (
                  <label key={group.tier} className={`${styles.plan} ${active ? styles.selected : ""}`}>
                    <input className={styles.radio} type="radio" name="spotify-tier" value={group.tier} checked={active} onChange={() => selectTier(group.tier)} />
                    <span className={styles.planIcon}><Icon size={22} strokeWidth={1.6} aria-hidden="true" /></span>
                    <span className={styles.checkMark} aria-hidden="true">{active && <Check size={12} strokeWidth={3} />}</span>
                    <span className={styles.planText}><strong>{SPOTIFY_PLAN_LABELS[group.tier]}</strong><span>{countLabel} Premium hesab</span><small>{description}</small></span>
                  </label>
                );
              })}
            </div>
            <div className={styles.benefits}><span><Check size={13} aria-hidden="true" /> Reklamsız musiqi</span><span><Check size={13} aria-hidden="true" /> Offline dinləmə</span><span><Check size={13} aria-hidden="true" /> Limitsiz keçid</span></div>
          </fieldset>

          <fieldset className={styles.step}>
            <legend className={styles.stepTitle}><span>02</span> Müddətini seç</legend>
            <p className={styles.hint}>Qiymət {slots} hesab üçün bütün müddəti əhatə edir.</p>
            <div className={styles.durations}>
              {currentPlans.map((item) => {
                const active = item.product.id === product.id;
                const discount = item.originalCents ? Math.round((1 - item.product.priceAznCents / item.originalCents) * 100) : 0;
                return (
                  <label key={item.product.id} className={`${styles.duration} ${active ? styles.selected : ""}`}>
                    <input className={styles.radio} type="radio" name="spotify-duration" value={item.product.id} checked={active} onChange={() => setSelectedId(item.product.id)} />
                    <span className={styles.durationTop}><strong>{duration(item.months)}</strong>{active && <Check size={14} aria-hidden="true" />}</span>
                    <span className={styles.durationPrice}>{money(item.product.priceAznCents)} <small>₼</small></span>
                    <span className={styles.durationCaption}>{item.months ? `Ayda ${money(item.product.priceAznCents / item.months)} ₼` : "Ümumi qiymət"}</span>
                    {discount > 0 && <span className={styles.discount}>−{discount}%</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <section className={`${styles.step} ${styles.nextStep}`} aria-labelledby="spotify-account-step">
            <h2 id="spotify-account-step" className={styles.stepTitle}><span>03</span> Hesab məlumatları <small>Növbəti addım</small></h2>
            <p>“Davam et” düyməsi ilə {slots === 1 ? "Spotify hesabının" : `${slots} ayrı Spotify hesabının`} məlumatlarını daxil edəcəksən. Hesabın yoxdursa, yenisini yaratmaq seçimi də var.</p>
          </section>
        </div>

        <aside className={styles.summary} aria-labelledby="spotify-summary-title">
          <div className={styles.player} aria-hidden="true">
            <div className={styles.playerTop}><Headphones size={15} /> SPOTIFY PREMIUM <span>{slots} hesab</span></div>
            <strong>{planLabel}</strong>
            <span className={styles.playerCaption}>{slots === 1 ? "Sənin musiqin. Sənin dünyan." : "Fərqli zövqlər. Eyni Premium."}</span>
            <span className={styles.soundWave}>{[16, 25, 19, 37, 48, 29, 41, 22, 33, 17].map((height, i) => <i key={i} style={{ height }} />)}</span>
          </div>
          <div className={styles.summaryContent}>
            <h2 id="spotify-summary-title">Sifarişin xülasəsi</h2>
            <dl className={styles.breakdown}><div><dt>Plan</dt><dd>{planLabel}</dd></div><div><dt>Premium hesab</dt><dd>{slots} hesab</dd></div><div><dt>Müddət</dt><dd>{duration(months)}</dd></div></dl>
            <div className={styles.priceBlock}>
              <span className={styles.priceLabel}>Yekun ödəniş{selected.originalCents && <small>{money(selected.originalCents - product.priceAznCents)} ₼ qənaət</small>}</span>
              <p className={styles.total}><strong>{money(product.priceAznCents)} <span>₼</span></strong>{selected.originalCents && <del>{money(selected.originalCents)} ₼</del>}</p>
              <p className={styles.monthly}>{months ? `Ayda ${money(product.priceAznCents / months)} ₼ · ${months} ay üçün birdəfəlik ödəniş` : "Seçilmiş paket üçün ümumi ödəniş"}</p>
              {product.renewalAznCents != null && <p className={styles.renewal}>Aktiv abunəçilər üçün uzatma: {money(product.renewalAznCents)} ₼</p>}
            </div>
            <div className={styles.desktopAction}>{purchaseAction}<p>{inCart ? "Seçdiyin paket səbətə əlavə olunub." : "Sonra hesab məlumatlarını daxil edəcəksən."}</p></div>
            <div className={styles.accountNote}><KeyRound size={17} aria-hidden="true" /><p>Premium öz hesabına qoşulur. Pleylistlərin və musiqi kitabxanan saxlanılır.</p></div>
          </div>
        </aside>
      </div>

      <div className={styles.termsNotice}><Info size={17} aria-hidden="true" /><p>Aktivləşdirmə xarici region üzərindən aparılır. Sifarişdən əvvəl istifadə şərtləri ilə tanış ol.</p><button type="button" onClick={() => setTermsOpen(true)}>Şərtləri oxu <ArrowRight size={14} aria-hidden="true" /></button></div>
      <div className={styles.mobileAction}><div><span>{planLabel} · {slots} hesab · {duration(months)}</span><strong>{money(product.priceAznCents)} <small>₼</small><em> cəmi</em></strong></div>{purchaseAction}</div>
      <p className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">{planLabel}, {slots} hesab, {duration(months)}. Yekun qiymət {money(product.priceAznCents)} manat.</p>

      {accountsOpen && <SpotifyAccountsModal title={product.title} priceAznCents={product.priceAznCents} slots={slots} hasTerms={hasTerms} onClose={() => setAccountsOpen(false)} onOpenTerms={() => setTermsOpen(true)} onSubmit={add} />}
      {termsOpen && (
        <SpotifyPurchaseDialog title="Spotify istifadə şərtləri" onClose={() => setTermsOpen(false)}>
          <header className={styles.dialogHeader}><div><span className={styles.eyebrow}>SİFARİŞDƏN ƏVVƏL</span><h2>İstifadə şərtləri</h2><p>{planLabel} · {duration(months)} · {slots} hesab</p></div><button type="button" className={styles.close} onClick={() => setTermsOpen(false)} aria-label="Bağla"><X size={20} /></button></header>
          <div className={styles.termsBody}><div className={styles.infoBox}><Info size={18} aria-hidden="true" /><p>Spotify Premium hesabına xarici region üzərindən aktiv edilir. Aktivləşmə tamamlandıqdan sonra aldığın müddət hesabına əlavə olunur. Premium statusunun platforma tərəfindən dəyişdirilməsi və ya dayandırılması Honsell Store-un nəzarətində olmadığı üçün bu hallara görə məsuliyyət daşımırıq.</p></div>{selected.terms && <div className={styles.productTerms}><h3>Seçdiyin paketin şərtləri</h3><p>{selected.terms}</p></div>}<button type="button" className={styles.primary} onClick={() => setTermsOpen(false)}>Başa düşdüm <Check size={17} aria-hidden="true" /></button></div>
        </SpotifyPurchaseDialog>
      )}
    </div>
  );
}
