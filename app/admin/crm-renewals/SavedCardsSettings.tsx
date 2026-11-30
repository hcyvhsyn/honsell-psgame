"use client";

import { useEffect, useState } from "react";

type Snapshot = {
  enabled: boolean;
  recurring: boolean;
  epointConfigured: boolean;
  activeCards: number;
  cardAutoRenews: number;
  pendingPayments: number;
};

/**
 * Admin → CRM yeniləmələri: kartla avtomatik uzatmanın açarları (env yox — `Settings.savedCards*`).
 * Qaydalar və hüquqi qoruyucular: lib/savedCards/shared.ts, şərtlər /avtomatik-odenis-sertleri.
 */
export default function SavedCardsSettings() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/admin/saved-cards", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (res.ok) setSnap(json as Snapshot);
      else setError(json?.error || "Yüklənmədi");
    })();
  }, []);

  const save = async (patch: { enabled?: boolean; recurring?: boolean }) => {
    if (patch.enabled === false && snap && snap.cardAutoRenews > 0) {
      const ok = confirm(
        `${snap.cardAutoRenews} abunəlikdə kartla avtomatik uzatma açıqdır. Söndürsən, onlardan kartla pul tutulmayacaq və CRM ` +
          `onlara adi xəbərdarlıq göndərəcək (müştərinin seçimi silinmir — yenidən açanda davam edir). Söndürək?`,
      );
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/saved-cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) setError(json?.error || "Saxlanmadı");
      else setSnap(json as Snapshot);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold">Kartla avtomatik uzatma</h2>
          <p className="mt-1 text-xs text-zinc-600">
            Müştəri Abunəliklərim-də kartını (Epoint, 3-D Secure) yadda saxlayıb abunəlik üçün avtomatik ödənişə razılıq
            verir; bitməyə 7 gün qalmış WhatsApp xəbərdarlığı, 4 gün qalmış kartdan tutulur. Şərtlər:{" "}
            <a href="/avtomatik-odenis-sertleri" target="_blank" className="font-semibold text-violet-700 underline">
              /avtomatik-odenis-sertleri
            </a>
          </p>
        </div>
        {snap && (
          <button
            type="button"
            role="switch"
            aria-checked={snap.enabled}
            disabled={busy}
            onClick={() => void save({ enabled: !snap.enabled })}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-60 ${
              snap.enabled ? "bg-emerald-500" : "bg-zinc-300"
            }`}
          >
            <span className={`absolute h-6 w-6 rounded-full bg-white shadow transition-all ${snap.enabled ? "left-[1.375rem]" : "left-0.5"}`} />
          </button>
        )}
      </div>

      {snap && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded-full px-2 py-0.5 font-semibold ${snap.enabled ? "bg-emerald-100 text-emerald-800" : "bg-zinc-100 text-zinc-700"}`}>
              {snap.enabled ? "Müştərilərə açıqdır" : "Söndürülüb"}
            </span>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-700">Aktiv kart: {snap.activeCards}</span>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-700">Kartla avtomatik uzatma: {snap.cardAutoRenews}</span>
            {snap.pendingPayments > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                Nəticəsi gözlənilən ödəniş: {snap.pendingPayments}
              </span>
            )}
          </div>
          {!snap.epointConfigured && (
            <p className="mt-2 text-xs font-semibold text-rose-700">
              Serverdə Epoint açarları yoxdur — açıq olsa da müştəriyə göstərilmir.
            </p>
          )}
          <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-zinc-600">Epoint ödəniş rejimi:</span>
            <select
              value={snap.recurring ? "recurring" : "execute"}
              disabled={busy}
              onChange={(e) => void save({ recurring: e.target.value === "recurring" })}
              className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm"
            >
              <option value="recurring">recurring-pay — təkrar ödəniş (tövsiyə)</option>
              <option value="execute">execute-pay — adi saxlanmış kart ödənişi</option>
            </select>
          </label>
          <p className="mt-1 text-xs text-zinc-500">
            Rejim yeni kart qeydiyyatına (təkrar ödəniş razılığı) və bundan sonrakı tutmalara təsir edir.
          </p>
        </>
      )}
      {error && <p className="mt-2 text-xs font-semibold text-rose-700">{error}</p>}
    </section>
  );
}
