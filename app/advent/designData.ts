import {
  ADVENT_MAX_BOXES, ADVENT_MIN_BOXES, ADVENT_BOX_MESSAGE_MAX,
  ADVENT_RECIPIENT_NAME_MAX, ADVENT_SENDER_NAME_MAX, ADVENT_TITLE_MAX, ADVENT_MESSAGE_MAX,
} from "@/lib/adventShared";
import { displayGameTitle } from "@/lib/gameTitle";
import { serviceProductTitle } from "@/lib/serviceProductTitle";

// Design fixtures only. Never submit these identifiers or prices to checkout.
export type DesignGift = {
  id: string;
  kind: "GAME" | "SERVICE" | "MESSAGE";
  title: string;
  subtitle: string;
  priceCents: number;
  listCents?: number;
  art: "astro" | "duo" | "racing" | "plus" | "spotify" | "netflix" | "wallet" | "ea" | "letter";
  text?: string;
  priceWarning?: boolean;
};

export const DESIGN_GAMES: DesignGift[] = [
  { id: "demo-astro", kind: "GAME", title: displayGameTitle("ASTRO BOT"), subtitle: "PS5 · Macəra", priceCents: 5990, listCents: 7990, art: "astro", priceWarning: true },
  { id: "demo-duo", kind: "GAME", title: displayGameTitle("It Takes Two PS4™ ve PS5™"), subtitle: "PS4 / PS5 · Birlikdə oyna", priceCents: 2990, listCents: 4490, art: "duo" },
  { id: "demo-racing", kind: "GAME", title: displayGameTitle("Gran Turismo 7"), subtitle: "PS4 / PS5 · Yarış", priceCents: 6990, art: "racing" },
];

export const DESIGN_SERVICES: DesignGift[] = [
  { id: "demo-plus", kind: "SERVICE", title: serviceProductTitle({ title: "PS Plus Essential", type: "PS_PLUS" }), subtitle: "PlayStation · 1 ay", priceCents: 1490, art: "plus" },
  { id: "demo-ea", kind: "SERVICE", title: serviceProductTitle({ title: "EA Play", type: "EA_PLAY" }), subtitle: "PlayStation · 1 ay", priceCents: 790, art: "ea" },
  { id: "demo-wallet", kind: "SERVICE", title: serviceProductTitle({ title: "250 TRY balans", type: "TRY_BALANCE" }), subtitle: "PlayStation · Hədiyyə kartı", priceCents: 1290, art: "wallet" },
  { id: "demo-spotify", kind: "SERVICE", title: serviceProductTitle({ title: "Spotify Premium", type: "PLATFORM" }), subtitle: "Musiqi · 1 ay", priceCents: 690, art: "spotify" },
  { id: "demo-netflix", kind: "SERVICE", title: serviceProductTitle({ title: "Netflix Standart", type: "STREAMING" }), subtitle: "Film və serial · 1 ay", priceCents: 990, art: "netflix" },
];

export function messageGift(text: string): DesignGift {
  return { id: "demo-message", kind: "MESSAGE", title: "Sənə kiçik bir qeyd", subtitle: "Ürəkdən gələn sözlər", priceCents: 0, art: "letter", text };
}

export type DesignDraft = {
  recipientName: string;
  senderName: string;
  title: string;
  message: string;
  startsAt: string;
  boxes: (DesignGift | null)[];
};

export const DESIGN_STORAGE_KEY = "honsell.adventDesign.v1";

export function initialDesign(): DesignDraft {
  return {
    recipientName: "Aylin",
    senderName: "Murad",
    title: "",
    message: "Hər qutuda üzündə bir təbəssüm yaratmaq istədim. Bu kiçik sürprizlərin hər biri sənin üçün. ♡",
    startsAt: "",
    boxes: [DESIGN_GAMES[0], messageGift("Ən sevdiyim oyun yoldaşı sənsən. Birlikdə daha çox macəraya! ♡"), DESIGN_SERVICES[0], DESIGN_GAMES[1], DESIGN_SERVICES[3], ...Array<null>(7).fill(null)],
  };
}

export function restoreDesign(raw: string): DesignDraft | null {
  try {
    const d = JSON.parse(raw) as DesignDraft;
    if (!d || !Array.isArray(d.boxes) || d.boxes.length < ADVENT_MIN_BOXES || d.boxes.length > ADVENT_MAX_BOXES) return null;
    if (![d.recipientName, d.senderName, d.title, d.message, d.startsAt].every((v) => typeof v === "string")) return null;
    // Rehydrate known fixtures rather than trusting localStorage prices or shapes.
    const catalog = [...DESIGN_GAMES, ...DESIGN_SERVICES];
    const boxes = d.boxes.map((box) => {
      if (!box) return null;
      if (box.kind === "MESSAGE" && typeof box.text === "string") return messageGift(box.text.slice(0, ADVENT_BOX_MESSAGE_MAX));
      return catalog.find((gift) => gift.id === box.id) ?? null;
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
