import { NETFLIX_ACCOUNT_SERVICE_CODE } from "@/lib/storeScope";
import { getServiceVariant } from "@/lib/streamingVariants";
import { STREAMING_SERVICE_LABELS } from "@/lib/streamingCart";

/**
 * Xidmət paketinin MÜŞTƏRİYƏ görünən adı (sifarişlər, profil, rəy, CRM görünüşü). Client-safe, saf.
 *
 * Bazadakı `ServiceProduct.title` bəzən xam koddur — admin qiymət cədvəli paketi avtomatik yaradanda
 * StreamingPlatform sətri olmayan Netflix planı üçün "NETFLIX_VVIP 1 ay" yazılırdı (müştəri Standart alıb
 * sifarişlərdə kodu görürdü, 2026-11). Netflix paketlərinin adı metadata-dan qurulur (plan kodda kilidlidir:
 * xidmət + variantSlug + müddət + nəfər), qalanlarda başlıqdakı xam kod (HBO_MAX) oxunaqlı ada çevrilir.
 * DB `title`-ı DƏYİŞMİR — admin adı redaktə edə bilər, köhnə sətirlər isə burada düzgün görünür.
 */

const NETFLIX_CABINET_LABEL: Record<string, string> = {
  NETFLIX_YANIMDA: "Netflix Yanımda",
  NETFLIX_EVIMD: "Netflix Evimdə",
  NETFLIX_EVIMD_VIP: "Netflix Evimdə VIP",
};

const RAW_CODE = /\b[A-Z0-9]+(?:_[A-Z0-9]+)+\b/g;

function metaObject(metadata: unknown): Record<string, unknown> {
  if (!metadata) return {};
  if (typeof metadata === "string") {
    try {
      const v = JSON.parse(metadata);
      return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as Record<string, unknown>) : {};
}

/** "HBO_MAX_PAYLASIMLI" → "Hbo Max Paylasimli" (tanınmayan kod üçün son çarə) */
function humanizeCode(code: string): string {
  return code
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

export function serviceProductTitle(product: { title?: string | null; type?: string | null; metadata?: unknown }): string {
  const title = String(product.title ?? "").trim();
  const meta = metaObject(product.metadata);

  if (product.type === "STREAMING") {
    const service = String(meta.service ?? "").trim().toUpperCase();
    const months = Math.floor(Number(meta.durationMonths) || 0);
    const seats = Math.floor(Number(meta.seats) || 1);
    const tail = `${months > 0 ? ` · ${months} ay` : ""}${seats > 1 ? ` · ${seats} nəfər` : ""}`;
    if (service === NETFLIX_ACCOUNT_SERVICE_CODE) {
      const variant = getServiceVariant(service, String(meta.variantSlug ?? "").trim().toLowerCase());
      return `Netflix${variant ? ` ${variant.name}` : ""} (öz hesab)${tail}`;
    }
    const cabinet = NETFLIX_CABINET_LABEL[service];
    if (cabinet) return `${cabinet}${tail}`;
  }

  if (!title) return "";
  return title.replace(RAW_CODE, (code) => STREAMING_SERVICE_LABELS[code] ?? NETFLIX_CABINET_LABEL[code] ?? humanizeCode(code));
}
