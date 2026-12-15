"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { ArrowUpDown, Check, ChevronDown, Film, Loader2, Search, SlidersHorizontal, Tv, X } from "lucide-react";
import ScrapedTitleCard, { type ScrapedCardData } from "@/components/ScrapedTitleCard";
import ScrapedTrailerModal from "@/components/ScrapedTrailerModal";
import {
  CATALOG_URL_KEYS,
  catalogSearchParams,
  cleanCatalogQuery,
  type CatalogLang,
  type CatalogPage,
  type CatalogParams,
  type CatalogPlatform,
  type CatalogSort,
} from "@/lib/streamingCatalogShared";

/**
 * Film/serial kataloqu — axtarış, sıralama, filtrlər, şəbəkə.
 *
 * Dizayn oyun kataloqu ([GameBrowser](components/GameBrowser.tsx)) ilə eyni dildədir: bənövşəyi aksent,
 * `rounded-xl/2xl` sahələr, `rounded-full` sürətli seçim çipləri, silinə bilən aktiv filtr çipləri.
 * Açıq və tünd tema `dark:` variantları ilə — `globals.css` açıq temada `.text-white`-ı tündə
 * çevirir, ona görə ağ mətn yalnız `bg-violet-*` olan elementdə işlənir (orada qorunur).
 *
 * Axtarış/filtr/sıralama SERVERDƏDİR (2026-12): brauzer yalnız görünən kartları alır
 * (`GET /api/streaming/catalog`, 60-lıq səhifələr), çip sayları da serverdən gəlir. Əvvəl bütün
 * kataloq brauzerə gedirdi — Netflix ilə ~10k başlıq = 4.7 MB HTML. Filtrlər URL-də saxlanılır
 * (`history.replaceState`) ki, link paylaşılanda / səhifə yenilənəndə eyni nəticə açılsın.
 */

type Platform = CatalogPlatform;
type LangCode = "tr" | "ru" | "en";
type LangFilter = CatalogLang;
type KindFilter = CatalogParams["kind"];

const PLATFORM_OPTIONS: Array<{ value: Platform; label: string; logo: string; logoClassName: string }> = [
  { value: "NETFLIX", label: "Netflix", logo: "/netflix-logo.png", logoClassName: "h-3.5 w-auto" },
  { value: "PRIME", label: "Prime Video", logo: "/prime.webp", logoClassName: "h-3.5 w-auto" },
  { value: "HBOMAX", label: "HBO Max", logo: "/hbomax.png", logoClassName: "h-5 w-auto scale-[1.6]" },
  { value: "GAIN", label: "Gain", logo: "/gain.png", logoClassName: "h-5 w-auto scale-[1.3]" },
];

const LANG_NAMES: Record<LangCode, string> = { tr: "Türkcə", ru: "Rusca", en: "İngiliscə" };
const LANG_CODES: LangCode[] = ["tr", "ru", "en"];
const LANG_GROUPS: Array<{ type: "dub" | "sub"; title: string; hint: string }> = [
  { type: "dub", title: "Dublaj", hint: "səs bu dildədir" },
  { type: "sub", title: "Altyazı", hint: "subtitr bu dildədir" },
];
/** Sürətli seçim sətrindəki dil çipləri — AZ auditoriyası ən çox türkcəni axtarır. */
const QUICK_LANGS: LangFilter[] = ["tr-dub", "tr-sub"];

function langLabel(l: LangFilter): string {
  const [code, type] = l.split("-") as [LangCode, "dub" | "sub"];
  return `${LANG_NAMES[code]} ${type === "dub" ? "dublaj" : "altyazı"}`;
}

const SORT_OPTIONS: ReadonlyArray<{ value: CatalogSort; label: string }> = [
  { value: "popularity-desc", label: "Ən çox baxılan" },
  { value: "rating-desc", label: "Ən yüksək xal" },
  { value: "year-desc", label: "Ən yenilər" },
  { value: "year-asc", label: "Ən köhnələr" },
  { value: "title-asc", label: "Ad: A → Z" },
];
type SortKey = CatalogSort;

const KIND_OPTIONS: Array<{ value: KindFilter; label: string; icon: typeof Film | null }> = [
  { value: "ALL", label: "Hamısı", icon: null },
  { value: "MOVIE", label: "Filmlər", icon: Film },
  { value: "SERIES", label: "Seriallar", icon: Tv },
];

/** Yazmağı bitirməyi gözləyirik — hər hərfə sorğu getməsin. */
const SEARCH_DEBOUNCE_MS = 250;

// ─── Ortaq üslub sinifləri (GameBrowser ilə eyni) ───────────────────────────
const FIELD =
  "h-11 rounded-xl border border-zinc-200 bg-white text-sm text-zinc-950 outline-none transition dark:border-zinc-700/80 dark:bg-zinc-950/70 dark:text-zinc-100 sm:rounded-2xl";
const CHIP =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-violet-500/15 disabled:cursor-not-allowed disabled:opacity-40";
const CHIP_IDLE =
  "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:border-violet-400/30 dark:hover:bg-violet-500/[0.1] dark:hover:text-violet-100";
const CHIP_ON =
  "border-violet-400/50 bg-violet-500/15 text-violet-700 dark:border-violet-400/40 dark:text-violet-100";
const CHIP_SOLID = "border-violet-600 bg-violet-600 text-white shadow-sm shadow-violet-600/25";

interface Props {
  /** URL-dən oxunmuş filtrlər (server `parseCatalogParams`). */
  initialParams: CatalogParams;
  /** Server-də render olunmuş ilk səhifə — həmin filtrlərlə. */
  initialPage: CatalogPage;
}

async function fetchCatalogPage(key: string, offset: number, signal: AbortSignal): Promise<CatalogPage> {
  const qs = new URLSearchParams(key);
  if (offset > 0) qs.set("offset", String(offset));
  const res = await fetch(`/api/streaming/catalog?${qs.toString()}`, { signal });
  if (!res.ok) throw new Error(`catalog ${res.status}`);
  return (await res.json()) as CatalogPage;
}

export default function ScrapedCatalogClient({ initialParams, initialPage }: Props) {
  const [query, setQuery] = useState(initialParams.q);
  const [searchQuery, setSearchQuery] = useState(initialParams.q);
  const [kind, setKind] = useState<KindFilter>(initialParams.kind);
  const [platforms, setPlatforms] = useState<Set<Platform>>(() => new Set(initialParams.platforms));
  const [langs, setLangs] = useState<Set<LangFilter>>(() => new Set(initialParams.langs));
  const [sort, setSort] = useState<SortKey>(initialParams.sort);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [trailerOf, setTrailerOf] = useState<ScrapedCardData | null>(null);

  // Göstərilən nəticə: kartlar (yığılmış səhifələr) + son cavabın sayları.
  const [page, setPage] = useState<CatalogPage>(initialPage);
  const [items, setItems] = useState<ScrapedCardData[]>(initialPage.items);
  const [status, setStatus] = useState<"idle" | "loading" | "more">("idle");
  const [failed, setFailed] = useState<null | "replace" | "more">(null);
  /** "Yenidən cəhd et" — eyni filtrlə sorğunu təkrarlatmaq üçün. */
  const [reloadNonce, setReloadNonce] = useState(0);

  // Yazılan axtarış bir az gecikmə ilə tətbiq olunur.
  useEffect(() => {
    const next = cleanCatalogQuery(query);
    if (next === searchQuery) return;
    const t = setTimeout(() => setSearchQuery(next), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query, searchQuery]);

  const params = useMemo<CatalogParams>(
    () => ({ q: searchQuery, kind, platforms: [...platforms], langs: [...langs], sort }),
    [searchQuery, kind, platforms, langs, sort]
  );
  // Eyni seçim → eyni sətir (siyahılar sabit sırada): həm API sorğusu, həm URL, həm müqayisə açarı.
  const paramsKey = catalogSearchParams(params).toString();

  /** Göstərilən `items`-in hansı filtrlərə aid olduğu (`null` = məcburi yenidən yükləmə). Default
   *  filtrlərin açarı boş sətirdir — ona görə "heç nə" üçün `null`, `""` yox. */
  const shownKeyRef = useRef<string | null>(catalogSearchParams(initialParams).toString());
  const abortRef = useRef<AbortController | null>(null);
  const request = useCallback((key: string, offset: number) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    return fetchCatalogPage(key, offset, ctrl.signal);
  }, []);

  // Filtr dəyişdi → URL yenilənir və ilk səhifə yenidən gəlir (köhnə kartlar o vaxta qədər qalır).
  useEffect(() => {
    // Kataloqa aid olmayan parametrlər (utm_* və s.) URL-də qalır — attribution onları oxuyur.
    const search = new URLSearchParams(window.location.search);
    for (const key of CATALOG_URL_KEYS) search.delete(key);
    for (const [key, value] of new URLSearchParams(paramsKey)) search.set(key, value);
    const nextSearch = search.toString();
    if (nextSearch !== window.location.search.replace(/^\?/, "")) {
      const url = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", url);
    }

    if (paramsKey === shownKeyRef.current) {
      // Seçim göstərilənə qayıtdı (məs. çip yandırılıb dərhal söndürüldü) — yarımçıq sorğu lazım deyil.
      abortRef.current?.abort();
      setStatus("idle");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    setFailed(null);
    request(paramsKey, 0)
      .then((next) => {
        if (cancelled) return;
        shownKeyRef.current = paramsKey;
        setPage(next);
        setItems(next.items);
        setStatus("idle");
      })
      .catch((err: unknown) => {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return;
        setStatus("idle");
        setFailed("replace");
      });
    return () => {
      cancelled = true;
    };
  }, [paramsKey, reloadNonce, request]);

  function loadMore() {
    const key = shownKeyRef.current;
    if (key !== paramsKey || status !== "idle") return;
    setStatus("more");
    setFailed(null);
    request(key, items.length)
      .then((next) => {
        if (shownKeyRef.current !== key) return;
        setItems((prev) => {
          // Kataloq arada yenilənibsə sürüşmə ola bilər — eyni kart iki dəfə görünməsin.
          const seen = new Set(prev.map((t) => t.id));
          return [...prev, ...next.items.filter((t) => !seen.has(t.id))];
        });
        setPage(next);
        setStatus("idle");
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setStatus("idle");
        setFailed("more");
      });
  }

  function retry() {
    if (failed === "more") loadMore();
    else {
      shownKeyRef.current = null;
      setReloadNonce((n) => n + 1);
    }
  }

  // Kataloqda həqiqətən olan platformalar. Tək platforma varsa filtr mənasızdır — gizlənir.
  const catalogPlatforms = PLATFORM_OPTIONS.filter((o) => page.platformsPresent.includes(o.value));
  const showPlatformFilter = catalogPlatforms.length > 1;

  // Çiplərdəki saylar serverdən gəlir: hər çip "bunu seçsən neçə nəticə olar" deyir.
  const counts = {
    kindCounts: page.counts.kind,
    platformCounts: page.counts.platforms,
    langCounts: page.counts.langs,
  };

  const hasMore = items.length < page.total;
  const replacing = status === "loading";

  function toggleIn<T>(setter: (fn: (prev: Set<T>) => Set<T>) => void, value: T) {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }
  const togglePlatform = (p: Platform) => toggleIn(setPlatforms, p);
  const toggleLang = (l: LangFilter) => toggleIn(setLangs, l);

  function clearQuery() {
    setQuery("");
    setSearchQuery("");
  }

  function clearAll() {
    clearQuery();
    setKind("ALL");
    setPlatforms(new Set());
    setLangs(new Set());
  }

  // Sıralama filtr sayılmır: o, nəticəni daraltmır və öz düyməsində görünür.
  const panelFilterCount = platforms.size + langs.size;
  const hasContentFilter = kind !== "ALL" || searchQuery.length > 0 || panelFilterCount > 0;

  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = [
    ...(searchQuery ? [{ key: "q", label: `"${searchQuery}"`, onRemove: clearQuery }] : []),
    ...[...platforms].map((p) => ({
      key: `p-${p}`,
      label: PLATFORM_OPTIONS.find((o) => o.value === p)?.label ?? p,
      onRemove: () => togglePlatform(p),
    })),
    ...[...langs].map((l) => ({ key: `l-${l}`, label: langLabel(l), onRemove: () => toggleLang(l) })),
  ];

  const Empty = kind === "SERIES" ? Tv : Film;

  return (
    <div className="space-y-5">
      {/* `relative z-20`: sıralama menyusu aşağıdakı kartların (nişanları z-index-lidir) ÜSTÜNDƏ açılsın. */}
      <div className="relative z-20 space-y-3 rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm shadow-zinc-900/[0.03] dark:border-white/[0.08] dark:bg-zinc-900/50 dark:shadow-none sm:rounded-3xl sm:p-4">
        {/* ─── 1-ci sətir: axtarış + sıralama + filtrlər ─────────────────────── */}
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500 dark:text-zinc-400 sm:left-4" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Film və ya serial axtar"
              aria-label="Film və ya serial axtar"
              className={`${FIELD} w-full pl-9 pr-9 placeholder:text-zinc-400 focus:border-violet-400/70 focus:ring-4 focus:ring-violet-500/10 dark:placeholder:text-zinc-500 dark:focus:border-violet-300/60 dark:focus:ring-violet-400/[0.14] sm:pl-11 sm:pr-11 [&::-webkit-search-cancel-button]:hidden`}
            />
            {query ? (
              <button
                type="button"
                aria-label="Axtarışı təmizlə"
                onClick={clearQuery}
                className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/10 dark:hover:text-zinc-200 sm:right-3"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <SortMenu
            value={sort}
            onChange={setSort}
          />

          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="scraped-filter-panel"
            aria-label="Filtrlər"
            onClick={() => setFiltersOpen((open) => !open)}
            className={`inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold transition sm:rounded-2xl sm:px-4 ${
              filtersOpen
                ? "border-violet-300 bg-violet-50 text-violet-800 ring-4 ring-violet-500/10 dark:border-violet-300/[0.55] dark:bg-violet-400/[0.16] dark:text-violet-50 dark:ring-violet-300/[0.12]"
                : "border-zinc-200 bg-white text-zinc-800 hover:border-violet-300 hover:bg-violet-50 dark:border-zinc-700/80 dark:bg-zinc-950/70 dark:text-zinc-100 dark:hover:border-violet-300/[0.35] dark:hover:bg-white/[0.07]"
            }`}
          >
            <SlidersHorizontal className="h-4 w-4 text-violet-600 dark:text-violet-300" />
            <span className="hidden sm:inline">Filtrlər</span>
            {panelFilterCount > 0 ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-violet-600 px-1.5 text-[11px] text-white">
                {panelFilterCount}
              </span>
            ) : null}
            <ChevronDown
              className={`hidden h-4 w-4 text-zinc-500 transition-transform sm:block ${filtersOpen ? "rotate-180 text-violet-600 dark:text-violet-300" : ""}`}
            />
          </button>
        </div>

        {/* ─── 2-ci sətir: növ + sürətli dil seçimləri (telefonda üfüqi sürüşür) ─ */}
        <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {KIND_OPTIONS.map((k) => {
            const active = kind === k.value;
            const Icon = k.icon;
            return (
              <button
                key={k.value}
                type="button"
                aria-pressed={active}
                onClick={() => setKind(k.value)}
                className={`${CHIP} ${active ? CHIP_SOLID : CHIP_IDLE}`}
              >
                {Icon ? <Icon className="h-4 w-4" /> : null}
                {k.label}
                <span className={`tabular-nums ${active ? "text-violet-100" : "text-zinc-400 dark:text-zinc-500"}`}>
                  {counts.kindCounts[k.value]}
                </span>
              </button>
            );
          })}

          <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-zinc-200 dark:bg-white/10" />

          {QUICK_LANGS.map((l) => {
            const active = langs.has(l);
            const count = counts.langCounts[l] ?? 0;
            return (
              <button
                key={l}
                type="button"
                aria-pressed={active}
                disabled={!active && count === 0}
                onClick={() => toggleLang(l)}
                className={`${CHIP} ${active ? CHIP_ON : CHIP_IDLE}`}
              >
                {langLabel(l)}
                <span className="tabular-nums text-zinc-400 dark:text-zinc-500">{count}</span>
                {active ? <Check className="h-3.5 w-3.5" /> : null}
              </button>
            );
          })}
        </div>

        {/* ─── Genişləndirilmiş filtr paneli ───────────────────────────────────── */}
        {filtersOpen ? (
          <div
            id="scraped-filter-panel"
            className="space-y-4 rounded-2xl border border-violet-200/70 bg-violet-50/40 p-4 dark:border-violet-400/[0.18] dark:bg-violet-500/[0.06] sm:p-5"
          >
            {showPlatformFilter ? (
              <FilterGroup title="Platforma">
                {catalogPlatforms.map((p) => {
                  const active = platforms.has(p.value);
                  const count = counts.platformCounts[p.value] ?? 0;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      aria-pressed={active}
                      disabled={!active && count === 0}
                      onClick={() => togglePlatform(p.value)}
                      className={`${CHIP} h-10 pl-1.5 ${active ? CHIP_ON : CHIP_IDLE}`}
                    >
                      <span className="flex h-7 w-16 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-zinc-200 dark:ring-0">
                        <Image src={p.logo} alt="" width={96} height={28} className={`${p.logoClassName} object-contain`} />
                      </span>
                      {p.label}
                      <span className="tabular-nums text-zinc-400 dark:text-zinc-500">{count}</span>
                      {active ? <Check className="h-3.5 w-3.5" /> : null}
                    </button>
                  );
                })}
              </FilterGroup>
            ) : null}

            <div className="grid gap-4 md:grid-cols-2">
              {LANG_GROUPS.map((group) => (
                <FilterGroup key={group.type} title={group.title} hint={group.hint}>
                  {LANG_CODES.map((code) => {
                    const value = `${code}-${group.type}` as LangFilter;
                    const active = langs.has(value);
                    const count = counts.langCounts[value] ?? 0;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        disabled={!active && count === 0}
                        onClick={() => toggleLang(value)}
                        className={`${CHIP} ${active ? CHIP_ON : CHIP_IDLE}`}
                      >
                        {LANG_NAMES[code]}
                        <span className="tabular-nums text-zinc-400 dark:text-zinc-500">{count}</span>
                        {active ? <Check className="h-3.5 w-3.5" /> : null}
                      </button>
                    );
                  })}
                </FilterGroup>
              ))}
            </div>
          </div>
        ) : null}

        {/* ─── Aktiv filtrlər (silinə bilən) ──────────────────────────────────── */}
        {activeChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 dark:border-white/[0.07]">
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-violet-200 bg-violet-50 pl-3 pr-1 text-xs font-semibold text-violet-800 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-100"
              >
                {chip.label}
                <button
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={`${chip.label} filtrini sil`}
                  className="grid h-6 w-6 place-items-center rounded-full transition hover:bg-violet-100 dark:hover:bg-violet-500/20"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex h-8 items-center rounded-full px-2 text-xs font-semibold text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-zinc-200"
            >
              Hamısını təmizlə
            </button>
          </div>
        ) : null}
      </div>

      <p className="flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400" aria-live="polite">
        <span>
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">{page.total}</span> nəticə
          {hasContentFilter ? <> · cəmi {page.catalogTotal}</> : null}
        </span>
        {replacing ? <Loader2 className="h-4 w-4 animate-spin text-violet-500" aria-label="Yüklənir" /> : null}
      </p>

      {failed ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-100">
          Nəticələr yüklənmədi. İnternet bağlantını yoxla.
          <button
            type="button"
            onClick={retry}
            className="inline-flex h-8 items-center rounded-full bg-violet-600 px-4 text-xs font-bold text-white transition hover:bg-violet-500"
          >
            Yenidən cəhd et
          </button>
        </div>
      ) : null}

      {items.length === 0 && !replacing ? (
        <div className="rounded-3xl border border-dashed border-zinc-300 bg-zinc-50 p-10 text-center dark:border-white/10 dark:bg-white/[0.02]">
          <Empty className="mx-auto h-10 w-10 text-zinc-400 dark:text-zinc-600" />
          <p className="mt-3 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
            {page.catalogTotal === 0 ? "Kataloq hələ boşdur." : "Bu seçimə uyğun film və ya serial tapılmadı."}
          </p>
          {hasContentFilter ? (
            <button
              type="button"
              onClick={clearAll}
              className="mt-4 inline-flex h-10 items-center rounded-full bg-violet-600 px-5 text-sm font-bold text-white transition hover:bg-violet-500"
            >
              Filtrləri təmizlə
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <ul
            aria-busy={replacing}
            className={`grid grid-cols-2 gap-3 transition-opacity sm:gap-4 lg:grid-cols-4 ${replacing ? "opacity-50" : ""}`}
          >
            {/* `content-visibility: auto` — ekrandan uzaq kartları brauzer layout/paint etmir
                ("Daha çox göstər" ilə yüzlərlə kart yığılır). `auto N` = son ölçülən hündürlük; N ilk təxmindir
                (kart 2:3 posterdir: telefonda ~260px, sm ~430px, lg ~440px) — səhv təxmin scroll-u tullayır. */}
            {items.map((t) => (
              <li
                key={t.id}
                className="[contain-intrinsic-size:auto_260px] [content-visibility:auto] sm:[contain-intrinsic-size:auto_430px] lg:[contain-intrinsic-size:auto_440px]"
              >
                <ScrapedTitleCard data={t} onPlay={setTrailerOf} />
              </li>
            ))}
          </ul>
          {hasMore && (
            <div className="flex justify-center pt-4">
              <button
                type="button"
                onClick={loadMore}
                disabled={status !== "idle"}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-zinc-300 bg-white px-6 text-sm font-bold text-zinc-950 shadow-sm transition hover:-translate-y-0.5 hover:border-violet-300 hover:bg-violet-50 disabled:pointer-events-none disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-100 dark:hover:bg-white/[0.1]"
              >
                {status === "more" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Daha çox göstər
                <span className="tabular-nums text-zinc-500 dark:text-zinc-400">{page.total - items.length}</span>
              </button>
            </div>
          )}
        </>
      )}

      <ScrapedTrailerModal data={trailerOf} onClose={() => setTrailerOf(null)} />
    </div>
  );
}

function FilterGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-600 dark:text-zinc-500">
        {title}
        {hint ? <span className="ml-1.5 font-semibold normal-case tracking-normal text-zinc-400 dark:text-zinc-600">— {hint}</span> : null}
      </h2>
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

/** Sıralama menyusu — GameBrowser `Dropdown` üslubunda. Telefonda yalnız ikon. */
function SortMenu({ value, onChange }: { value: SortKey; onChange: (v: SortKey) => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const selected = SORT_OPTIONS.find((o) => o.value === value) ?? SORT_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Sıralama: ${selected.label}`}
        onClick={() => setOpen((o) => !o)}
        className={`group inline-flex h-11 items-center gap-2 rounded-xl border bg-white px-3 text-sm font-semibold text-zinc-950 transition hover:border-violet-300 hover:bg-violet-50 dark:bg-zinc-950/70 dark:text-zinc-100 dark:hover:border-violet-400/30 dark:hover:bg-white/[0.055] sm:min-w-[12.5rem] sm:rounded-2xl sm:px-4 ${
          open
            ? "border-violet-400/70 bg-violet-50 ring-4 ring-violet-500/10 dark:border-violet-400/60"
            : "border-zinc-200 dark:border-zinc-700/80"
        }`}
      >
        <ArrowUpDown className="h-4 w-4 text-violet-600 dark:text-violet-300" />
        <span className="hidden flex-1 truncate text-left sm:inline">{selected.label}</span>
        <ChevronDown
          className={`hidden h-4 w-4 text-zinc-500 transition-transform sm:block ${open ? "rotate-180 text-violet-600 dark:text-violet-300" : ""}`}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label="Sıralama"
          className="absolute right-0 z-[60] mt-2 w-56 overflow-hidden rounded-2xl border border-violet-200 bg-white p-1.5 shadow-2xl shadow-zinc-900/15 dark:border-violet-400/25 dark:bg-zinc-950 dark:shadow-black/60"
        >
          {SORT_OPTIONS.map((o) => {
            const isSelected = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                  isSelected
                    ? "bg-violet-50 font-semibold text-violet-800 dark:bg-violet-500/[0.15] dark:text-violet-100"
                    : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-white/[0.07] dark:hover:text-zinc-100"
                }`}
              >
                {o.label}
                {isSelected ? <Check className="h-4 w-4 text-violet-600 dark:text-violet-300" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
