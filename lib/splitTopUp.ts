import "server-only";
import { prisma } from "@/lib/prisma";
import { createEpointCheckout, getEpointConfig } from "@/lib/epoint";
import { CrmRenewalError, pushCrmRenewalToCrm, quoteCrmRenewal } from "@/lib/crmRenewals";
import { chargeWalletForCrmRenewal } from "@/lib/abunelik/walletRenewal";
import { notifyOwnerRenewal } from "@/lib/ownerSale";

/**
 * Balans + kart (2026-12-23, lib/splitPayment.ts): kartla YALNIZ çatmayan hissə — o, müştərinin balansına yüklənir
 * (adi `DEPOSIT`, haqqsız, `/result` balansı artırır), sonra ödəniş balansdan tamamlanır:
 *   - CRM abunəlik uzatması (`purpose.kind = "crm-renewal"`) — SERVERDƏ, `runDepositPurpose` (ödəniş uğurlu olan kimi
 *     `/result` / admin reconcile / status sorğusu çağırır; idempotentdir — deposit sətri `FOR UPDATE` + `purposeState`);
 *   - səbət (`"cart"`) — brauzer `/cart?balans=<id>`-ə qayıdır və balansdan ödəməni özü tamamlayır (səbət brauzerdədir).
 * Nəsə alınmasa (qiymət dəyişib, arada uzadılıb, balans xərclənib) pul balansda QALIR — itmir, müştəri balansdan ödəyir.
 */

export type DepositPurpose =
  | { kind: "crm-renewal"; ref: string; months: number; expectedPriceAzn: number; phoneE164: string; title: string }
  | { kind: "cart" };

export type PurposeState = "RUNNING" | "DONE" | "FAILED";

type SplitMeta = {
  gateway: "epoint";
  flow: "wallet-deposit";
  channel: "split";
  createdAt: string;
  purpose: DepositPurpose;
  /** Ödənişin ümumi məbləği və balansdan gedən hissə (göstərmək / audit üçün) */
  split: { payableCents: number; fromBalanceCents: number; topUpCents: number };
  purposeState?: PurposeState;
  purposeAt?: string;
  purposeResult?: { orderId?: string; code?: string; error?: string };
  epoint?: Record<string, unknown>;
  [k: string]: unknown;
};

function parseMeta(value: string | null): SplitMeta | null {
  if (!value) return null;
  try {
    const m = JSON.parse(value) as SplitMeta;
    return m && m.channel === "split" && m.purpose && typeof m.purpose === "object" ? m : null;
  } catch {
    return null;
  }
}

/** Lokal test: Epoint-ə getmədən (nəticə `scripts/epointSimulateResult.ts` ilə). Production-da işləmir. */
function epointMock(): boolean {
  return process.env.EPOINT_MOCK === "1" && process.env.NODE_ENV !== "production";
}

/**
 * Kartla çatmayan hissə üçün balans artırma (DEPOSIT, PENDING) + Epoint səhifəsi. `successPath` / `errorPath` —
 * `{id}` deposit id-si ilə əvəz olunur.
 */
export async function createSplitTopUp(input: {
  userId: string;
  topUpCents: number;
  payableCents: number;
  fromBalanceCents: number;
  purpose: DepositPurpose;
  origin: string;
  successPath: string;
  errorPath: string;
  description: string;
}): Promise<{ ok: true; depositId: string; redirectUrl: string } | { ok: false; error: string; status: number }> {
  const config = getEpointConfig();
  if (!config && !epointMock()) return { ok: false, error: "Kartla ödəniş müvəqqəti əlçatmazdır.", status: 503 };

  const meta: SplitMeta = {
    gateway: "epoint",
    flow: "wallet-deposit",
    channel: "split",
    createdAt: new Date().toISOString(),
    purpose: input.purpose,
    split: { payableCents: input.payableCents, fromBalanceCents: input.fromBalanceCents, topUpCents: input.topUpCents },
  };
  const tx = await prisma.transaction.create({
    data: { userId: input.userId, type: "DEPOSIT", status: "PENDING", amountAznCents: input.topUpCents, metadata: JSON.stringify(meta) },
    select: { id: true },
  });
  const fill = (p: string) => `${input.origin}${p.replace("{id}", encodeURIComponent(tx.id))}`;
  const successUrl = fill(input.successPath);
  const errorUrl = fill(input.errorPath);

  if (epointMock()) return { ok: true, depositId: tx.id, redirectUrl: successUrl };

  const fail = async (extra: Record<string, unknown>) => {
    await prisma.transaction.update({ where: { id: tx.id }, data: { status: "FAILED", metadata: JSON.stringify({ ...meta, ...extra }) } });
  };
  let checkout;
  try {
    checkout = await createEpointCheckout(
      {
        public_key: config!.publicKey,
        amount: Number((input.topUpCents / 100).toFixed(2)),
        currency: "AZN",
        language: "az",
        order_id: tx.id,
        description: input.description,
        success_redirect_url: successUrl,
        error_redirect_url: errorUrl,
        result_url: `${input.origin}/result`,
      },
      config!.privateKey,
    );
  } catch (err) {
    await fail({ error: err instanceof Error ? err.message : "Epoint sorğusu alınmadı." });
    return { ok: false, error: "Ödəniş səhifəsi açılmadı. Yenidən cəhd et.", status: 502 };
  }
  const ok =
    String(checkout.status ?? "").toLowerCase() === "success" && typeof checkout.redirect_url === "string" && checkout.redirect_url.length > 0;
  if (!ok) {
    await fail({ epoint: checkout as unknown as Record<string, unknown> });
    return { ok: false, error: checkout.message ?? "Ödəniş səhifəsi açılmadı.", status: 502 };
  }
  // Metadata-nı ÜSTÜNƏ yazma — `purpose` / `split` qalmalıdır
  await prisma.transaction.update({
    where: { id: tx.id },
    data: { metadata: JSON.stringify({ ...meta, epoint: { transaction: checkout.transaction ?? null, status: checkout.status ?? null } }) },
  });
  return { ok: true, depositId: tx.id, redirectUrl: checkout.redirect_url as string };
}

async function writeState(depositId: string, state: PurposeState, result?: SplitMeta["purposeResult"]) {
  await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${depositId} FOR UPDATE`;
    const d = await db.transaction.findUnique({ where: { id: depositId }, select: { metadata: true } });
    const meta = parseMeta(d?.metadata ?? null);
    if (!meta) return;
    await db.transaction.update({
      where: { id: depositId },
      data: { metadata: JSON.stringify({ ...meta, purposeState: state, purposeAt: new Date().toISOString(), purposeResult: result }) },
    });
  });
}

/**
 * Uğurlu deposit-dən sonra məqsədi tamamlayır (yalnız `crm-renewal`; səbəti brauzer edir). Bir dəfə işləyir — sonrakı
 * çağırışlar heç nə etmir. Heç vaxt throw etmir.
 */
export async function runDepositPurpose(depositId: string): Promise<void> {
  try {
    const claim = await prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${depositId} FOR UPDATE`;
      const d = await db.transaction.findUnique({
        where: { id: depositId },
        select: { userId: true, type: true, status: true, createdAt: true, metadata: true },
      });
      const meta = parseMeta(d?.metadata ?? null);
      if (!d || !meta || d.type !== "DEPOSIT" || d.status !== "SUCCESS") return null;
      if (meta.purpose.kind !== "crm-renewal" || meta.purposeState) return null;
      await db.transaction.update({
        where: { id: depositId },
        data: { metadata: JSON.stringify({ ...meta, purposeState: "RUNNING", purposeAt: new Date().toISOString() }) },
      });
      return { userId: d.userId, createdAt: d.createdAt, purpose: meta.purpose };
    });
    if (!claim || claim.purpose.kind !== "crm-renewal") return;
    const p = claim.purpose;

    // Ödəniş gedənə qədər başqa yolla uzadılıbsa (ikinci tab, avtomatik uzatma) — ikinci dəfə uzatma, pul balansda qalır
    const since = await prisma.crmRenewalOrder.findFirst({
      where: { phone: p.phoneE164, ref: p.ref, status: { in: ["PENDING", "SUCCESS"] }, createdAt: { gte: claim.createdAt } },
      select: { id: true },
    });
    if (since) return writeState(depositId, "FAILED", { code: "ALREADY_RENEWED", error: "Bu abunəlik arada artıq uzadılıb." });

    let quote;
    try {
      quote = await quoteCrmRenewal({ phone: p.phoneE164, ref: p.ref, months: p.months });
    } catch (e) {
      const code = e instanceof CrmRenewalError ? e.code || "NOT_RENEWABLE" : "CRM";
      return writeState(depositId, "FAILED", { code, error: e instanceof Error ? e.message : String(e) });
    }
    if (Math.abs(quote.priceAzn - p.expectedPriceAzn) > 0.009) {
      return writeState(depositId, "FAILED", { code: "PRICE_CHANGED", error: `Qiymət dəyişib: ${quote.priceAzn.toFixed(2)} ₼` });
    }
    const r = await chargeWalletForCrmRenewal({ userId: claim.userId, phone: p.phoneE164, ref: p.ref, quote });
    if (!r.ok) return writeState(depositId, "FAILED", { code: r.reason });
    await writeState(depositId, "DONE", { orderId: r.orderId });
    const pushed = await pushCrmRenewalToCrm(r.orderId);
    if (!pushed.ok) console.error("[split-topup] CRM-ə ötürmə", r.orderId, pushed.error);
    notifyOwnerRenewal(r.orderId);
  } catch (e) {
    console.error("[split-topup] məqsəd", depositId, e);
  }
}

/** `/result` və admin reconcile: deposit SUCCESS olandan sonra (metadata-da məqsəd varsa) fonda. */
export function kickDepositPurpose(depositId: string, metadata: string | null): void {
  const meta = parseMeta(metadata);
  if (meta?.purpose.kind !== "crm-renewal") return;
  void runDepositPurpose(depositId);
}

export type TopUpStatus = {
  status: string;
  amountCents: number;
  purpose: DepositPurpose["kind"] | null;
  purposeState: PurposeState | null;
  purposeCode: string | null;
  order: { status: string; title: string; resultEndDate: string | null; chargedCents: number } | null;
};

/** Brauzer üçün (öz deposit-i): deposit + məqsədin vəziyyəti. Ödəniş uğurlu, məqsəd hələ başlamayıbsa (restart) başladır. */
export async function loadTopUpStatus(depositId: string, userId: string): Promise<TopUpStatus | null> {
  let d = await prisma.transaction.findFirst({
    where: { id: depositId, userId, type: "DEPOSIT" },
    select: { status: true, amountAznCents: true, metadata: true },
  });
  if (!d) return null;
  let meta = parseMeta(d.metadata);
  if (d.status === "SUCCESS" && meta?.purpose.kind === "crm-renewal" && !meta.purposeState) {
    await runDepositPurpose(depositId);
    d = (await prisma.transaction.findUnique({ where: { id: depositId }, select: { status: true, amountAznCents: true, metadata: true } }))!;
    meta = parseMeta(d.metadata);
  }
  const orderId = meta?.purposeResult?.orderId;
  const order = orderId
    ? await prisma.crmRenewalOrder.findUnique({
        where: { id: orderId },
        select: { status: true, title: true, resultEndDate: true, chargedAznCents: true },
      })
    : null;
  return {
    status: d.status,
    amountCents: d.amountAznCents,
    purpose: meta?.purpose.kind ?? null,
    purposeState: meta?.purposeState ?? null,
    purposeCode: meta?.purposeResult?.code ?? null,
    order: order
      ? { status: order.status, title: order.title, resultEndDate: order.resultEndDate?.toISOString() ?? null, chargedCents: order.chargedAznCents }
      : null,
  };
}
