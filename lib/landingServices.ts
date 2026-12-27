// Abunəlik paketlərinin tipləri — ana səhifə (`app/page.tsx`) və `/admin/subscription-packages` ortaq işlədir.
// Paketi ana səhifədən çıxarmaq = satışdan çıxarmaq (`isActive=false`); ayrıca "gizlət" bayrağı yoxdur (2026-12).

export const LANDING_SERVICE_TYPES = [
  "PS_PLUS",
  "EA_PLAY",
  "STREAMING",
  "PLATFORM",
  "PUBG_UC",
  "POINT_BLANK_TG",
] as const;

export type LandingServiceType = (typeof LANDING_SERVICE_TYPES)[number];

export const LANDING_SERVICE_ORDER = new Map<string, number>(
  LANDING_SERVICE_TYPES.map((type, index) => [type, index]),
);

/** Admin UI-da göstərilən qısa tip etiketləri. */
export const LANDING_SERVICE_TYPE_LABELS: Record<string, string> = {
  PS_PLUS: "PS Plus",
  EA_PLAY: "EA Play",
  STREAMING: "Streaming",
  PLATFORM: "Platforma",
  PUBG_UC: "PUBG UC",
  POINT_BLANK_TG: "Point Blank TG",
};
