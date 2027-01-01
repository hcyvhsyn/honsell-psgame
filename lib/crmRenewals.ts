import "server-only";
import { prisma } from "@/lib/prisma";
import { refundCrmRenewalToWallet } from "@/lib/crmRenewalRefund";
import type { OwnerSalePayload } from "@/lib/ownerSaleShared";

/**
 * /abunelik — CRM (crm.honsell.site) müştəri abunəlikləri və saytdan yeniləmə.
 *
 *   GET  {CRM}/api/partner/customer-subscriptions?phone=  → abunəliklər + hesab məlumatı + yeniləmə seçimləri
 *   POST {CRM}/api/partner/renewals/quote                 → ödənişdən ƏVVƏL qiymətin server tərəfdə təsdiqi
 *   POST {CRM}/api/partner/renewals                        → ödəniş təsdiqləndi, CRM uzatsın (idempotent)
 *   CRM → POST /api/partner/crm-renewals/complete           → async növlərin nəticəsi (vendor / admin)
 *   POST {CRM}/api/partner/renewal-intent                  → "Bitişdə nə edək?" seçimi (SLOT / FAMILY)
 *   POST {CRM}/api/partner/store-auto-renew                → balansdan avtomatik uzatma açıq/bağlı (CRM bitiş sualını atlayır)
 *   GET  {CRM}/api/partner/netflix-codes?phone=            → Netflix otağına son 15 dəq. gələn kodlar (NetflixCodesBox)
 *   POST {CRM}/api/partner/store-sales                     → sahibə alış bildirişi (WhatsApp, lib/ownerSale.ts)
 *   GET  {CRM}/api/partner/streaming-stock                 → streaming planlarının stoku = CRM boş slotları
 *
 * Env: CRM_API_URL, CRM_PARTNER_API_KEY (Netflix/Spotify ilə eyni). Qiymət YALNIZ CRM-dən gəlir — klientin
 * göndərdiyi məbləğə heç vaxt güvənilmir.
 */

const CRM_TIMEOUT_MS = 8000;
/** CRM cavabı mesaj gedəndən sonra verir, WhatsApp limitləri isə növbədəkiləri uzadır */
const STORE_SALE_TIMEOUT_MS = 75_000;

export type CrmRenewalOption = { months: number; priceAzn: number; newEndDate: string };
export type CrmSubscriptionItem = {
  ref: string;
  kind: "SLOT" | "FAMILY" | "SI" | "NI" | "PS" | "STREAMING" | "LINKEDIN";
  category: "streaming" | "music" | "ps" | "linkedin";
  title: string;
  subtitle: string | null;
  status: "ACTIVE" | "EXPIRING" | "EXPIRED" | "PENDING";
  endDate: string | null;
  daysLeft: number | null;
  credentials: { email?: string; password?: string; profile?: string; pin?: string; plan?: string } | null;
  /** Yalnız ortaq (slot) hesab: şifrənin son dəyişməsi + son 3 ayın dəyişiklikləri səbəbi ilə (köhnə CRM-də yoxdur). */
  passwordInfo?: { lastChangedAt: string | null; changes: { at: string; reason: string }[] } | null;
  /** CRM-də qeydə alınmış ödənişlər, yenidən köhnəyə (ən çox 12; köhnə CRM-də yoxdur). Saytdan edilənləri
   *  /api/abunelik/subscriptions kartdan tutulan məbləğlə əvəz edir (lib/abunelik/paymentHistory.ts). */
  payments?: { paidAt: string; amountAzn: number; months: number | null }[];
  renewal: { mode: "INSTANT" | "ASYNC" | "MANUAL"; options: CrmRenewalOption[] } | null;
  blockedReason: string | null;
  /** Yalnız SLOT/FAMILY, bitməmiş: CRM bitiş sualının cavabı (köhnə CRM-də yoxdur) — varsa kartda seçim göstərilir. */
  renewalPlan?: { answer: RenewalPlanAnswer | null; askedAt: string | null } | null;
  /** SLOT/FAMILY: slotda "Problem var" işarəsi (CRM `hasProblem`, köhnə CRM-də yoxdur) — kartda "yeni kabinet veriləcək". */
  problem?: { since: string | null } | null;
  /**
   * Netflix otağı: kod sayta avtomatik gəlirmi (CRM lib/netflix-codes/delivery.ts). "manual" — master hesabın poçtu
   * sistemə qoşulmayıb, kod bloku əvəzinə "adminə yaz" xəbərdarlığı. Yoxdursa (köhnə CRM) — "auto" kimi davran.
   */
  netflixCodes?: "auto" | "manual" | null;
  /**
   * Bitməmiş Netflix otağı (köhnə CRM-də yoxdur): kabinet adını saytdan düzəltmək olar. `unknown` — Netflix-in təsdiq
   * səhifəsində görünən, hesabın heç bir otağına uyğun gəlməyən ad (son 14 gün). `tvAuto` — hesabda avtomatik TV təsdiqi açıqdır.
   */
  profileName?: { unknown: { name: string; at: string } | null; tvAuto?: boolean } | null;
  /**
   * Hesab bağlanıb, istifadə olunmamış müddətin pulu balansa qaytarılır (CRM "Geri ödənişlər", köhnə CRM-də yoxdur).
   * `pending` — növbədədir (məbləğ təxminidir, CRM problem tarixini dəqiqləşdirə bilər); `credited` — balansa yazılıb.
   */
  refund?: { amountAzn: number; status: "pending" | "credited"; at: string | null } | null;
};
export type RenewalPlanAnswer = "continue" | "remind" | "stop";
/** Müştərinin bağlanan hesablar üzrə geri ödənişləri (CRM "Geri ödənişlər"; köhnə CRM-də yoxdur). */
export type CrmRefundEntry = { ref: string; title: string; amountAzn: number; status: "pending" | "credited"; at: string | null };
export type CrmSubscriptionsResponse = {
  refunds?: CrmRefundEntry[];
  phone9: string;
  customerName: string | null;
  firstName: string | null;
  items: CrmSubscriptionItem[];
};
export type CrmQuote = {
  ok: true;
  ref: string;
  kind: string;
  title: string;
  months: number;
  priceAzn: number;
  newEndDate: string;
  mode: string | null;
};

export class CrmRenewalError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

function crmConfig(): { base: string; key: string } | null {
  const base = (process.env.CRM_API_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.CRM_PARTNER_API_KEY || "").trim();
  return base && key ? { base, key } : null;
}

export function isCrmConfigured(): boolean {
  return crmConfig() != null;
}

async function crmFetch<T>(path: string, init?: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number }): Promise<T> {
  const cfg = crmConfig();
  if (!cfg) throw new CrmRenewalError("CRM inteqrasiyası qurulmayıb", 503);
  let res: Response;
  try {
    res = await fetch(`${cfg.base}${path}`, {
      method: init?.method ?? "GET",
      headers: { "x-api-key": cfg.key, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(init?.timeoutMs ?? CRM_TIMEOUT_MS),
    });
  } catch (e) {
    throw new CrmRenewalError(e instanceof Error ? `CRM-ə qoşulmaq olmadı: ${e.message}` : "Şəbəkə xətası", 502);
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (!res.ok) {
    throw new CrmRenewalError(data?.error || `CRM xətası (${res.status})`, res.status, data?.code);
  }
  if (data == null) throw new CrmRenewalError("CRM boş cavab qaytardı", 502);
  return data;
}

export function fetchCrmSubscriptions(phoneE164: string) {
  return crmFetch<CrmSubscriptionsResponse>(
    `/api/partner/customer-subscriptions?phone=${encodeURIComponent(phoneE164)}`,
  );
}

/** Netflix kodu — müştərinin aktiv Netflix otağının master hesabına son 15 dəqiqədə gələn kod (CRM lib/netflix-codes). */
export type CrmNetflixCode = {
  id: string;
  /** Kodun aid olduğu kartlar (`slot:<id>`) — ortaq hesabın bütün otaqları eyni kodu görür */
  refs: string[];
  code: string;
  kind: string;
  profileName: string | null;
  deviceName: string | null;
  receivedAt: string;
  expiresAt: string;
};

export function fetchCrmNetflixCodes(phoneE164: string) {
  return crmFetch<{ refs: string[]; codes: CrmNetflixCode[] }>(
    `/api/partner/netflix-codes?phone=${encodeURIComponent(phoneE164)}`,
  );
}

/**
 * Müştərinin müraciətləri (CRM `SupportTicket`, 2026-12): öz biletləri (aktiv + son 14 gündə həll olunan) və
 * otağı olan hesablardakı AKTİV hesab problemləri (`scope: "ACCOUNT"`, `refs` — kartların açarları).
 * Daxili qeyd / kart məlumatı / işçi adı gəlmir. Köhnə CRM-də endpoint yoxdur (404) — çağıran boş siyahı sayır.
 */
export type CrmSupportTicket = {
  code: string;
  scope: "CUSTOMER" | "ACCOUNT";
  platform: string;
  issue: string;
  stage: "RECEIVED" | "IN_PROGRESS" | "WAITING" | "RESOLVED";
  refs: string[];
  etaAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

export function fetchCrmSupportTickets(phoneE164: string) {
  return crmFetch<{ tickets: CrmSupportTicket[] }>(
    `/api/partner/support-tickets?phone=${encodeURIComponent(phoneE164)}`,
  );
}

/** Streaming stoku — CRM-dəki boş slotlar plan üzrə (lib/crmStreamingStock.ts); cavabda olmayan plan limitsizdir. */
export function fetchCrmStreamingStock() {
  return crmFetch<{ plans: Record<string, { group: string; free: number }>; groups: Record<string, number>; at: string }>(
    "/api/partner/streaming-stock",
  );
}

export function quoteCrmRenewal(input: { phone: string; ref: string; months: number }) {
  return crmFetch<CrmQuote>("/api/partner/renewals/quote", { method: "POST", body: input });
}

/** Netflix otağının kabinet (profil) adı — CRM `AccountSlot.name`-ə yazır; rədd səbəbi `CrmRenewalError.message` / `code`. */
export function setCrmProfileName(input: { phone: string; ref: string; name: string }) {
  return crmFetch<{ ok: true; name: string; changed: boolean }>("/api/partner/profile-name", { method: "POST", body: input });
}

/** "Bitişdə nə edək?" — CRM Kanban niyyətinə yazır (Netflix kabineti / Family). */
export function setCrmRenewalIntent(input: { phone: string; ref: string; answer: RenewalPlanAnswer }) {
  return crmFetch<{ ok: true; answer: RenewalPlanAnswer }>("/api/partner/renewal-intent", { method: "POST", body: input });
}

/**
 * Balansdan avtomatik uzatma açıldı / bağlandı → CRM bu abunəliyə "davam edəcəksiniz?" sualı göndərmir.
 * Heç vaxt throw etmir — CRM əlçatmaz olsa yalnız sual artıq gedə bilər (pul məsələsi deyil).
 */
export async function pushStoreAutoRenewFlag(input: { phone: string; ref: string; enabled: boolean }): Promise<void> {
  try {
    await crmFetch<{ ok: true }>("/api/partner/store-auto-renew", { method: "POST", body: input });
  } catch (e) {
    console.error("[crm] avtomatik uzatma bayrağı göndərilmədi", input.ref, e instanceof Error ? e.message : e);
  }
}

/** Alış bildirişi (fonda, `lib/ownerSale.ts` çağırır). Eyni `key` CRM-də ikinci mesaj yaratmır. Alınmasa throw edir. */
export function pushStoreSaleToCrm(payload: OwnerSalePayload) {
  return crmFetch<{ ok: true; duplicate: boolean }>("/api/partner/store-sales", {
    method: "POST",
    body: payload,
    timeoutMs: STORE_SALE_TIMEOUT_MS,
  });
}

export const CRM_RENEWAL_REF_PREFIX = "store:renewal:";
export const crmRenewalExternalRef = (paymentTxId: string) => `${CRM_RENEWAL_REF_PREFIX}${paymentTxId}`;

/** CRM statusu → mağaza statusu. */
export function storeStatusFromCrm(crmStatus: string): "SUCCESS" | "FAILED" | "PENDING" {
  if (crmStatus === "COMPLETED") return "SUCCESS";
  if (crmStatus === "FAILED") return "FAILED";
  return "PENDING";
}

/**
 * Ödənilmiş yeniləməni CRM-ə ötür. Heç vaxt throw etmir — xəta `crmSyncError`-a yazılır, admin
 * "CRM-ə yenidən göndər" ilə təkrarlayır (CRM eyni externalRef-i ikinci dəfə emal etmir).
 */
export async function pushCrmRenewalToCrm(orderId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const order = await prisma.crmRenewalOrder.findUnique({ where: { id: orderId } });
  if (!order) return { ok: false, error: "Sifariş tapılmadı" };
  if (order.status !== "PENDING") return { ok: true };
  try {
    const r = await crmFetch<{ ok: boolean; id: string; status: string; resultEndDate: string | null }>(
      "/api/partner/renewals",
      {
        method: "POST",
        body: {
          externalRef: order.externalRef,
          orderCode: order.orderCode,
          phone: order.phone,
          ref: order.ref,
          months: order.months,
          amountAzn: order.amountAznCents / 100,
          // CrmRenewalOrder ödəniş təsdiqlənən anda yaranır (finalizeCrmRenewalPayment / balansdan avtomatik uzatma)
          paidAt: order.createdAt.toISOString(),
          // EPOINT → CRM Epoint bank hesabına yazır; WALLET → bank sətri yoxdur (pul əvvəl balansa yüklənib)
          paymentSource: order.paymentSource,
        },
      },
    );
    const status = storeStatusFromCrm(r.status);
    const now = new Date();
    await prisma.crmRenewalOrder.updateMany({
      where: { id: order.id, status: "PENDING" },
      data: {
        crmStatus: r.status,
        crmOrderId: r.id,
        crmSyncedAt: now,
        crmSyncError: null,
        crmSyncAttemptAt: now,
        ...(r.resultEndDate ? { resultEndDate: new Date(r.resultEndDate) } : {}),
        ...(status !== "PENDING" ? { status, completedAt: now } : {}),
        ...(status === "FAILED" ? { failReason: "CRM uzada bilmədi — geri ödəniş lazımdır" } : {}),
      },
    });
    if (status === "FAILED") await autoRefundWalletOrder(order.id);
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await prisma.crmRenewalOrder.update({
      where: { id: order.id },
      data: { crmSyncError: error.slice(0, 500), crmSyncAttemptAt: new Date() },
    });
    return { ok: false, error };
  }
}

/**
 * Balansdan avtomatik uzatma uğursuz oldu → pul dərhal balansa qayıdır (kart ödənişi admin qərarı ilə qalır:
 * kartla ödəyən müştəri pulu karta istəyə bilər). CRM nəticəsi həm sinxron (`pushCrmRenewalToCrm`), həm
 * async (/api/partner/crm-renewals/complete) gələ bilər — hər ikisi bunu çağırır, qaytarma bir dəfədir.
 */
export async function autoRefundWalletOrder(orderId: string): Promise<void> {
  const order = await prisma.crmRenewalOrder.findUnique({
    where: { id: orderId },
    select: { paymentSource: true, status: true },
  });
  if (order?.paymentSource !== "WALLET" || order.status !== "FAILED") return;
  try {
    await refundCrmRenewalToWallet(orderId, "auto:wallet-renewal");
  } catch (e) {
    console.error("[crm-renewal] balansa avtomatik qaytarma", orderId, e);
  }
}
