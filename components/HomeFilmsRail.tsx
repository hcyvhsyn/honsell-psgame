"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * "Film və seriallar" karuselinin üfüqi lenti. Kartlar server-də render olunur
 * (`children`) — burada yalnız sürüşdürmə oxları var. Telefonda barmaqla sürüşür
 * (oxlar gizli), sm+ oxlar lentin kənarında görünür və uca çatanda sönür.
 *
 * Rənglər `style`-dadır: açıq tema `globals.css`-də `.bg-black`/`.text-white`-ı
 * yenidən rəngləyir, panel isə hər iki temada tünd qalmalıdır.
 */
export default function HomeFilmsRail({ label, children }: { label: string; children: ReactNode }) {
  const listRef = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ prev: false, next: true });

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const prev = el.scrollLeft > 4;
      const next = el.scrollLeft < el.scrollWidth - el.clientWidth - 4;
      setEdges((e) => (e.prev === prev && e.next === next ? e : { prev, next }));
    };
    // Scroll hər kadrda yox, ən çox bir dəfə/kadr state yeniləsin.
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    el.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      el.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const scrollBy = (dir: 1 | -1) => {
    const el = listRef.current;
    if (el) el.scrollBy({ left: dir * Math.round(el.clientWidth * 0.85), behavior: "smooth" });
  };

  return (
    <div className="relative">
      <ul
        ref={listRef}
        aria-label={label}
        className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-4"
      >
        {children}
      </ul>
      <RailArrow dir={-1} visible={edges.prev} onClick={() => scrollBy(-1)} />
      <RailArrow dir={1} visible={edges.next} onClick={() => scrollBy(1)} />
    </div>
  );
}

function RailArrow({ dir, visible, onClick }: { dir: 1 | -1; visible: boolean; onClick: () => void }) {
  const Icon = dir === 1 ? ChevronRight : ChevronLeft;
  return (
    <button
      type="button"
      onClick={onClick}
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
      aria-label={dir === 1 ? "İrəli sürüşdür" : "Geri sürüşdür"}
      // Posterin ortasına düşür (kartın aşağısında ad sətirləri var).
      className={`absolute top-[38%] z-10 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-white/15 shadow-lg transition-opacity duration-200 hover:scale-105 sm:grid ${
        dir === 1 ? "-right-3" : "-left-3"
      } ${visible ? "opacity-100" : "pointer-events-none opacity-0"}`}
      style={{ background: "rgba(8, 10, 22, 0.82)", color: "#fff" }}
    >
      <Icon className="h-5 w-5" />
    </button>
  );
}
