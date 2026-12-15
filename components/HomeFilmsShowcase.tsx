import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Clapperboard, Film, Star, Tv } from "lucide-react";
import HomeFilmsRail from "@/components/HomeFilmsRail";
import type { HomeFilmCard, HomeFilmPlatform, HomeFilmsData } from "@/lib/homeFilms";

/**
 * Ana səhifə — "Film və seriallar" karuseli. Kataloqun (`/streaming/katalog`) ən
 * populyar başlıqlarını göstərir və ora keçid verir; satış bloku DEYİL (kataloq
 * satış səhifəsi deyil, bax CLAUDE.md "Mağaza əhatəsi").
 *
 * Server komponentidir — kartlar HTML kimi gəlir, client JS yalnız oxlardır
 * (`HomeFilmsRail`). Panel hər iki temada tünddür: rənglər `style`-dadır, çünki açıq
 * tema `.text-white` / `.bg-zinc-950`-i yenidən rəngləyir (`text-white/NN` toxunulmur).
 */

const PANEL_STYLE = {
  background: "radial-gradient(120% 140% at 0% 0%, #26215c 0%, #0d1126 48%, #070912 100%)",
  color: "#ffffff",
} as const;
const POSTER_BG = { background: "#161b31" } as const;
const BADGE_DARK = { background: "rgba(5, 7, 16, 0.78)", color: "#ffffff" } as const;
const PRIMARY_CTA = { background: "#ffffff", color: "#0b0f22" } as const;

const KIND_LABEL = { MOVIE: "Film", SERIES: "Serial" } as const;

export default function HomeFilmsShowcase({ data }: { data: HomeFilmsData }) {
  // Az kart = boş görünən lent; lokal/boş DB-də bölmə ümumiyyətlə çıxmır.
  if (data.cards.length < 6) return null;
  const total = data.counts.movies + data.counts.series;

  return (
    <section className="py-8 sm:py-10" aria-labelledby="film-seriallar">
      <div className="site-container">
        <div className="overflow-hidden rounded-[28px] p-4 shadow-xl shadow-indigo-950/20 sm:p-6" style={PANEL_STYLE}>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white/80">
                <Clapperboard className="h-3.5 w-3.5" /> Netflix · Prime Video · HBO Max
              </span>
              <h2 id="film-seriallar" className="mt-3 text-2xl font-black tracking-tight sm:text-3xl">
                Film və seriallar
              </h2>
              <p className="mt-1.5 text-sm text-white/70">
                Azərbaycanda izləyə biləcəyin {total} başlıq — hər birində hansı dildə dublyaj və altyazı olduğunu gör.
              </p>
            </div>
            <Link
              href="/streaming/katalog"
              className="inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-bold transition hover:-translate-y-0.5"
              style={PRIMARY_CTA}
            >
              Bütün kataloq <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <nav aria-label="Kataloq bölmələri" className="mb-5 flex flex-wrap gap-2">
            <KindChip href="/streaming/katalog?kind=MOVIE" icon={<Film className="h-4 w-4" />} label="Filmlər" count={data.counts.movies} />
            <KindChip href="/streaming/katalog?kind=SERIES" icon={<Tv className="h-4 w-4" />} label="Seriallar" count={data.counts.series} />
          </nav>

          <HomeFilmsRail label="Populyar film və seriallar">
            {data.cards.map((card) => (
              <FilmTile key={card.id} card={card} />
            ))}
            <li className="w-[38%] min-w-[124px] shrink-0 snap-start sm:w-[168px]">
              <Link
                href="/streaming/katalog"
                className="flex aspect-[2/3] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/25 bg-white/[0.04] p-4 text-center transition hover:border-white/40 hover:bg-white/[0.08]"
              >
                <span className="grid h-12 w-12 place-items-center rounded-full bg-white/10">
                  <ArrowRight className="h-5 w-5" />
                </span>
                <span className="text-sm font-bold">Hamısına bax</span>
                <span className="text-xs text-white/60">{total} film və serial</span>
              </Link>
            </li>
          </HomeFilmsRail>
        </div>
      </div>
    </section>
  );
}

function KindChip({ href, icon, label, count }: { href: string; icon: ReactNode; label: string; count: number }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-sm font-semibold transition hover:border-white/35 hover:bg-white/[0.12]"
    >
      {icon}
      {label}
      <span className="text-white/55">{count}</span>
    </Link>
  );
}

function FilmTile({ card }: { card: HomeFilmCard }) {
  return (
    <li className="w-[38%] min-w-[124px] shrink-0 snap-start sm:w-[168px]">
      <Link href={card.href} className="group block rounded-xl">
        <div className="relative aspect-[2/3] overflow-hidden rounded-xl ring-1 ring-white/10" style={POSTER_BG}>
          {/* Native <img>: TMDB/JustWatch onsuz da ölçülü verir (bax smallPosterUrl) — Node optimizer-ə yük yoxdur. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={card.posterUrl}
            alt={card.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          />
          <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
            {card.platforms.map((p) => (
              <PlatformBadge key={p} platform={p} />
            ))}
          </div>
          {card.rating && (
            <span
              className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums"
              style={BADGE_DARK}
            >
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
              {card.rating.value.toFixed(1)}
              <span className="font-semibold text-white/60">{card.rating.source}</span>
            </span>
          )}
        </div>
        <p className="mt-2 line-clamp-2 text-sm font-bold leading-snug group-hover:underline group-hover:underline-offset-2">
          {card.title}
        </p>
        <p className="mt-0.5 text-xs text-white/55">
          {KIND_LABEL[card.kind]}
          {card.year ? ` · ${card.year}` : ""}
        </p>
      </Link>
    </li>
  );
}

function PlatformBadge({ platform }: { platform: HomeFilmPlatform }) {
  if (platform === "NETFLIX") {
    return (
      <span className="inline-flex h-5 items-center rounded-md px-1.5 text-[10px] font-black shadow" style={{ background: "#e50914", color: "#ffffff" }}>
        Netflix
      </span>
    );
  }
  if (platform === "PRIME") {
    return (
      <span className="inline-flex h-5 items-center rounded-md px-1.5 shadow" style={{ background: "#ffffff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/prime.webp" alt="Prime Video" className="h-3 w-auto" loading="lazy" decoding="async" />
      </span>
    );
  }
  return (
    <span className="inline-flex h-5 items-center rounded-md px-1.5 text-[10px] font-black shadow" style={{ background: "#6d28d9", color: "#ffffff" }}>
      HBO Max
    </span>
  );
}
