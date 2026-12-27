import SubscriptionPackagesClient from "./SubscriptionPackagesClient";

export const dynamic = "force-dynamic";

export default function AdminSubscriptionPackagesPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight">Abunəlik paketləri</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Aktiv paketlərin hamısı ana səhifənin «Abunəliklər» bölməsində görünür. Paketi oradan çıxarmaq
          üçün onu öz bölməsində (PS Plus, EA Play, Streaming, Musiqi) satışdan çıxar.
        </p>
      </div>
      <SubscriptionPackagesClient />
    </div>
  );
}
