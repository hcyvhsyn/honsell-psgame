import { prisma } from "@/lib/prisma";
import { isAbunelikEnabled, isPhoneVerificationFresh } from "@/lib/abunelik/session";
import { fetchCrmNetflixCodes, fetchCrmSubscriptions, isCrmConfigured, type CrmSubscriptionItem } from "@/lib/crmRenewals";
import { serviceProductTitle } from "@/lib/serviceProductTitle";
import {
  EVENT_SHOW_DAYS,
  EXPIRING_WINDOW_DAYS,
  buildNotifications,
  countUnread,
  type NetflixCodeInput,
  type NotificationsResponse,
} from "@/lib/notifications/shared";

/**
 * Header 🔔 datası. CRM sorğuları proses keşindədir (bildiriş hər səhifədə və fonda sorğulanır):
 * abunəliklər 3 dəq., Netflix kodları 10 san. (yalnız aktiv Netflix otağı olana). CRM əlçatmazdırsa
 * həmin hissə boş gəlir — bildiriş paneli sınmır.
 */
type CacheEntry<T> = { at: number; value: T };
type Caches = { subs: Map<string, CacheEntry<CrmSubscriptionItem[]>>; codes: Map<string, CacheEntry<NetflixCodeInput[]>> };
const g = globalThis as unknown as { __notifCaches?: Caches };
const caches: Caches = (g.__notifCaches ??= { subs: new Map(), codes: new Map() });

const SUBS_TTL_MS = 3 * 60_000;
const SUBS_ERROR_TTL_MS = 30_000;
const CODES_TTL_MS = 10_000;
const DAY = 24 * 60 * 60 * 1000;

function prune<T>(m: Map<string, CacheEntry<T>>, ttl: number) {
  if (m.size < 2000) return;
  const now = Date.now();
  for (const [k, v] of m) if (now - v.at > ttl) m.delete(k);
}

async function cachedSubs(phone: string): Promise<CrmSubscriptionItem[]> {
  const hit = caches.subs.get(phone);
  if (hit && Date.now() - hit.at < SUBS_TTL_MS) return hit.value;
  try {
    const res = await fetchCrmSubscriptions(phone);
    caches.subs.set(phone, { at: Date.now(), value: res.items ?? [] });
    prune(caches.subs, SUBS_TTL_MS);
    return res.items ?? [];
  } catch (e) {
    console.error("[notifications] CRM abunəlikləri oxunmadı:", e instanceof Error ? e.message : e);
    const stale = hit?.value ?? [];
    // Xətada 30 san. sonra yenidən cəhd — köhnə dəyər varsa onu saxla.
    caches.subs.set(phone, { at: Date.now() - SUBS_TTL_MS + SUBS_ERROR_TTL_MS, value: stale });
    return stale;
  }
}

/** Müştəri kartda nəyisə dəyişdi (kabinet adı) → növbəti sorğu CRM-dən təzə oxusun. */
export function forgetNotificationSubs(phone: string) {
  caches.subs.delete(phone);
}

async function cachedCodes(phone: string): Promise<NetflixCodeInput[]> {
  const hit = caches.codes.get(phone);
  if (hit && Date.now() - hit.at < CODES_TTL_MS) return hit.value;
  try {
    const res = await fetchCrmNetflixCodes(phone);
    const codes = res.codes ?? [];
    caches.codes.set(phone, { at: Date.now(), value: codes });
    prune(caches.codes, CODES_TTL_MS);
    return codes;
  } catch (e) {
    console.error("[notifications] Netflix kodları oxunmadı:", e instanceof Error ? e.message : e);
    caches.codes.set(phone, { at: Date.now(), value: hit?.value ?? [] });
    return hit?.value ?? [];
  }
}

const isNetflixSlot = (i: CrmSubscriptionItem) =>
  i.ref.startsWith("slot:") && i.title.toLowerCase().includes("netflix") && i.status !== "EXPIRED";

export async function loadNotifications(user: {
  id: string;
  verifiedPhone: string | null;
  phoneVerifiedAt: Date | null;
  notificationsReadAt: Date | null;
}): Promise<NotificationsResponse> {
  const now = Date.now();
  const crmOn = isAbunelikEnabled() && isCrmConfigured();
  const verified = !!user.verifiedPhone && isPhoneVerificationFresh(user.phoneVerifiedAt);
  const phone = crmOn && verified ? user.verifiedPhone : null;

  const [crmItems, renewals, siteSubs] = await Promise.all([
    phone ? cachedSubs(phone) : Promise.resolve([] as CrmSubscriptionItem[]),
    prisma.crmRenewalOrder.findMany({
      where: {
        userId: user.id,
        status: { in: ["SUCCESS", "FAILED"] },
        updatedAt: { gte: new Date(now - EVENT_SHOW_DAYS * DAY) },
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: {
        id: true,
        ref: true,
        title: true,
        months: true,
        status: true,
        resultEndDate: true,
        refundStatus: true,
        completedAt: true,
        updatedAt: true,
      },
    }),
    prisma.subscription.findMany({
      where: {
        userId: user.id,
        status: "ACTIVE",
        expiresAt: { gt: new Date(now), lte: new Date(now + (EXPIRING_WINDOW_DAYS + 1) * DAY) },
      },
      take: 10,
      select: {
        id: true,
        expiresAt: true,
        autoRenew: true,
        serviceProduct: { select: { title: true, type: true, metadata: true } },
      },
    }),
  ]);

  const hasNetflix = crmItems.some(isNetflixSlot);
  const codes = phone && hasNetflix ? await cachedCodes(phone) : [];

  const items = buildNotifications({
    now,
    // CRM söndürülübsə nömrə təsdiqi xatırlatmasına ehtiyac yoxdur
    verified: !crmOn || verified,
    crmItems,
    codes,
    renewals,
    siteSubs: siteSubs.map((s) => ({
      id: s.id,
      title: serviceProductTitle(s.serviceProduct),
      expiresAt: s.expiresAt,
      autoRenew: s.autoRenew,
    })),
  });

  return {
    items,
    unread: countUnread(items, user.notificationsReadAt),
    hasNetflix,
    readAt: user.notificationsReadAt?.toISOString() ?? null,
  };
}
