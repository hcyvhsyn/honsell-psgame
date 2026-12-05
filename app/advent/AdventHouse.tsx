import { Check, Gamepad2, LockKeyhole, Mail, Music2, Plus, Sparkles, TriangleAlert, Wallet } from "lucide-react";
import { useId } from "react";
import { fmtManat } from "@/lib/format";
import ProductImage from "@/components/ProductImage";
import type { DesignGift } from "./designData";
import s from "./advent.module.css";

function ArtIcon({ gift }: { gift: DesignGift }) {
  const Icon = { game: Gamepad2, plus: Plus, spotify: Music2, netflix: null, wallet: Wallet, ea: null, letter: Mail }[gift.art];
  return Icon ? <Icon strokeWidth={gift.art === "plus" ? 4 : 1.8} /> : <b>{gift.art === "netflix" ? "N" : "EA"}</b>;
}

export function GiftArtwork({ gift, large = false }: { gift: DesignGift; large?: boolean }) {
  const cls = `${s.artwork} ${s[gift.art]} ${large ? s.artworkLarge : ""}`;
  if (gift.imageUrl) {
    return (
      <span aria-hidden className={`${cls} ${s.artworkImage}`}>
        <ProductImage src={gift.imageUrl} alt="" psWidth={370} sizes={large ? "142px" : "48px"} className="object-cover" fallback={<ArtIcon gift={gift} />} />
      </span>
    );
  }
  return (
    <span aria-hidden className={cls}>
      <ArtIcon gift={gift} />
      {large && gift.kind === "GAME" && <span>{gift.title}</span>}
    </span>
  );
}

function WinterRoof() {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={s.roof} viewBox="0 0 680 230" fill="none" aria-hidden>
      <defs>
        <linearGradient id={`${id}-wood`} x1="340" y1="0" x2="340" y2="230" gradientUnits="userSpaceOnUse"><stop stopColor="#fffcf3" /><stop offset="1" stopColor="#e8ddc9" /></linearGradient>
        <radialGradient id={`${id}-light`} cx="0" cy="0" r="1" gradientTransform="translate(340 168) scale(285 136)" gradientUnits="userSpaceOnUse"><stop stopColor="#ffe8a3" /><stop offset=".6" stopColor="#f7d382" /><stop offset="1" stopColor="#c1a375" /></radialGradient>
        <clipPath id={`${id}-clip`}><path d="M48 211 340 42 632 211Z" /></clipPath>
      </defs>
      <path d="M13 211 340 15 667 211V229H13Z" fill="#cbbda5" />
      <path d="M13 202 340 6 667 202V218H13Z" fill={`url(#${id}-wood)`} stroke="#fffdf6" strokeWidth="2" />
      <path d="M48 211 340 42 632 211Z" fill={`url(#${id}-light)`} />
      <g clipPath={`url(#${id}-clip)`}>
        <path d="M45 205Q140 171 240 198T450 183T650 199V230H45Z" fill="#e5c692" />
        <g fill="#f6eedc">
          <path d="m124 124-31 57h17l-26 31h80l-27-31h18Z" /><path d="m542 111-31 61h15l-26 35h83l-28-35h17Z" />
          <path d="M181 171v-29l32-28 32 28v63h-64Zm-9-29 41-36 41 36-7 6-34-29-34 29Z" />
          <path d="M419 197v-42l27-23 28 23v42Zm-8-42 35-32 37 32-7 6-30-25-28 25Z" />
          <path d="M315 194v-56l28-26 27 26v56Zm-8-58 36-33 35 33-6 6-29-27-28 27Z" />
          <path d="M338 105V88h10v17Zm-17 6 22-35 23 35Z" />
        </g>
        <g fill="#d8ac5b"><path d="M204 153h17v20h-17Zm131-9h15v23h-15Zm103 15h16v18h-16Z" /><path d="M201 184h21v23h-21Zm134-7h16v25h-16Z" /></g>
        <g stroke="#fdf8eb" strokeWidth="2"><path d="M212 154v18m-8-9h17m121-18v21m-7-10h15m95 3v17m-7-8h15" /></g>
        <g fill="#fffaf0"><path d="m281 124-21 39h12l-22 30h59l-20-30h12Z" /><path d="m393 145-17 31h10l-17 25h48l-18-25h10Z" /><path d="m590 165-15 26h8l-14 20h41l-15-20h8Z" />
          <path d="M40 208q101-18 196-2t193-5 216 5v27H40Z" />
        </g>
        <g fill="#fff8d6"><path d="m340 53 3 9 10 1-8 6 2 10-7-6-8 6 3-10-8-6 10-1Z" /><circle cx="291" cy="107" r="2" /><circle cx="391" cy="108" r="2" /><circle cx="253" cy="148" r="1.8" /><circle cx="496" cy="168" r="2" /><circle cx="156" cy="178" r="1.7" /></g>
      </g>
      <path d="m22 202 318-190 318 190" stroke="#fffdf5" strokeWidth="10" strokeLinejoin="round" />
      <path d="m44 209 296-176 296 176" stroke="#b6a48a" strokeWidth="3" opacity=".6" />
      <path d="M25 218H655" stroke="#fffaf0" strokeWidth="9" />
      {[90, 145, 200, 255, 310, 365, 420, 475, 530, 585].map((x) => <circle key={x} cx={x} cy={216} r="3" fill="#fff5bb" />)}
    </svg>
  );
}

export default function AdventHouse({ name, title, boxes, recipient = false, opened = 0, onBox }: {
  name: string;
  title?: string;
  boxes: (DesignGift | null)[];
  recipient?: boolean;
  opened?: number;
  onBox: (index: number) => void;
}) {
  return (
    <div className={s.house}>
      <WinterRoof />
      <div className={s.houseBody}>
        <div className={s.houseTitle}><span>♡</span><h2>{title || `${name.trim() || "Sənin"} üçün Advent Təqvimi`}</h2><span>♡</span></div>
        <div className={s.drawers}>
          {boxes.map((gift, index) => {
            const isOpen = recipient && index < opened;
            const isNext = recipient && index === opened;
            const locked = recipient && index > opened;
            const visibleGift = (!recipient || isOpen) ? gift : null;
            const label = locked ? "bağlı" : isNext ? "açılmağa hazır" : isOpen ? "açılıb" : gift ? gift.title : "boş, hədiyyə əlavə et";
            return (
              <button type="button" key={index} className={`${s.drawer} ${visibleGift ? s.drawerFilled : ""} ${isNext ? s.drawerNext : ""} ${isOpen ? s.drawerOpened : ""}`} onClick={() => onBox(index)} disabled={locked} aria-label={`${index + 1}-ci qutu, ${label}`}>
                <span className={s.drawerNumber}>{String(index + 1).padStart(2, "0")}</span>
                {visibleGift ? <><GiftArtwork gift={visibleGift} /><span className={s.drawerPrice}>{recipient ? <Check size={12} /> : visibleGift.kind === "MESSAGE" ? "Sevgi ilə" : fmtManat(visibleGift.priceCents)}</span></> : <span className={s.emptyMark}>{isNext ? <Sparkles /> : locked ? <LockKeyhole /> : <Plus />}</span>}
                {visibleGift?.priceWarning && !recipient && <TriangleAlert className={s.drawerWarning} size={12} aria-label="Qiymət qoruması" />}
                {isNext && <span className={s.openLabel}>Məni aç</span>}
                <span className={s.drawerHandle} aria-hidden />
              </button>
            );
          })}
        </div>
        <div className={s.houseSignature}><span /> SƏNİN ÜÇÜN, SEVGİ İLƏ <span /></div>
      </div>
      <div className={s.houseBase} />
    </div>
  );
}
