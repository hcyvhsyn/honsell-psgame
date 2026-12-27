import type { PickerPackage } from "@/components/PackagePicker";
import { regularPriceCents } from "@/lib/crmSubscriptionPrice";

type ServiceRow = {
  id: string;
  type: string;
  title: string;
  imageUrl: string | null;
  priceAznCents: number;
  metadata: unknown;
};

/** `ServiceProduct` sətri → alış ekranının paketi (saf). Müddəti olmayan paket atılır. */
export function toPickerPackages(rows: ServiceRow[], planKeyOf: (meta: Record<string, unknown>, row: ServiceRow) => string): PickerPackage[] {
  return rows.flatMap((row) => {
    const m =
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {};
    const months = Math.floor(Number(m.durationMonths) || 0);
    if (months <= 0) return [];
    return [
      {
        id: row.id,
        title: row.title,
        imageUrl: row.imageUrl,
        productType: row.type,
        planKey: planKeyOf(m, row),
        months,
        seats: Math.max(1, Math.floor(Number(m.seats) || 1)),
        priceAznCents: row.priceAznCents,
        originalAznCents: regularPriceCents(m, row.priceAznCents),
        stockKey: row.type === "STREAMING" ? String(m.service ?? "").toUpperCase() || null : null,
      },
    ];
  });
}
