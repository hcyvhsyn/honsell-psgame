import "server-only";
import { prisma } from "@/lib/prisma";
import {
  fetchEpointCardStatus,
  getEpointConfig,
  registerEpointCard,
  type EpointResultData,
} from "@/lib/epoint";
import { pushStoreAutoRenewFlag } from "@/lib/crmRenewals";
import {
  MAX_ACTIVE_CARDS,
  SAVED_CARD_CONSENT_VERSION,
  cardLabel,
  type SavedCardStatus,
  type SavedCardView,
} from "@/lib/savedCards/shared";

/**
 * Yadda saxlanmış kartlar (Epoint card-registration). Kart nömrəsi bizə HEÇ VAXT gəlmir — müştəri onu Epoint-in /
 * bankın səhifəsində yazır (3-D Secure), biz yalnız `card_id` + maska saxlayırıq.
 *
 * Açarlar env-də DEYİL, admin paneldədir (Admin → CRM yeniləmələri → "Kartla avtomatik uzatma"):
 * `Settings.savedCardsEnabled` (default söndürülü) və `Settings.savedCardsRecurring` (true → `recurring-pay`,
 * false → qeydiyyatda `recurring` göndərilmir, tutma `execute-pay` ilə). Lokal test: `EPOINT_MOCK=1` — Epoint-ə
 * getmir, kart dərhal aktiv olur (production-da işləmir).
 */
export function epointMock(): boolean {
  return process.env.EPOINT_MOCK === "1" && process.env.NODE_ENV !== "production";
}

export type SavedCardsConfig = { enabled: boolean; recurring: boolean };

// Tək `next start` prosesi — qısa yaddaş keşi; admin saxlayanda `invalidateSavedCardsConfig` sıfırlayır.
let configCache: { at: number; value: SavedCardsConfig } | null = null;
const CONFIG_TTL_MS = 30_000;

export async function getSavedCardsConfig(): Promise<SavedCardsConfig> {
  if (configCache && Date.now() - configCache.at < CONFIG_TTL_MS) return configCache.value;
  const row = await prisma.settings.findUnique({
    where: { id: "global" },
    select: { savedCardsEnabled: true, savedCardsRecurring: true },
  });
  const value = { enabled: row?.savedCardsEnabled ?? false, recurring: row?.savedCardsRecurring ?? true };
  configCache = { at: Date.now(), value };
  return value;
}

export function invalidateSavedCardsConfig() {
  configCache = null;
}

/** Müştəri üçün açıqdırmı: admin açıb + Epoint açarları var (və ya lokal mock). */
export async function savedCardsEnabled(): Promise<boolean> {
  const { enabled } = await getSavedCardsConfig();
  return enabled && (epointMock() || getEpointConfig() != null);
}

type CardRow = {
  id: string;
  status: string;
  mask: string | null;
  cardName: string | null;
  recurExp: Date | null;
};

export function toSavedCardView(c: CardRow): SavedCardView {
  return {
    id: c.id,
    label: cardLabel(c.mask),
    cardName: c.cardName,
    status: c.status as SavedCardStatus,
    recurExp: c.recurExp?.toISOString() ?? null,
  };
}

const PENDING_REFRESH_AFTER_MS = 5_000;
const PENDING_GIVE_UP_MS = 24 * 60 * 60 * 1000;

/** Ymd — bu gündən 1 il sonra (bir gün əvvəl — Epoint "1 ildən uzaq" sayıb öz dəyərini qoymasın). */
function recurExpYmd(now = new Date()): string {
  const d = new Date(now.getTime() + 364 * 24 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
}

function parseYmd(v: unknown): Date | null {
  const s = String(v ?? "").replace(/\D/g, "");
  if (s.length !== 8) return null;
  const d = new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T23:59:59Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Müştərinin kartları (silinmişlər yox). Bank səhifəsindən qayıdan PENDING kartın statusu Epoint-dən yoxlanılır. */
export async function listUserCards(userId: string): Promise<SavedCardView[]> {
  const cards = await prisma.savedCard.findMany({
    where: { userId, status: { in: ["PENDING", "ACTIVE", "DECLINED"] } },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const out: SavedCardView[] = [];
  for (const c of cards) {
    let row: CardRow = c;
    if (c.status === "PENDING") row = (await refreshPendingCard(c)) ?? c;
    if (row.status === "FAILED") continue;
    out.push(toSavedCardView(row));
  }
  return out;
}

async function refreshPendingCard(c: { id: string; status: string; epointCardId: string | null; createdAt: Date }): Promise<CardRow | null> {
  const age = Date.now() - c.createdAt.getTime();
  if (age > PENDING_GIVE_UP_MS || !c.epointCardId) {
    if (age > PENDING_GIVE_UP_MS) {
      return prisma.savedCard.update({ where: { id: c.id }, data: { status: "FAILED", lastError: "PENDING_TIMEOUT" } });
    }
    return null;
  }
  if (age < PENDING_REFRESH_AFTER_MS) return null;
  const config = getEpointConfig();
  if (!config) return null;
  const res = await fetchEpointCardStatus(c.epointCardId, config.publicKey, config.privateKey);
  if (!res.ok) return null;
  const status = String(res.body.status ?? "").toLowerCase();
  if (status === "active") {
    await prisma.savedCard.updateMany({
      where: { id: c.id, status: "PENDING" },
      data: {
        status: "ACTIVE",
        mask: typeof res.body.mask === "string" ? res.body.mask : undefined,
        cardName: typeof res.body.name === "string" ? res.body.name : undefined,
        recurExp: parseYmd(res.body.recur_exp) ?? undefined,
        lastError: null,
      },
    });
  } else if (["rejected", "expired", "session_expired"].includes(status)) {
    await prisma.savedCard.updateMany({ where: { id: c.id, status: "PENDING" }, data: { status: "FAILED", lastError: status } });
  }
  return prisma.savedCard.findUnique({ where: { id: c.id } });
}

export type StartRegistrationResult =
  | { ok: true; redirectUrl: string; cardId: string }
  | { ok: false; status: number; error: string };

/**
 * Kart əlavə et: razılıq qeydi ilə SavedCard (PENDING) → Epoint card-registration → bankın səhifəsi.
 * Nəticə `/result`-a (operation_code 001, order_id = SavedCard.id) və ya qayıdışda `listUserCards` yoxlamasına gəlir.
 */
export async function startCardRegistration(p: {
  userId: string;
  origin: string;
  returnRef: string | null;
  consentIp: string | null;
  consentUserAgent: string | null;
}): Promise<StartRegistrationResult> {
  const active = await prisma.savedCard.count({ where: { userId: p.userId, status: "ACTIVE" } });
  if (active >= MAX_ACTIVE_CARDS) {
    return { ok: false, status: 409, error: `Ən çox ${MAX_ACTIVE_CARDS} kart saxlamaq olar — əvvəlcə birini sil.` };
  }
  const card = await prisma.savedCard.create({
    data: {
      userId: p.userId,
      consentVersion: SAVED_CARD_CONSENT_VERSION,
      consentAt: new Date(),
      consentIp: p.consentIp,
      consentUserAgent: p.consentUserAgent?.slice(0, 300) ?? null,
    },
    select: { id: true },
  });
  const back = `${p.origin}/profile/abunelikler?kart=ok&c=${encodeURIComponent(card.id)}${
    p.returnRef ? `&uzat=${encodeURIComponent(p.returnRef)}` : ""
  }`;
  const backErr = `${p.origin}/profile/abunelikler?kart=xeta${p.returnRef ? `&uzat=${encodeURIComponent(p.returnRef)}` : ""}`;

  if (epointMock()) {
    await prisma.savedCard.update({
      where: { id: card.id },
      data: { status: "ACTIVE", epointCardId: `mock-${card.id}`, mask: "416973******0000", cardName: "Test kart" },
    });
    return { ok: true, redirectUrl: back, cardId: card.id };
  }

  const config = getEpointConfig();
  if (!config) {
    await prisma.savedCard.update({ where: { id: card.id }, data: { status: "FAILED", lastError: "EPOINT_NOT_CONFIGURED" } });
    return { ok: false, status: 503, error: "Kart əlavə etmək müvəqqəti mümkün deyil." };
  }
  const { recurring } = await getSavedCardsConfig();
  const res = await registerEpointCard(
    {
      public_key: config.publicKey,
      language: "az",
      order_id: card.id,
      refund: 0,
      description: "Honsell — abunəliyin avtomatik uzadılması üçün kart",
      success_redirect_url: back,
      error_redirect_url: backErr,
      ...(recurring ? { recurring: "unscheduled" as const, recur_exp: recurExpYmd() } : {}),
    },
    config.privateKey,
  );
  const body = res.ok ? res.body : null;
  const redirectUrl = typeof body?.redirect_url === "string" ? body.redirect_url : "";
  const epointCardId = typeof body?.card_id === "string" ? body.card_id : null;
  if (!body || String(body.status ?? "").toLowerCase() !== "success" || !redirectUrl) {
    const message = body ? String(body.message ?? "") : res.ok ? "" : res.error;
    await prisma.savedCard.update({ where: { id: card.id }, data: { status: "FAILED", lastError: message.slice(0, 300) || "REGISTRATION_FAILED" } });
    console.error("[saved-card] card-registration", { cardId: card.id, message });
    return { ok: false, status: 502, error: "Bank səhifəsi açılmadı. Bir az sonra yenidən cəhd et." };
  }
  // Təkrar ödəniş razılığının bitməsi (get-status-card daha dəqiq dəyər gətirsə onu yazır).
  await prisma.savedCard.update({
    where: { id: card.id },
    data: { epointCardId, recurExp: recurring ? parseYmd(recurExpYmd()) : null },
  });
  return { ok: true, redirectUrl, cardId: card.id };
}

/**
 * `/result` callback-i — kart qeydiyyatının nəticəsi (operation_code 001). İmza `/result`-da yoxlanılıb.
 * `order_id` SavedCard deyilsə `false` qaytarır (adi ödəniş axını davam edir).
 */
export async function applyCardRegistrationResult(orderId: string, payload: EpointResultData): Promise<{ handled: boolean; status?: string }> {
  const card = await prisma.savedCard.findUnique({ where: { id: orderId }, select: { id: true, status: true } });
  if (!card) return { handled: false };
  if (card.status !== "PENDING") return { handled: true, status: `ALREADY_${card.status}` };
  const success = String(payload.status ?? "").toLowerCase() === "success";
  await prisma.savedCard.updateMany({
    where: { id: card.id, status: "PENDING" },
    data: success
      ? {
          status: "ACTIVE",
          mask: typeof payload.card_mask === "string" ? payload.card_mask : undefined,
          cardName: typeof payload.card_name === "string" ? payload.card_name : undefined,
          lastError: null,
        }
      : { status: "FAILED", lastError: String(payload.message ?? payload.code ?? "FAILED").slice(0, 300) },
  });
  return { handled: true, status: success ? "ACTIVE" : "FAILED" };
}

/**
 * Kart artıq işlədilə bilməz (müştəri sildi / bank qəti rədd etdi): həmin kartla açıq avtomatik uzatmalar
 * söndürülür və CRM-ə bildirilir — CRM yenidən adi bitiş sualı / xəbərdarlıq göndərə bilsin.
 */
export async function retireCard(cardId: string, status: "REMOVED" | "DECLINED", reason: string | null) {
  await prisma.savedCard.update({
    where: { id: cardId },
    data: { status, lastError: reason, ...(status === "REMOVED" ? { removedAt: new Date() } : {}) },
  });
  const rows = await prisma.crmAutoRenew.findMany({
    where: { savedCardId: cardId, fundingSource: "CARD", enabled: true },
    select: { id: true, phone: true, ref: true },
  });
  for (const r of rows) {
    await prisma.crmAutoRenew.update({
      where: { id: r.id },
      data: { enabled: false, lastError: status === "REMOVED" ? "CARD" : "CARD_DECLINED" },
    });
    await pushStoreAutoRenewFlag({ phone: r.phone, ref: r.ref, enabled: false });
  }
  return rows.length;
}

export async function removeSavedCard(userId: string, cardId: string): Promise<{ ok: boolean; disabled: number }> {
  const card = await prisma.savedCard.findFirst({ where: { id: cardId, userId, status: { not: "REMOVED" } }, select: { id: true } });
  if (!card) return { ok: false, disabled: 0 };
  const disabled = await retireCard(card.id, "REMOVED", null);
  return { ok: true, disabled };
}
