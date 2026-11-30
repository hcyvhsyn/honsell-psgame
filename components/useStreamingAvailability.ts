"use client";

import { useEffect, useState } from "react";
import type { StreamingAvailability } from "@/lib/streamingStockShared";

/**
 * Streaming stoku (CRM boş slotları − gözləyən sifarişlər) — `/api/streaming/stock`. Səhifədə bir neçə komponent
 * çağırsa da bir sorğu gedir (modul səviyyəsində paylaşılan promise, 60 san.). Yüklənənə qədər / xətada `null` —
 * hər şey satışdadır sayılır; son söz checkout-dadır.
 */
let shared: { at: number; promise: Promise<StreamingAvailability | null> } | null = null;
const TTL_MS = 60_000;

function load(): Promise<StreamingAvailability | null> {
  if (shared && Date.now() - shared.at < TTL_MS) return shared.promise;
  const promise = fetch("/api/streaming/stock")
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { availability?: StreamingAvailability } | null) => d?.availability ?? null)
    .catch(() => null);
  shared = { at: Date.now(), promise };
  return promise;
}

export function useStreamingAvailability(enabled = true): StreamingAvailability | null {
  const [availability, setAvailability] = useState<StreamingAvailability | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void load().then((a) => {
      if (alive) setAvailability(a);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return availability;
}
