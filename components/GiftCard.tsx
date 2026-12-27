import type { CSSProperties, ReactNode } from "react";
import type { GiftCardSkin } from "@/lib/homeGiftCards";

/**
 * Hədiyyə kartı — abunəlik paketinin üzü (ana səhifə, PS Plus / EA Play / streaming alış səhifələri).
 * Mağazadakı asma kartlar kimi: üstdə asma yuvası, solda brend loqosu, aşağıda plan və iri müddət ("3 ay").
 *
 * Şəkil faylı DEYİL, koddan çəkilir (loqolar `public/brands/*.webp`, 1–4 KB). Bütün ölçülər kartın öz eninə
 * görədir (`cqw`) — 160px telefon kartı ilə 420px önizləmə eyni nisbətdədir.
 * ⚠️ Rənglər `style`-dadır: açıq temada `globals.css` `.text-white` / `.bg-zinc-950`-i dəyişir, kart isə hər iki
 * temada eyni qalmalıdır. Blur, maska və animasiya yoxdur (bir ekranda 20+ kart olur).
 */

type Skin = { bg: string; ink: string; soft: string; edge: string; logo: ReactNode; mark: ReactNode };

const cq = (n: number) => `${n}cqw`;

function LogoImg({ src, width, alt = "" }: { src: string; width: number; alt?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 1–4 KB webp, optimizer lazım deyil
    <img src={src} alt={alt} loading="lazy" decoding="async" style={{ width: cq(width), height: "auto", display: "block" }} />
  );
}

function PlusGlyph({ color, size }: { color: string; size: number }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden style={{ width: cq(size), height: cq(size), display: "block" }}>
      <path d="M8.6 1.5h6.8v7.1h7.1v6.8h-7.1v7.1H8.6v-7.1H1.5V8.6h7.1z" fill={color} strokeLinejoin="round" stroke={color} strokeWidth="1.6" />
    </svg>
  );
}

function PsPlusLogo({ plus, ink }: { plus: string; ink: string }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: cq(2.4), color: ink }}>
      <PlusGlyph color={plus} size={8.6} />
      <span style={{ fontSize: cq(6.9), fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1 }}>PlayStation Plus</span>
    </span>
  );
}

/** △ ○ ✕ □ — kartın sağında solğun naxış. */
function PadShapes({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden fill="none" stroke={color} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" style={{ width: cq(50), height: cq(50) }}>
      <path d="M50 6 64 30H36z" />
      <circle cx="82" cy="50" r="13" />
      <path d="m39 71 22 22M61 71 39 93" />
      <rect x="6" y="38" width="24" height="24" rx="1" />
    </svg>
  );
}

function EaLogo() {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: cq(2.6), color: "#ffffff" }}>
      <span
        style={{
          display: "grid",
          placeItems: "center",
          width: cq(12),
          height: cq(12),
          borderRadius: "50%",
          background: "#ffffff",
          color: "#d3122a",
          fontSize: cq(5.6),
          fontWeight: 900,
          fontStyle: "italic",
          letterSpacing: "-0.06em",
        }}
      >
        EA
      </span>
      <span style={{ fontSize: cq(8), fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1 }}>Play</span>
    </span>
  );
}

function SpotifyGlyph({ disc, wave, size }: { disc: string; wave: string; size: number }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden style={{ width: cq(size), height: cq(size), display: "block" }}>
      <circle cx="12" cy="12" r="11.5" fill={disc} />
      <path d="M5.6 9.1c4.4-1.3 9.5-.8 13 1.3M6.3 12.5c3.7-1 7.8-.6 10.9 1.2M6.9 15.7c3-.8 6.2-.5 8.8 1" fill="none" stroke={wave} strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

/** Streaming xidmətləri üçün solğun "oynat" üçbucağı. */
function PlayMark({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill={color} stroke={color} strokeWidth="2.5" strokeLinejoin="round" style={{ width: cq(46), height: cq(46), display: "block" }}>
      <path d="M6 4.2v15.6L19.4 12z" />
    </svg>
  );
}

const SKINS: Record<GiftCardSkin, Skin> = {
  "ps-essential": {
    bg: "linear-gradient(135deg, #1a94f0 0%, #0064c8 48%, #00307d 100%)",
    ink: "#ffffff",
    soft: "rgba(255,255,255,0.82)",
    edge: "rgba(255,255,255,0.22)",
    logo: <PsPlusLogo plus="#ffd23f" ink="#ffffff" />,
    mark: <PadShapes color="#ffffff" />,
  },
  "ps-extra": {
    bg: "linear-gradient(135deg, #ffdc5e 0%, #fbb416 46%, #d97a06 100%)",
    ink: "#231502",
    soft: "rgba(35,21,2,0.78)",
    edge: "rgba(255,255,255,0.45)",
    logo: <PsPlusLogo plus="#231502" ink="#231502" />,
    mark: <PadShapes color="#231502" />,
  },
  "ps-deluxe": {
    bg: "linear-gradient(135deg, #3c3a45 0%, #17161c 50%, #050507 100%)",
    ink: "#ffffff",
    soft: "#f3c65a",
    edge: "rgba(243,198,90,0.38)",
    logo: <PsPlusLogo plus="#f3c65a" ink="#ffffff" />,
    mark: <PadShapes color="#f3c65a" />,
  },
  ea: {
    bg: "linear-gradient(135deg, #ff6a5c 0%, #e0162f 50%, #6d0420 100%)",
    ink: "#ffffff",
    soft: "rgba(255,255,255,0.84)",
    edge: "rgba(255,255,255,0.22)",
    logo: <EaLogo />,
    mark: <span style={{ fontSize: cq(44), fontWeight: 900, fontStyle: "italic", letterSpacing: "-0.08em", lineHeight: 1, color: "#ffffff" }}>EA</span>,
  },
  netflix: {
    bg: "radial-gradient(90% 120% at 100% 0%, #b00812 0%, rgba(176,8,18,0) 62%), linear-gradient(135deg, #35060a 0%, #0c0203 78%)",
    ink: "#ffffff",
    soft: "rgba(255,255,255,0.8)",
    edge: "rgba(255,255,255,0.16)",
    logo: <LogoImg src="/brands/netflix-wordmark.webp" width={36} />,
    mark: <PlayMark color="#ff3b45" />,
  },
  spotify: {
    bg: "linear-gradient(135deg, #43ec80 0%, #18b955 48%, #04662a 100%)",
    ink: "#03170a",
    soft: "rgba(3,23,10,0.8)",
    edge: "rgba(255,255,255,0.32)",
    logo: (
      <span style={{ display: "flex", alignItems: "center", gap: cq(2.4), color: "#03170a" }}>
        <SpotifyGlyph disc="#03170a" wave="#35d873" size={11.5} />
        <span style={{ fontSize: cq(7.6), fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1 }}>Spotify</span>
      </span>
    ),
    mark: <SpotifyGlyph disc="#03170a" wave="#18b955" size={48} />,
  },
  hbo: {
    bg: "radial-gradient(100% 130% at 100% 0%, #6a3cff 0%, rgba(106,60,255,0) 60%), linear-gradient(135deg, #2a16a8 0%, #0d0640 62%, #050218 100%)",
    ink: "#ffffff",
    soft: "rgba(255,255,255,0.82)",
    edge: "rgba(255,255,255,0.2)",
    logo: <LogoImg src="/brands/hbomax-white.webp" width={46} />,
    mark: <PlayMark color="#ffffff" />,
  },
  prime: {
    bg: "linear-gradient(135deg, #35d3f7 0%, #0a97d3 46%, #04476f 100%)",
    ink: "#ffffff",
    soft: "rgba(255,255,255,0.88)",
    edge: "rgba(255,255,255,0.26)",
    logo: <LogoImg src="/brands/prime-white.webp" width={40} />,
    mark: <PlayMark color="#ffffff" />,
  },
  gain: {
    bg: "linear-gradient(135deg, #ffffff 0%, #ffe9ea 45%, #fda4ab 100%)",
    ink: "#17090a",
    soft: "rgba(23,9,10,0.74)",
    edge: "rgba(190,18,40,0.24)",
    logo: <LogoImg src="/brands/gain.webp" width={29} />,
    mark: <PlayMark color="#be1228" />,
  },
  youtube: {
    bg: "linear-gradient(135deg, #ffffff 0%, #fff0f0 45%, #ffb3b3 100%)",
    ink: "#170606",
    soft: "rgba(23,6,6,0.74)",
    edge: "rgba(200,0,0,0.2)",
    logo: <LogoImg src="/brands/youtube.webp" width={50} />,
    mark: <PlayMark color="#ff0000" />,
  },
  default: {
    bg: "linear-gradient(135deg, #a78bfa 0%, #6d28d9 48%, #33087a 100%)",
    ink: "#ffffff",
    soft: "rgba(255,255,255,0.84)",
    edge: "rgba(255,255,255,0.22)",
    logo: null,
    mark: null,
  },
};

export default function GiftCard({
  skin,
  brand,
  plan = "",
  months,
  detail = "",
  discountPct = 0,
  className = "",
}: {
  skin: GiftCardSkin;
  /** Loqosu olmayan xidmətdə kartın üstünə yazılır; qalanlarda ekran oxuyucusu üçündür. */
  brand: string;
  plan?: string;
  months: number;
  detail?: string;
  /** Yalnız real endirim (köhnə qiymətə görə) — uzun müddətin "aylıq qənaəti" deyil. */
  discountPct?: number;
  className?: string;
}) {
  const s = SKINS[skin] ?? SKINS.default;
  const caption = [plan, detail].filter(Boolean).join(" · ");
  const frame: CSSProperties = { containerType: "inline-size", aspectRatio: "1.586" };
  return (
    <div className={`relative w-full overflow-hidden rounded-[7%/11%] ${className}`} style={{ ...frame, background: s.bg, color: s.ink }}>
      {/* Parıltı: kartın üstündən keçən iki diaqonal zolaq */}
      <span
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(112deg, transparent 0 46%, rgba(255,255,255,0.13) 46.2% 60%, transparent 60.2% 65%, rgba(255,255,255,0.07) 65.2% 70%, transparent 70.2%)",
        }}
      />
      {s.mark && (
        <span aria-hidden className="absolute" style={{ right: cq(-7), bottom: cq(-6), opacity: 0.12 }}>
          {s.mark}
        </span>
      )}
      {/* Asma yuvası */}
      <span
        aria-hidden
        className="absolute left-1/2 -translate-x-1/2 rounded-full"
        style={{
          top: cq(3.6),
          width: cq(16),
          height: cq(4.2),
          background: "rgba(0,0,0,0.34)",
          boxShadow: "inset 0 1px 2px rgba(0,0,0,0.45), 0 1px 0 rgba(255,255,255,0.28)",
        }}
      />
      <span aria-hidden className="absolute inset-0 rounded-[inherit]" style={{ boxShadow: `inset 0 0 0 1px ${s.edge}` }} />

      <div className="relative flex h-full flex-col justify-between" style={{ padding: `${cq(12)} ${cq(6.5)} ${cq(6)}` }}>
        <div className="flex items-start justify-between" style={{ gap: cq(3) }}>
          {s.logo ? (
            <>
              {s.logo}
              <span className="sr-only">{brand}</span>
            </>
          ) : (
            <span className="truncate" style={{ fontSize: cq(8), fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1.1 }}>
              {brand}
            </span>
          )}
        </div>
        <div className="flex items-end justify-between" style={{ gap: cq(3) }}>
          <div className="min-w-0">
            {caption && (
              <p className="truncate" style={{ fontSize: cq(6.6), fontWeight: 700, lineHeight: 1.2, color: s.soft }}>
                {caption}
              </p>
            )}
            <p className="whitespace-nowrap" style={{ fontSize: cq(21), fontWeight: 900, letterSpacing: "-0.04em", lineHeight: 0.95 }}>
              {months}
              <span style={{ fontSize: cq(11), letterSpacing: "-0.02em", marginLeft: cq(1.8) }}>ay</span>
            </p>
          </div>
          {discountPct > 0 && (
            <span
              className="shrink-0 tabular-nums"
              style={{ background: "#059669", color: "#ffffff", fontSize: cq(6.4), fontWeight: 900, lineHeight: 1, padding: `${cq(1.8)} ${cq(2.6)}`, borderRadius: cq(2.6) }}
            >
              −{discountPct}%
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
