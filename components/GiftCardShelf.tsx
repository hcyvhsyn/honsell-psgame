"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ShoppingCart } from "lucide-react";
import GiftCard from "./GiftCard";
import { useCart } from "@/lib/cart";
import { useStreamingAvailability } from "./useStreamingAvailability";
import { availableFor, canSellSeats, type StreamingAvailability } from "@/lib/streamingStockShared";
import type { GiftCardGroup, GiftCardItem } from "@/lib/homeGiftCards";

/**
 * Abunəlik paketləri hədiyyə kartı kimi (ana səhifə və `/streaming/netflix`): hər aktiv paket bir kart.
 *
 * Telefonda hər xidmət ayrıca üfüqi lentdir; sm+ hamısı TƏK şəbəkədir — qrup qabıqları `sm:contents` olur ki,
 * 2 paketli xidmət yarımboş sətir qoymasın. Xidmət çipi seçiləndə telefonda da 2 sütunlu şəbəkəyə keçir.
 */

/** "Hamısı" görünüşündə bir xidmətdən ən çox bu qədər kart (Netflix 30+ paketdir); qalanı çipin arxasındadır. */
const MAX_PER_GROUP = 12;

export default function GiftCardShelf({ groups, chips = true }: { groups: GiftCardGroup[]; chips?: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  const availability = useStreamingAvailability(groups.some((g) => g.items.some((i) => i.stock)));
  const active = groups.find((g) => g.key === picked) ?? null;
  const shown = active ? [active] : groups;

  const chip = (on: boolean) =>
    `shrink-0 rounded-full border px-4 py-2 text-sm font-bold transition ${
      on
        ? "border-violet-600 bg-violet-600 text-white"
        : "border-zinc-200 bg-white text-zinc-800 hover:border-violet-300 hover:text-violet-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:border-violet-400/50"
    }`;

  return (
    <>
      {chips && groups.length > 1 && (
        <div role="group" aria-label="Xidmət seç" className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button type="button" aria-pressed={!active} onClick={() => setPicked(null)} className={chip(!active)}>
            Hamısı
          </button>
          {groups.map((g) => (
            <button key={g.key} type="button" aria-pressed={active?.key === g.key} onClick={() => setPicked(g.key)} className={chip(active?.key === g.key)}>
              {g.label}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-6 sm:grid sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 sm:space-y-0 lg:grid-cols-4 xl:grid-cols-5">
        {shown.map((g) => {
          const visible = active || g.items.length <= MAX_PER_GROUP ? g.items : g.items.slice(0, MAX_PER_GROUP - 1);
          const rest = g.items.length - visible.length;
          return (
            <div key={g.key} className="sm:contents">
              {!active && groups.length > 1 && (
                <h3 className="mb-2.5 text-base font-black text-zinc-950 dark:text-white sm:hidden">{g.label}</h3>
              )}
              <ul
                role="list"
                aria-label={g.label}
                className={`sm:contents ${
                  active
                    ? "grid grid-cols-2 gap-x-3 gap-y-5"
                    : "-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>li]:w-[44%] [&>li]:shrink-0 [&>li]:snap-start sm:[&>li]:w-auto"
                }`}
              >
                {visible.map((item) => (
                  <ShelfCard key={item.id} item={item} availability={availability} />
                ))}
                {rest > 0 && (
                  <li className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setPicked(g.key)}
                      className="flex aspect-[1.586] w-full flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-zinc-300 text-sm font-bold text-zinc-700 transition hover:border-violet-400 hover:text-violet-700 dark:border-white/20 dark:text-zinc-300 dark:hover:text-violet-200"
                    >
                      Daha {rest} paket
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
    </>
  );
}

function ShelfCard({ item, availability }: { item: GiftCardItem; availability: StreamingAvailability | null }) {
  const { add, has, hydrated } = useCart();
  const inCart = hydrated && has(item.id);
  const soldOut = item.stock ? !canSellSeats(availableFor(availability, item.stock.planKey), item.stock.seats) : false;
  const name = [item.brand, item.plan].filter(Boolean).join(" ");
  const full = `${name}, ${item.months} ay${item.detail ? `, ${item.detail}` : ""}`;
  const discountPct = item.originalAzn ? Math.round((1 - item.priceAzn / item.originalAzn) * 100) : 0;
  const round = "grid h-10 w-10 shrink-0 place-items-center rounded-full transition";
  const cart = item.cart;

  return (
    <li className="group min-w-0">
      <Link
        href={item.href}
        aria-label={`${full} — ${item.priceAzn.toFixed(2)} ₼`}
        className={`block rounded-2xl transition duration-200 hover:-translate-y-1 ${soldOut ? "opacity-50" : ""}`}
      >
        <GiftCard
          skin={item.skin}
          brand={item.brand}
          plan={item.plan}
          months={item.months}
          detail={item.detail}
          discountPct={discountPct}
          className="shadow-[0_10px_22px_-12px_rgba(24,24,27,0.55)] transition-shadow group-hover:shadow-[0_16px_28px_-12px_rgba(76,29,149,0.55)]"
        />
      </Link>
      <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-zinc-600 dark:text-zinc-400">{name}</p>
          {soldOut ? (
            <p className="text-sm font-bold text-zinc-500">Stokda yoxdur</p>
          ) : (
            <p className="flex flex-wrap items-baseline gap-x-1.5 text-lg font-black leading-tight tabular-nums text-zinc-950 dark:text-white">
              {item.priceAzn.toFixed(2)} ₼
              {item.originalAzn && (
                <span className="text-xs font-semibold text-zinc-500 line-through">{item.originalAzn.toFixed(2)} ₼</span>
              )}
            </p>
          )}
        </div>
        {soldOut ? null : cart ? (
          <button
            type="button"
            disabled={inCart}
            onClick={() => add({ id: item.id, title: cart.title, imageUrl: cart.imageUrl, finalAzn: item.priceAzn, productType: cart.productType })}
            aria-label={inCart ? `${full} səbətdədir` : `${full} — səbətə əlavə et`}
            title={inCart ? "Səbətdədir" : "Səbətə əlavə et"}
            className={`${round} ${
              inCart
                ? "bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/40 dark:text-emerald-300"
                : "bg-violet-600 text-white hover:bg-violet-500"
            }`}
          >
            {inCart ? <Check className="h-4 w-4" /> : <ShoppingCart className="h-4 w-4" />}
          </button>
        ) : (
          <Link href={item.href} aria-hidden tabIndex={-1} className={`${round} bg-violet-600 text-white hover:bg-violet-500`}>
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}
      </div>
    </li>
  );
}
