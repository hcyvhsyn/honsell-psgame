"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Gamepad2, Gift, Mail, Plus, Search, Trash2 } from "lucide-react";
import { ADVENT_BOX_MESSAGE_MAX } from "@/lib/adventShared";
import { fmtManat } from "@/lib/format";
import { DESIGN_GAMES, DESIGN_SERVICES, messageGift, type DesignGift } from "./designData";
import { GiftArtwork } from "./AdventHouse";
import AdventDialog from "./AdventDialog";
import s from "./advent.module.css";

export default function GiftPicker({ index, boxes, onPick, onRemove, onMove, onClose }: {
  index: number;
  boxes: (DesignGift | null)[];
  onPick: (gift: DesignGift) => void;
  onRemove: () => void;
  onMove: (direction: number) => void;
  onClose: () => void;
}) {
  const current = boxes[index];
  const [tab, setTab] = useState<"GAME" | "SERVICE" | "MESSAGE">(current?.kind ?? "GAME");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState(current?.text ?? "");
  const products = (tab === "GAME" ? DESIGN_GAMES : DESIGN_SERVICES).filter((gift) => gift.title.toLocaleLowerCase("az").includes(query.toLocaleLowerCase("az")));

  return (
    <AdventDialog title={`${index + 1}-ci qutuda nə olsun?`} subtitle="Bir oyun, sevdiyi abunəlik, ya da ürəyindən gələn bir söz." onClose={onClose}>
      {current && <div className={s.currentGift}><GiftArtwork gift={current} /><div><strong>{current.title}</strong><span>{current.kind === "MESSAGE" ? "Pulsuz mesaj" : fmtManat(current.priceCents)}</span></div><button className={s.iconButton} disabled={index === 0} onClick={() => onMove(-1)} aria-label="Qutunu əvvəlki yerə keçir"><ArrowUp size={17} /></button><button className={s.iconButton} disabled={index === boxes.length - 1} onClick={() => onMove(1)} aria-label="Qutunu sonrakı yerə keçir"><ArrowDown size={17} /></button><button className={`${s.iconButton} ${s.danger}`} onClick={onRemove} aria-label="Qutudakı hədiyyəni sil"><Trash2 size={17} /></button></div>}
      <div className={s.pickerTabs} aria-label="Hədiyyə növü">
        {([{ key: "GAME", label: "Oyun", Icon: Gamepad2 }, { key: "SERVICE", label: "Paketlər", Icon: Gift }, { key: "MESSAGE", label: "Mesaj", Icon: Mail }] as const).map(({ key, label, Icon }) => <button key={key} aria-pressed={tab === key} className={tab === key ? s.tabActive : ""} onClick={() => { setTab(key); setQuery(""); }}><Icon size={17} />{label}</button>)}
      </div>
      {tab === "MESSAGE" ? <div className={s.messageEditor}>
        <div className={s.messageIllustration}><Mail size={34} /><HeartMark /></div>
        <h3>Bəzən ən gözəl hədiyyə bir cümlədir.</h3>
        <p className={s.muted}>Bir xatirə, bir arzu, ya da sadəcə “yaxşı ki, varsan”.</p>
        <label className={s.srOnly} htmlFor="box-message">Qutudakı mesaj</label>
        <textarea id="box-message" rows={5} value={message} maxLength={ADVENT_BOX_MESSAGE_MAX} placeholder="Sənə demək istədiyim bir şey var…" onChange={(e) => setMessage(e.target.value)} />
        <div className={s.fieldMeta}><span>Sevgi ilə · Pulsuz</span><span>{message.length}/{ADVENT_BOX_MESSAGE_MAX}</span></div>
        <button className={s.primaryButton} disabled={!message.trim()} onClick={() => onPick(messageGift(message.trim()))}><Plus size={17} />Mesajı qutuya qoy</button>
      </div> : <>
        <label className={s.search}><Search size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tab === "GAME" ? "Oyun adı axtar…" : "Paket axtar…"} aria-label={tab === "GAME" ? "Nümunə oyunlarda axtar" : "Nümunə paketlərdə axtar"} /></label>
        <p className={s.catalogNote}>Dizayn üçün nümunə məhsullar və qiymətlər</p>
        <div className={s.productList}>
          {products.length === 0 && <p className={s.emptyResults}>Uyğun nümunə tapılmadı. Başqa ad yoxla.</p>}
          {products.map((gift, i) => {
            const duplicate = gift.kind === "GAME" && boxes.some((box, boxIndex) => boxIndex !== index && box?.id === gift.id);
            const selected = current?.id === gift.id;
            const group = gift.art === "spotify" || gift.art === "netflix" ? "Musiqi və film" : "PlayStation";
            const previousGroup = i > 0 && ["spotify", "netflix"].includes(products[i - 1].art) ? "Musiqi və film" : "PlayStation";
            return <div key={gift.id}>
              {tab === "SERVICE" && (i === 0 || group !== previousGroup) && <p className={s.productGroup}>{group}</p>}
              <button className={s.productRow} disabled={duplicate} onClick={() => onPick(gift)}>
                <GiftArtwork gift={gift} /><span className={s.productText}><strong>{gift.title}</strong><span>{duplicate ? "Artıq başqa qutudadır" : gift.subtitle}</span></span><span className={s.productPrice}>{gift.listCents && <del>{fmtManat(gift.listCents)}</del>}<strong>{fmtManat(gift.priceCents)}</strong></span><span className={s.productAdd}>{selected ? <Check size={17} /> : <Plus size={17} />}</span>
              </button>
            </div>;
          })}
        </div>
      </>}
    </AdventDialog>
  );
}

function HeartMark() { return <span aria-hidden>♡</span>; }
