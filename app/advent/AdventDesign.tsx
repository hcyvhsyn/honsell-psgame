"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, ChevronDown, CreditCard, Eye, Gift, Heart, Info, LayoutGrid, Mail, Moon, Package, Plus, RotateCcw, ShieldCheck, Sparkles, Sun, Wallet } from "lucide-react";
import {
  ADVENT_MAX_BOXES, ADVENT_MIN_BOXES, ADVENT_PRESET_SIZES, ADVENT_MAX_START_DAYS,
  ADVENT_RECIPIENT_NAME_MAX, ADVENT_SENDER_NAME_MAX, ADVENT_TITLE_MAX, ADVENT_MESSAGE_MAX,
} from "@/lib/adventShared";
import { cartServiceFeeCents } from "@/lib/cartServiceFee";
import { fmtManat } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import ServiceFeeNote from "@/components/cart/ServiceFeeNote";
import ProfilePageHeader from "@/components/profile/ProfilePageHeader";
import AdventHouse, { GiftArtwork } from "./AdventHouse";
import AdventDialog from "./AdventDialog";
import GiftPicker from "./GiftPicker";
import { DESIGN_STORAGE_KEY, initialDesign, messageGift, restoreDesign, toDraftBox, type DesignDraft, type DesignGift, type ServiceOption } from "./designData";
import s from "./advent.module.css";

type View = "builder" | "recipient" | "collection";
const VIEW_OPTIONS = [{ key: "builder", label: "Təqvimi yığ", Icon: Gift }, { key: "recipient", label: "Alan necə görür?", Icon: Eye }, { key: "collection", label: "Təqvimlərim", Icon: LayoutGrid }] as const;

type QuoteLine = { position: number; priceCents: number; listCents: number; reason: string; note: string | null };
type QuoteTotals = { subtotalCents: number; listTotalCents: number; savingsCents: number; serviceFeeCents: number; totalCents: number };
type QuoteState = { sig: string; lines: Record<number, QuoteLine>; totals: QuoteTotals; minOrderError: string | null };

function boxSignature(boxes: (DesignGift | null)[]): string {
  return boxes.map((b) => (b ? (b.kind === "MESSAGE" ? "M" : `${b.kind}:${b.id}`) : "-")).join("|");
}

export default function AdventDesign({ services }: { services: ServiceOption[] }) {
  const { theme, toggle } = useTheme();
  const [draft, setDraft] = useState<DesignDraft>(initialDesign);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>("builder");
  const [selected, setSelected] = useState<number | null>(null);
  const [pendingSize, setPendingSize] = useState<number | null>(null);
  const [customSize, setCustomSize] = useState("");
  const [opened, setOpened] = useState(0);
  const [reveal, setReveal] = useState<number | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [notice, setNotice] = useState("");
  const [collectionTab, setCollectionTab] = useState<"bought" | "received">("bought");
  const [dateBounds, setDateBounds] = useState({ min: "", max: "" });
  const [quote, setQuote] = useState<QuoteState | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(DESIGN_STORAGE_KEY);
      const restored = saved ? restoreDesign(saved) : null;
      if (restored) setDraft(restored);
    } catch { /* A blocked storage API must not stop the design preview. */ }
    const today = new Date(Date.now() + 4 * 60 * 60 * 1000);
    const latest = new Date(today.getTime() + ADVENT_MAX_START_DAYS * 86400000);
    setDateBounds({ min: today.toISOString().slice(0, 10), max: latest.toISOString().slice(0, 10) });
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      try { localStorage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(draft)); }
      catch { setNotice("Brauzer qaralamanı saxlaya bilmir. Səhifəni yeniləsən dəyişikliklər itə bilər."); }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [draft, ready]);

  // Canlı qiymət: doldurulmuş qutular `/api/advent/quote`-a gedir (qiymət qoruması, 3% haqq, minimum sifariş).
  const boxSig = useMemo(() => boxSignature(draft.boxes), [draft.boxes]);
  useEffect(() => {
    if (!ready) return;
    const boxes = draft.boxes;
    const filledIdx = boxes.flatMap((b, i) => (b ? [i] : []));
    if (filledIdx.length < ADVENT_MIN_BOXES || !filledIdx.some((i) => boxes[i]!.kind !== "MESSAGE")) { setQuote(null); return; }
    const sig = boxSignature(boxes);
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/advent/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recipientName: "Önbaxış", boxes: filledIdx.map((i) => toDraftBox(boxes[i]!)) }),
          signal: ctrl.signal,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          setQuote(null);
          const box = typeof data?.position === "number" ? filledIdx[data.position - 1] : undefined;
          if (box !== undefined) setNotice(`${box + 1}-ci qutudakı məhsul artıq satışda deyil — onu dəyiş.`);
          else if (data?.error) setNotice(String(data.error));
          return;
        }
        const lines: Record<number, QuoteLine> = {};
        for (const l of data.quote.lines as QuoteLine[]) {
          const idx = filledIdx[l.position - 1];
          if (idx !== undefined) lines[idx] = l;
        }
        setQuote({ sig, lines, totals: data.quote.totals, minOrderError: data.minOrder?.error ?? null });
      } catch { /* abort və ya şəbəkə — təxmini cəm göstərilir */ }
    }, 500);
    return () => { window.clearTimeout(timer); ctrl.abort(); };
  }, [draft.boxes, ready]);

  const liveQuote = quote && quote.sig === boxSig ? quote : null;
  const pricedBoxes = draft.boxes.map((box, index) => {
    const line = liveQuote?.lines[index];
    if (!box || !line || box.kind === "MESSAGE") return box;
    return {
      ...box,
      priceCents: line.priceCents,
      listCents: line.listCents > line.priceCents ? line.listCents : undefined,
      priceWarning: line.reason === "DISCOUNT_LOCKED" || line.reason === "DISCOUNT_UNKNOWN_END",
      note: line.note,
    };
  });

  const filled = pricedBoxes.filter((box): box is DesignGift => box !== null);
  const subtotal = liveQuote?.totals.subtotalCents ?? filled.reduce((sum, box) => sum + box.priceCents, 0);
  const listTotal = liveQuote?.totals.listTotalCents ?? filled.reduce((sum, box) => sum + (box.listCents ?? box.priceCents), 0);
  const fee = liveQuote?.totals.serviceFeeCents ?? cartServiceFeeCents(subtotal);
  const total = liveQuote?.totals.totalCents ?? subtotal + fee;
  const gameCount = filled.filter((box) => box.kind === "GAME").length;
  const serviceCount = filled.filter((box) => box.kind === "SERVICE").length;
  const messageCount = filled.filter((box) => box.kind === "MESSAGE").length;
  const recipientBoxes = draft.boxes.map((box) => box ?? messageGift("Hər yeni gün sənə gözəl bir səbəb gətirsin. Yaxşı ki, varsan! ♡"));
  const allFilled = filled.length === draft.boxes.length;
  const recipientName = draft.recipientName.trim() || "Sənin";

  function updateField(field: Exclude<keyof DesignDraft, "boxes">, value: string) {
    setDraft((previous) => ({ ...previous, [field]: value }));
  }

  function resize(count: number, confirmed = false) {
    if (!Number.isInteger(count) || count < ADVENT_MIN_BOXES || count > ADVENT_MAX_BOXES) return;
    if (!confirmed && draft.boxes.slice(count).some(Boolean)) { setPendingSize(count); return; }
    setDraft((previous) => ({ ...previous, boxes: Array.from({ length: count }, (_, index) => previous.boxes[index] ?? null) }));
    setOpened(0);
    setPendingSize(null);
    setNotice(`Təqvimdə ${count} qutu var.`);
  }

  function pickGift(gift: DesignGift) {
    if (selected === null) return;
    setDraft((previous) => ({ ...previous, boxes: previous.boxes.map((box, index) => index === selected ? gift : box) }));
    setNotice(`${selected + 1}-ci qutuya ${gift.kind === "MESSAGE" ? "mesaj" : gift.title} əlavə edildi.`);
    setSelected(null);
    setOpened(0);
  }

  function moveGift(direction: number) {
    if (selected === null) return;
    const next = selected + direction;
    if (next < 0 || next >= draft.boxes.length) return;
    setDraft((previous) => {
      const boxes = [...previous.boxes];
      [boxes[selected], boxes[next]] = [boxes[next], boxes[selected]];
      return { ...previous, boxes };
    });
    setSelected(next);
    setOpened(0);
  }

  function openBox(index: number) {
    if (index > opened) return;
    setOpened((previous) => Math.max(previous, index + 1));
    setReveal(index);
  }

  function continueBuilder() {
    if (!allFilled) { setSelected(draft.boxes.findIndex((box) => !box)); return; }
    if (!draft.recipientName.trim()) { document.getElementById("recipient-name")?.focus(); setNotice("Hədiyyəni alacaq şəxsin adını yaz."); return; }
    setCheckout(true);
  }

  return (
    <main className={`${s.scope} ${s.page}`}>
      <div className="site-container">
        <div className={s.previewToolbar}>
          <span className={s.previewLabel}><span />Dizayn önbaxışı <small>· Real kataloq, ödəniş hələ qoşulmayıb</small></span>
          <div className={s.toolbarActions}><button onClick={() => { setDraft(initialDesign()); setOpened(0); setNotice("Təqvim təmizləndi."); }} className={s.textButton}><RotateCcw size={14} /><span>Sıfırla</span></button><button className={s.iconButton} aria-label="Önbaxışın temasını dəyiş" onClick={() => toggle()}>{theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</button></div>
        </div>
        <nav className={s.viewTabs} aria-label="Dizayn ekranları">
          {VIEW_OPTIONS.map(({ key, label, Icon }) => <button key={key} aria-current={view === key ? "page" : undefined} onClick={() => { setView(key); setNotice(""); }} className={view === key ? s.viewActive : ""}><Icon size={16} /><span>{label}</span></button>)}
        </nav>

        {view === "builder" && <>
          <header className={s.hero}>
            <div><p className={s.eyebrow}><Sparkles size={14} /> HƏDİYYƏ ETMƏYİN BİR BAŞQA YOLU</p><h1>Bir təqvim,<br className={s.mobileBreak} /> <span>çoxlu sevinc.</span></h1></div>
            <p>Sevdiyi oyunlar, kiçik sürprizlər, ürəkdən sözlər.<br />Hər qutusunu sən seç, sevincini o yaşasın.</p>
          </header>

          <div className={s.builderLayout}>
            <section className={s.calendarColumn} aria-label="Hədiyyə təqvimi">
              <div className={s.stage}>
                <div className={s.stageTop}><span><Heart size={15} />Sənin hədiyyə evin</span><span className={s.countBadge}>{draft.boxes.length} qutu · {filled.length} hazır</span></div>
                <div className={s.stageDecoration} aria-hidden><span>✦</span><span>✧</span><span>✦</span><span>·</span></div>
                <AdventHouse name={draft.recipientName} title={draft.title} boxes={pricedBoxes} onBox={setSelected} />
                <p className={s.stageHint}><Plus size={15} />Bir qutuya toxun, içini sevinc ilə doldur.</p>
                <div className={s.legend}><span><i className={s.legendEmpty} />Boş qutu</span><span><i className={s.legendFilled} />Hədiyyə hazırdır</span><span><i className={s.legendWarning} />Endirimli oyun</span></div>
              </div>
              {filled.some((box) => box.priceWarning) && <details className={s.priceNotice}><summary><ShieldCheck size={18} /><span>Endirimli oyunları ilk qutulara yerləşdir</span><ChevronDown size={15} /></summary><p>Endirimli qiymət müəyyən müddətə qorunur. Qutu gec açılarsa qiymət dəyişə bilər. Alan hədiyyənin dəyərini balansına köçürə və ya fərqi ödəyə bilər.</p><button className={s.textButton} onClick={() => { setDraft((previous) => { const warn = (i: number) => Boolean(pricedBoxes[i]?.priceWarning); const order = previous.boxes.map((_, i) => i).sort((a, b) => Number(warn(b)) - Number(warn(a))); return { ...previous, boxes: order.map((i) => previous.boxes[i]) }; }); setOpened(0); setNotice("Endirimli oyunlar ilk qutulara keçirildi."); }}>Endirimliləri önə çək <ArrowRight size={14} /></button></details>}
              <div className={s.howItWorks}>
                {[{ number: "01", title: "Sevgi ilə yığ", text: "Hər qutuya öz seçimini qoy." }, { number: "02", title: "Linki hədiyyə et", text: "Bir linklə bütün sürprizləri paylaş." }, { number: "03", title: "Bir-bir sevinsin", text: "İstədiyi vaxt, sıra ilə açsın." }].map((step) => <div key={step.number}><span>{step.number}</span><strong>{step.title}</strong><p>{step.text}</p></div>)}
              </div>
            </section>

            <aside className={s.builderPanel} aria-label="Təqvim ayarları">
              <section className={s.panelSection}>
                <div className={s.sectionTitle}><span>01</span><h2>Neçə sürpriz olsun?</h2></div>
                <div className={s.sizes}>{ADVENT_PRESET_SIZES.map((size) => <button key={size} onClick={() => resize(size)} aria-pressed={draft.boxes.length === size} className={draft.boxes.length === size ? s.sizeActive : ""}><b>{size}</b><span>qutu</span>{draft.boxes.length === size && <Check size={12} />}</button>)}</div>
                <label className={s.customSize}>Öz sayını seç <span>({ADVENT_MIN_BOXES}–{ADVENT_MAX_BOXES})</span><input aria-label="Fərdi qutu sayı" type="number" min={ADVENT_MIN_BOXES} max={ADVENT_MAX_BOXES} value={customSize} placeholder="…" onChange={(e) => setCustomSize(e.target.value)} onBlur={() => { if (customSize) resize(Number(customSize)); }} onKeyDown={(e) => { if (e.key === "Enter") { resize(Number(customSize)); e.currentTarget.blur(); } }} /></label>
              </section>
              <section className={s.panelSection}>
                <div className={s.sectionTitle}><span>02</span><h2>Kim üçün hazırlayırıq?</h2></div>
                <div className={s.nameFields}><label htmlFor="recipient-name">Kimə <span>*</span><input id="recipient-name" value={draft.recipientName} onChange={(e) => updateField("recipientName", e.target.value)} placeholder="Onun adı" maxLength={ADVENT_RECIPIENT_NAME_MAX} required /></label><label htmlFor="sender-name">Kimdən<input id="sender-name" value={draft.senderName} onChange={(e) => updateField("senderName", e.target.value)} placeholder="Sənin adın" maxLength={ADVENT_SENDER_NAME_MAX} /></label></div>
                <details className={s.personalize}><summary><Mail size={15} />Bir az daha şəxsi et<ChevronDown size={14} /></summary><div>
                  <label>Təqvimin başlığı<input value={draft.title} onChange={(e) => updateField("title", e.target.value)} maxLength={ADVENT_TITLE_MAX} placeholder="Adına özəl bir başlıq…" /></label>
                  <label>Ümumi qeydin<textarea rows={3} value={draft.message} onChange={(e) => updateField("message", e.target.value)} maxLength={ADVENT_MESSAGE_MAX} placeholder="Onun üçün bir neçə söz…" /></label>
                  <label>Açılmağa başlasın<input type="date" value={draft.startsAt} min={dateBounds.min} max={dateBounds.max} onChange={(e) => updateField("startsAt", e.target.value)} /></label><p className={s.muted}>Tarix seçməsən, hədiyyəni alan dərhal başlaya bilər.</p>
                </div></details>
              </section>
              <section className={s.panelSection}>
                <div className={s.sectionTitle}><span>03</span><h2>Bir ev dolusu hədiyyə</h2></div>
                <div className={s.progressText}><span>{filled.length} qutu hazırdır</span><b>{filled.length}/{draft.boxes.length}</b></div>
                <progress className={s.progress} value={filled.length} max={draft.boxes.length} aria-label="Doldurulmuş qutular" />
                <div className={s.giftCounts}><span>{gameCount} oyun</span><span>{serviceCount} paket</span><span>{messageCount} mesaj</span></div>
                <div className={s.totals}><div><span>Məhsullar</span><span>{fmtManat(listTotal)}</span></div>{listTotal > subtotal && <div className={s.saving}><span>Qənaətin</span><span>−{fmtManat(listTotal - subtotal)}</span></div>}<div><span>Xidmət haqqı · 3%</span><span>{fmtManat(fee)}</span></div><div className={s.total}><strong>Yekun</strong><strong>{fmtManat(total)}</strong></div></div>
                <button className={s.primaryButton} onClick={continueBuilder}>{allFilled ? "Ödəniş önbaxışı" : "Növbəti qutunu doldur"}<ArrowRight size={17} /></button>
                <button className={s.secondaryButton} onClick={() => setView("recipient")}><Eye size={16} />Onun gözündən bax</button>
                <ServiceFeeNote className="mt-4" />
                {liveQuote?.minOrderError ? <p className={s.samplePrice}>{liveQuote.minOrderError}</p> : <p className={s.samplePrice}>{liveQuote ? "Qiymətlər canlıdır və qiymət qoruması ilə hesablanıb." : "Ən azı 3 qutu dolanda dəqiq qiymət hesablanır."} Ödəniş hələ qoşulmayıb.</p>}
              </section>
            </aside>
          </div>
          <div className={s.bottomNote}><Heart size={15} /><p>Böyük sevinc üçün hər qutuda böyük hədiyyə lazım deyil. Bəzən bir “yaxşı ki, varsan” kifayətdir.</p></div>
        </>}

        {view === "recipient" && <>
          <header className={`${s.hero} ${s.recipientHero}`}><p className={s.eyebrow}><Heart size={14} /> SƏNİN ÜÇÜN HAZIRLANIB</p><h1>{recipientName}, <span>sürprizin var.</span></h1><p>{draft.senderName.trim() || "Səni düşünən biri"} sənin üçün hər qutusunu ayrı sevgi ilə seçib.</p></header>
          <div className={s.recipientLayout}>
            <section className={`${s.stage} ${s.recipientStage}`} aria-label="Alan üçün təqvim önbaxışı"><div className={s.stageTop}><span><Gift size={15} />Kiçik xoşbəxtliklər evi</span><span className={s.countBadge}>{opened}/{draft.boxes.length} açılıb</span></div><AdventHouse name={draft.recipientName} title={draft.title} boxes={recipientBoxes} recipient opened={opened} onBox={openBox} /><p className={s.stageHint}>{opened === draft.boxes.length ? <><Heart size={16} />Bütün qutular açıldı. Sevinci isə səninlə qalsın.</> : <><Sparkles size={16} />{opened + 1}-ci qutu səni gözləyir. Hazırsansa, toxun.</>}</p></section>
            <aside className={s.recipientAside}><div className={s.letterCard}><span className={s.letterStamp}><Heart size={22} /></span><p className={s.eyebrow}>SƏNƏ BİR NEÇƏ SÖZ</p><blockquote>{draft.message || "Yaxşı ki, varsan. Bu kiçik sürprizlərin hər biri sənin üçün. ♡"}</blockquote><p className={s.letterSender}>Sevgi ilə, {draft.senderName.trim() || "səni düşünən biri"}</p></div><div className={s.recipientInfo}><h2>{opened === draft.boxes.length ? "Bütün sürprizlər səninlədir ♡" : "Hər qutu, yeni bir sevinc"}</h2><p>Qutuları sıra ilə, istədiyin vaxt aça bilərsən. İçindəkilər açılanadək sürpriz qalır.</p><progress className={s.progress} max={draft.boxes.length} value={opened} aria-label="Açılmış qutular" /><span>{opened} açılıb · {draft.boxes.length - opened} sürpriz gözləyir</span>{opened === draft.boxes.length && <button className={s.secondaryButton} onClick={() => setOpened(0)}><RotateCcw size={15} />Açılışı yenidən sına</button>}</div><p className={s.previewHelp}><Info size={15} />Bu önbaxışda boş qutular nümunə mesajlarla tamamlanır.</p></aside>
          </div>
        </>}

        {view === "collection" && <section className={s.collection}>
          <ProfilePageHeader title="Advent təqvimlərim" description="Hədiyyə etdiyin və sənə gələn bütün kiçik sevinclər." action={<button className={s.primaryButton} onClick={() => setView("builder")}><PlusMark />Yeni təqvim hazırla</button>} />
          <div className={s.collectionTabs}><button className={collectionTab === "bought" ? s.tabActive : ""} onClick={() => setCollectionTab("bought")} aria-pressed={collectionTab === "bought"}>Hədiyyə etdiklərim <span>1</span></button><button className={collectionTab === "received" ? s.tabActive : ""} onClick={() => setCollectionTab("received")} aria-pressed={collectionTab === "received"}>Mənə gələnlər <span>1</span></button></div>
          <article className={s.collectionCard}><div className={s.miniHouse} aria-hidden><Gift size={38} /><span>{draft.boxes.length}</span></div><div className={s.collectionContent}><div className={s.cardEyebrow}><span>Aktiv · Nümunə</span><small>{draft.boxes.length} qutu</small></div><h2>{recipientName} üçün Advent Təqvimi</h2><p>{collectionTab === "bought" ? "Sənin hazırladığın kiçik sürprizlər" : `${draft.senderName || "Səni düşünən biri"} tərəfindən, sevgi ilə`}</p><progress className={s.progress} max={draft.boxes.length} value={opened} aria-label="Təqvimin irəliləyişi" /><div className={s.progressText}><span>{opened === 0 ? "Alan hələ qutuları açmayıb" : `${opened} qutu açılıb`}</span><b>{opened}/{draft.boxes.length}</b></div></div><button className={s.secondaryButton} onClick={() => setView("recipient")}>Təqvimə bax<ArrowRight size={16} /></button></article>
          <div className={s.collectionFoot}><Gift size={22} /><div><strong>Bir link, çoxlu xoşbəxt an.</strong><p>Hazırladığın təqvimin paylaşma linki ödənişdən sonra burada görünəcək.</p></div></div>
        </section>}

        <p className={s.liveNotice} role="status" aria-live="polite">{notice}</p>
      </div>

      {selected !== null && <GiftPicker key={selected} index={selected} boxes={pricedBoxes} services={services} onPick={pickGift} onClose={() => setSelected(null)} onMove={moveGift} onRemove={() => { setDraft((previous) => ({ ...previous, boxes: previous.boxes.map((box, index) => index === selected ? null : box) })); setNotice(`${selected + 1}-ci qutu boşaldıldı.`); setSelected(null); setOpened(0); }} />}
      {pendingSize !== null && <AdventDialog title="Təqvimi kiçildək?" subtitle={`${pendingSize}-ci qutudan sonrakı hədiyyələr bu qaralamadan çıxarılacaq.`} onClose={() => setPendingSize(null)}><div className={s.confirmActions}><button className={s.secondaryButton} onClick={() => setPendingSize(null)}>Olduğu kimi saxla</button><button className={s.primaryButton} onClick={() => resize(pendingSize, true)}>{pendingSize} qutuya keçir</button></div></AdventDialog>}
      {reveal !== null && <AdventDialog title={`${reveal + 1}-ci sürpriz səninlədir!`} subtitle="Sənin üçün seçilən kiçik bir xoşbəxtlik." onClose={() => setReveal(null)}><div className={s.reveal} key={reveal}><div className={s.revealStars} aria-hidden>✧ <span>✦</span> ✧</div><GiftArtwork gift={recipientBoxes[reveal]} large /><h3>{recipientBoxes[reveal].title}</h3>{recipientBoxes[reveal].kind === "MESSAGE" ? <blockquote>{recipientBoxes[reveal].text}</blockquote> : <><p className={s.muted}>{recipientBoxes[reveal].subtitle}</p><div className={s.deliveryNote}><Package size={18} /><div><strong>Hazırlanır — hesabına yüklənir</strong><span>Alan açanda sifariş onun hesabına yaradılır</span></div></div></>}<button className={s.primaryButton} onClick={() => setReveal(null)}>Təqvimə qayıt<ArrowRight size={16} /></button></div></AdventDialog>}
      {checkout && <AdventDialog title="Hədiyyən hazırdır!" subtitle="Ödəniş ekranının dizayn önbaxışı" onClose={() => setCheckout(false)}><div className={s.checkoutPreview}><div className={s.checkoutGift}><Gift size={32} /></div><h3>{recipientName} üçün {draft.boxes.length} kiçik sevinc</h3><p className={s.muted}>Qutuları yalnız hədiyyə etdiyin şəxs aça bilər.</p><div className={s.checkoutTotal}><span>Yekun · 3% xidmət haqqı daxil</span><strong>{fmtManat(total)}</strong></div><div className={s.paymentOptions}><button className={s.primaryButton} disabled><CreditCard size={17} />Kartla ödə</button><button className={s.secondaryButton} disabled><Wallet size={17} />Balansdan ödə</button></div><p className={s.previewHelp}><Info size={16} />Bu interaktiv maketdir. Real ödəniş və paylaşma linki növbəti mərhələdə qoşulacaq.</p></div></AdventDialog>}
    </main>
  );
}

function PlusMark() { return <span aria-hidden className={s.plusMark}>+</span>; }
