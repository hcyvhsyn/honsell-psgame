"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, Gamepad2, Gift, Loader2, Mail, Plus, Search, Trash2 } from "lucide-react";
import { ADVENT_BOX_MESSAGE_MAX } from "@/lib/adventShared";
import { fmtManat } from "@/lib/format";
import { gameGift, isMediaService, messageGift, serviceGift, type DesignGift, type SearchGameResult, type ServiceOption } from "./designData";
import { GiftArtwork } from "./AdventHouse";
import AdventDialog from "./AdventDialog";
import s from "./advent.module.css";

type GameSearch = { status: "idle" | "loading" | "done" | "error"; games: DesignGift[]; hasMore: boolean; offset: number };
const IDLE: GameSearch = { status: "idle", games: [], hasMore: false, offset: 0 };

async function searchGames(q: string, offset: number, signal: AbortSignal): Promise<{ games: DesignGift[]; hasMore: boolean }> {
  const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&offset=${offset}`, { signal });
  if (!res.ok) throw new Error(String(res.status));
  const data = (await res.json()) as { hasMoreGames?: boolean; results?: { games?: SearchGameResult[] } };
  return { games: (data.results?.games ?? []).map(gameGift), hasMore: Boolean(data.hasMoreGames) };
}

export default function GiftPicker({ index, boxes, services, onPick, onRemove, onMove, onClose }: {
  index: number;
  boxes: (DesignGift | null)[];
  services: ServiceOption[];
  onPick: (gift: DesignGift) => void;
  onRemove: () => void;
  onMove: (direction: number) => void;
  onClose: () => void;
}) {
  const current = boxes[index];
  const [tab, setTab] = useState<"GAME" | "SERVICE" | "MESSAGE">(current?.kind ?? "GAME");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState(current?.text ?? "");
  const [search, setSearch] = useState<GameSearch>(IDLE);
  const [loadingMore, setLoadingMore] = useState(false);

  const q = query.trim();
  useEffect(() => {
    if (tab !== "GAME" || q.length < 2) { setSearch(IDLE); return; }
    const ctrl = new AbortController();
    setSearch((prev) => ({ ...prev, status: "loading" }));
    const timer = window.setTimeout(() => {
      searchGames(q, 0, ctrl.signal)
        .then((r) => setSearch({ status: "done", games: r.games, hasMore: r.hasMore, offset: r.games.length }))
        .catch((e) => { if ((e as Error).name !== "AbortError") setSearch({ ...IDLE, status: "error" }); });
    }, 300);
    return () => { window.clearTimeout(timer); ctrl.abort(); };
  }, [tab, q]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const r = await searchGames(q, search.offset, new AbortController().signal);
      setSearch((prev) => ({ status: "done", games: [...prev.games, ...r.games.filter((g) => !prev.games.some((p) => p.id === g.id))], hasMore: r.hasMore, offset: prev.offset + r.games.length }));
    } catch { /* düymə yenidən basıla bilər */ }
    setLoadingMore(false);
  }

  const serviceGifts = useMemo(() => {
    const needle = q.toLocaleLowerCase("az");
    return services.map(serviceGift).filter((g) => !needle || g.title.toLocaleLowerCase("az").includes(needle) || g.subtitle.toLocaleLowerCase("az").includes(needle));
  }, [services, q]);

  const products = tab === "GAME" ? search.games : serviceGifts;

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
        <label className={s.search}><Search size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tab === "GAME" ? "Oyun adı axtar…" : "Paket axtar…"} aria-label={tab === "GAME" ? "Oyun axtar" : "Paket axtar"} autoFocus={tab === "GAME"} /></label>
        <p className={s.catalogNote}>{tab === "GAME" ? "Qiymətlər canlıdır. Endirim tezliklə bitirsə, qutuda tam qiymət hesablanır." : "Qutuya qoyula bilən bütün paketlər"}</p>
        <div className={s.productList} aria-busy={search.status === "loading"}>
          {tab === "GAME" && q.length < 2 && <p className={s.emptyResults}>Oyunun adını yaz — bütün PlayStation kataloqundan axtarırıq.</p>}
          {tab === "GAME" && search.status === "loading" && search.games.length === 0 && <p className={s.emptyResults}><Loader2 size={16} className="inline animate-spin" /> Axtarılır…</p>}
          {tab === "GAME" && search.status === "error" && <p className={s.emptyResults}>Axtarış alınmadı. Bir az sonra yenidən yoxla.</p>}
          {((tab === "GAME" && search.status === "done") || tab === "SERVICE") && products.length === 0 && <p className={s.emptyResults}>{tab === "GAME" ? "Uyğun oyun tapılmadı. Başqa ad yoxla." : "Uyğun paket tapılmadı."}</p>}
          {products.map((gift, i) => {
            const duplicate = gift.kind === "GAME" && boxes.some((box, boxIndex) => boxIndex !== index && box?.kind === "GAME" && box.id === gift.id);
            const selected = current?.kind === gift.kind && current.id === gift.id;
            const group = isMediaService(gift.serviceType) ? "Musiqi və film" : "PlayStation";
            const previousGroup = i > 0 && isMediaService(products[i - 1].serviceType) ? "Musiqi və film" : "PlayStation";
            return <div key={`${gift.kind}:${gift.id}`}>
              {tab === "SERVICE" && (i === 0 || group !== previousGroup) && <p className={s.productGroup}>{group}</p>}
              <button className={s.productRow} disabled={duplicate} onClick={() => onPick(gift)}>
                <GiftArtwork gift={gift} /><span className={s.productText}><strong>{gift.title}</strong><span>{duplicate ? "Artıq başqa qutudadır" : gift.subtitle}</span></span><span className={s.productPrice}>{gift.listCents && <del>{fmtManat(gift.listCents)}</del>}<strong>{fmtManat(gift.priceCents)}</strong></span><span className={s.productAdd}>{selected ? <Check size={17} /> : <Plus size={17} />}</span>
              </button>
            </div>;
          })}
          {tab === "GAME" && search.hasMore && <button className={s.secondaryButton} disabled={loadingMore} onClick={loadMore}>{loadingMore ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}Daha çox oyun göstər</button>}
        </div>
      </>}
    </AdventDialog>
  );
}

function HeartMark() { return <span aria-hidden>♡</span>; }
