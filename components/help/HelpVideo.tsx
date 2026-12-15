"use client";

import { useState } from "react";
import { Play } from "lucide-react";
import { youTubeId } from "@/lib/help/shared";

/**
 * Problem həlli videosu. İki mənbə:
 *  - yüklənmiş fayl (R2 → `/cdn/help/...`, Range/206) — `<video controls playsInline>`, yalnız metadata yüklənir;
 *  - YouTube linki — əvvəlcə yalnız önizləmə şəkli, iframe (youtube-nocookie) yalnız basanda yüklənir
 *    (səhifə ağırlaşmasın, `HomePlanGuide` ilə eyni yanaşma).
 * Telefonda çəkilmiş şaquli video ekranı doldurmasın deyə hündürlük `70vh` ilə məhduddur.
 */
export function HelpVideo({ url, poster, title }: { url: string; poster: string | null; title: string }) {
  const yt = youTubeId(url);
  const [play, setPlay] = useState(false);

  if (yt) {
    if (play) {
      return (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0&playsinline=1`}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          className="aspect-video w-full rounded-2xl bg-black"
        />
      );
    }
    return (
      <button
        type="button"
        onClick={() => setPlay(true)}
        className="group relative block aspect-video w-full overflow-hidden rounded-2xl bg-black"
        aria-label={`Videoya bax: ${title}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- YouTube önizləməsi, iframe yalnız basanda */}
        <img
          src={poster || `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover opacity-90 transition group-hover:opacity-100"
        />
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-black/70 text-white ring-2 ring-white/80 transition group-hover:scale-105">
            <Play className="ml-1 h-7 w-7" fill="currentColor" aria-hidden />
          </span>
        </span>
        <span className="absolute bottom-2 left-2 rounded-lg bg-black/70 px-2 py-1 text-xs font-bold text-white">
          Videoya bax
        </span>
      </button>
    );
  }

  return (
    <video
      src={url}
      poster={poster ?? undefined}
      controls
      playsInline
      preload="metadata"
      className="mx-auto max-h-[70vh] w-full rounded-2xl bg-black object-contain"
    >
      Brauzerin videonu oynatmır.
    </video>
  );
}
