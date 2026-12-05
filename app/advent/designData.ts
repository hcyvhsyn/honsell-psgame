import {
  ADVENT_MAX_BOXES, ADVENT_MIN_BOXES, ADVENT_BOX_MESSAGE_MAX,
  ADVENT_RECIPIENT_NAME_MAX, ADVENT_SENDER_NAME_MAX, ADVENT_TITLE_MAX, ADVENT_MESSAGE_MAX,
} from "@/lib/adventShared";
import { displayGameTitle } from "@/lib/gameTitle";

/**
 * Konstruktorda bir qutunun içi. `id` = real `Game.id` / `ServiceProduct.id` (mesajda "message").
 * Qiymət burada yalnız GÖSTƏRİŞ üçündür — yekun həmişə `/api/advent/quote`-dan gəlir
 * (endirim tezliklə bitirsə qutu tam qiymətlə hesablanır).
 */
export type DesignGift = {
  id: string;
  kind: "GAME" | "SERVICE" | "MESSAGE";
  title: string;
  subtitle: string;
  priceCents: number;
  listCents?: number;
  imageUrl?: string | null;
  serviceType?: string;
  art: GiftArt;
  text?: string;
  priceWarning?: boolean;
  note?: string | null;
};

export type GiftArt = "game" | "plus" | "spotify" | "netflix" | "wallet" | "ea" | "letter";

/** `/api/search` → `results.games[]` sətri (lazım olan sahələr). */
export type SearchGameResult = {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl: string | null;
  finalAzn: number;
  originalAzn: number | null;
};

/** Server-dən gələn paket (lib/advent.ts → `listAdventServiceOptions`). */
export type ServiceOption = {
  id: string;
  type: string;
  title: string;
  imageUrl: string | null;
  priceAznCents: number;
};

const SERVICE_META: Record<string, { art: GiftArt; subtitle: string }> = {
  PS_PLUS: { art: "plus", subtitle: "PlayStation · PS Plus" },
  EA_PLAY: { art: "ea", subtitle: "PlayStation · EA Play" },
  TRY_BALANCE: { art: "wallet", subtitle: "PlayStation · TRY balans" },
  STREAMING: { art: "netflix", subtitle: "Film və serial · Netflix" },
  PLATFORM: { art: "spotify", subtitle: "Musiqi · Spotify" },
};

export function isMediaService(type: string | undefined): boolean {
  return type === "STREAMING" || type === "PLATFORM";
}

export function gameGift(g: SearchGameResult): DesignGift {
  const priceCents = Math.round(g.finalAzn * 100);
  const listCents = g.originalAzn != null ? Math.round(g.originalAzn * 100) : undefined;
  return {
    id: g.id,
    kind: "GAME",
    title: displayGameTitle(g.title),
    subtitle: g.subtitle?.trim() || "PlayStation oyunu",
    priceCents,
    listCents: listCents && listCents > priceCents ? listCents : undefined,
    imageUrl: g.imageUrl,
    art: "game",
  };
}

export function serviceGift(o: ServiceOption): DesignGift {
  const meta = SERVICE_META[o.type] ?? { art: "plus" as const, subtitle: "Paket" };
  return {
    id: o.id,
    kind: "SERVICE",
    title: o.title,
    subtitle: meta.subtitle,
    priceCents: o.priceAznCents,
    imageUrl: o.imageUrl,
    serviceType: o.type,
    art: meta.art,
  };
}

export function messageGift(text: string): DesignGift {
  return { id: "message", kind: "MESSAGE", title: "Sənə kiçik bir qeyd", subtitle: "Ürəkdən gələn sözlər", priceCents: 0, art: "letter", text };
}

/** Quote/checkout body-sindəki qutu forması (`parseAdventDraft`). */
export function toDraftBox(gift: DesignGift) {
  if (gift.kind === "GAME") return { kind: "GAME" as const, gameId: gift.id };
  if (gift.kind === "SERVICE") return { kind: "SERVICE" as const, serviceProductId: gift.id };
  return { kind: "MESSAGE" as const, text: gift.text ?? "" };
}

export type DesignDraft = {
  recipientName: string;
  senderName: string;
  title: string;
  message: string;
  startsAt: string;
  boxes: (DesignGift | null)[];
};

// v2: v1 nümunə (saxta) məhsulları saxlayırdı — onlar real id deyil, yenidən yüklənməsin.
export const DESIGN_STORAGE_KEY = "honsell.adventDesign.v2";

export function initialDesign(): DesignDraft {
  return { recipientName: "", senderName: "", title: "", message: "", startsAt: "", boxes: Array<null>(12).fill(null) };
}

function str(v: unknown, max = 300): string | null {
  return typeof v === "string" ? v.slice(0, max) : null;
}

function cents(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 10_000_000 ? v : null;
}

/** localStorage-dan bərpa. Qiymətlərə güvənilmir — quote onları yeniləyir; burada yalnız forma yoxlanır. */
function restoreGift(raw: unknown): DesignGift | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  if (b.kind === "MESSAGE") {
    const text = str(b.text, ADVENT_BOX_MESSAGE_MAX)?.trim();
    return text ? messageGift(text) : null;
  }
  const id = str(b.id, 64);
  const title = str(b.title, 200);
  const priceCents = cents(b.priceCents);
  if (!id || !title || priceCents == null) return null;
  const imageUrl = str(b.imageUrl, 1000);
  if (b.kind === "GAME") {
    return { id, kind: "GAME", title, subtitle: str(b.subtitle, 120) || "PlayStation oyunu", priceCents, listCents: cents(b.listCents) ?? undefined, imageUrl, art: "game" };
  }
  if (b.kind === "SERVICE") {
    const type = str(b.serviceType, 40) ?? "";
    return serviceGift({ id, type, title, imageUrl, priceAznCents: priceCents });
  }
  return null;
}

export function restoreDesign(raw: string): DesignDraft | null {
  try {
    const d = JSON.parse(raw) as DesignDraft;
    if (!d || !Array.isArray(d.boxes) || d.boxes.length < ADVENT_MIN_BOXES || d.boxes.length > ADVENT_MAX_BOXES) return null;
    if (![d.recipientName, d.senderName, d.title, d.message, d.startsAt].every((v) => typeof v === "string")) return null;
    const seen = new Set<string>();
    const boxes = d.boxes.map((box) => {
      const gift = restoreGift(box);
      if (gift?.kind === "GAME") {
        if (seen.has(gift.id)) return null;
        seen.add(gift.id);
      }
      return gift;
    });
    return {
      recipientName: d.recipientName.slice(0, ADVENT_RECIPIENT_NAME_MAX),
      senderName: d.senderName.slice(0, ADVENT_SENDER_NAME_MAX),
      title: d.title.slice(0, ADVENT_TITLE_MAX),
      message: d.message.slice(0, ADVENT_MESSAGE_MAX),
      startsAt: d.startsAt,
      boxes,
    };
  } catch {
    return null;
  }
}
