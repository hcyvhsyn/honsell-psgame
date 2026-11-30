import { createHash, randomBytes, timingSafeEqual } from "crypto";

export type EpointResultData = Record<string, unknown>;

export type EpointLanguage = "az" | "en" | "ru";

export type EpointPaymentRequest = {
  public_key: string;
  amount: number;
  currency: "AZN";
  language: EpointLanguage;
  order_id: string;
  description?: string;
  success_redirect_url?: string;
  error_redirect_url?: string;
  result_url?: string;
};

export type EpointCheckoutResponse = {
  status?: string;
  transaction?: string;
  redirect_url?: string;
  message?: string;
  code?: string;
  [key: string]: unknown;
};

const EPOINT_REQUEST_URL = "https://epoint.az/api/1/request";
const EPOINT_GET_STATUS_URL = "https://epoint.az/api/1/get-status";
const EPOINT_WIDGET_URL = "https://epoint.az/api/1/token/widget";
const EPOINT_GET_INSTALLMENTS_URL = "https://epoint.az/api/1/get-installment-request";
const EPOINT_INSTALLMENT_URL = "https://epoint.az/api/1/installment-request";

export type EpointInstallmentRequest = {
  public_key: string;
  amount: number;
  currency: "AZN";
  language: EpointLanguage;
  order_id: string;
  /** `get-installment-request` cavabındakı `installment_card_id`. */
  installment_card_id: string;
  installment_month: number;
  description?: string;
  success_redirect_url?: string;
  error_redirect_url?: string;
};

// Epoint widget endpoint (POST /api/1/token/widget) cəmi 4 sahə qəbul edir.
// Success/error/result URL-ləri merchant səviyyəsində Epoint personal cabinet-də
// konfiqurasiya olunur — sorğuya əlavə edilmir.
export type EpointWidgetRequest = {
  public_key: string;
  amount: number;
  order_id: string;
  description: string;
};

export type EpointWidgetResponse = {
  status?: string;
  widget_url?: string;
  message?: string;
  code?: string;
  [key: string]: unknown;
};

export function createEpointSignature(data: string, privateKey: string) {
  return createHash("sha1")
    .update(`${privateKey}${data}${privateKey}`)
    .digest("base64");
}

export function verifyEpointSignature(
  data: string,
  signature: string,
  privateKey: string,
) {
  const expected = Buffer.from(createEpointSignature(data, privateKey));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function decodeEpointData(data: string): EpointResultData {
  const raw = Buffer.from(data, "base64").toString("utf8");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  return parsed as EpointResultData;
}

export function encodeEpointData(payload: Record<string, unknown>) {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
}

export function createSignedEpointPayload(
  payload: Record<string, unknown>,
  privateKey: string,
) {
  const data = encodeEpointData(payload);
  return {
    data,
    signature: createEpointSignature(data, privateKey),
  };
}

export function getEpointConfig() {
  const publicKey = process.env.EPOINT_PUBLIC_KEY?.trim();
  const privateKey = process.env.EPOINT_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey };
}

export async function createEpointCheckout(
  payload: EpointPaymentRequest,
  privateKey: string,
): Promise<EpointCheckoutResponse> {
  const signed = createSignedEpointPayload(payload, privateKey);
  const response = await fetch(EPOINT_REQUEST_URL, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(signed),
    cache: "no-store",
  });

  const text = await response.text();
  let parsed: EpointCheckoutResponse;

  try {
    parsed = JSON.parse(text) as EpointCheckoutResponse;
  } catch {
    parsed = {
      status: "error",
      message: text || `Epoint HTTP ${response.status}`,
    };
  }

  if (!response.ok) {
    return {
      ...parsed,
      status: parsed.status ?? "error",
      message: parsed.message ?? `Epoint HTTP ${response.status}`,
    };
  }

  return parsed;
}

export async function createEpointWidget(
  payload: EpointWidgetRequest,
  privateKey: string,
): Promise<EpointWidgetResponse> {
  const signed = createSignedEpointPayload(payload, privateKey);
  const response = await fetch(EPOINT_WIDGET_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(signed),
    cache: "no-store",
  });

  const text = await response.text();
  let parsed: EpointWidgetResponse;

  try {
    parsed = JSON.parse(text) as EpointWidgetResponse;
  } catch {
    parsed = {
      status: "error",
      message: text || `Epoint HTTP ${response.status}`,
    };
  }

  if (!response.ok) {
    return {
      ...parsed,
      status: parsed.status ?? "error",
      message: parsed.message ?? `Epoint HTTP ${response.status}`,
    };
  }

  return parsed;
}

export async function fetchEpointStatus(
  transactionId: string,
  publicKey: string,
  privateKey: string,
): Promise<EpointResultData & { _raw: string; _signedData: string; _signature: string }> {
  const payload = {
    public_key: publicKey,
    language: "az" as const,
    transaction: transactionId,
  };
  const signed = createSignedEpointPayload(payload, privateKey);
  const response = await fetch(EPOINT_GET_STATUS_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(signed),
    cache: "no-store",
  });
  const text = await response.text();
  let parsed: EpointResultData = {};
  try {
    parsed = JSON.parse(text) as EpointResultData;
  } catch {
    parsed = { status: "error", message: text };
  }
  return { ...parsed, _raw: text, _signedData: signed.data, _signature: signed.signature };
}

/**
 * Taksit kartları və ay seçimləri. Real cavab (2026-10) indekslə açarlanmış
 * obyektdir: `{"1": { name, installment_card_id, installment_months }, "trace_id"}` —
 * parse `parseInstallmentCards`-dədir.
 * Sənəd `order_id`-ni məcburi sayır, ona görə hər sorğuya birdəfəlik id verilir.
 */
export async function fetchEpointInstallmentOptions(
  params: { publicKey: string; privateKey: string; amountAzn?: number },
): Promise<{ ok: true; rows: unknown } | { ok: false; message: string }> {
  const payload: Record<string, unknown> = {
    public_key: params.publicKey,
    currency: "AZN",
    language: "az",
    order_id: `inst-opts-${randomBytes(6).toString("hex")}`,
  };
  if (params.amountAzn != null) payload.amount = Number(params.amountAzn.toFixed(2));

  const signed = createSignedEpointPayload(payload, params.privateKey);
  const response = await fetch(EPOINT_GET_INSTALLMENTS_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(signed),
    cache: "no-store",
  });
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, message: text || `Epoint HTTP ${response.status}` };
  }
  const failed =
    !parsed ||
    typeof parsed !== "object" ||
    String((parsed as Record<string, unknown>).status ?? "").toLowerCase() === "error";
  if (!response.ok || failed) {
    const message =
      parsed && typeof parsed === "object" && "message" in parsed
        ? String((parsed as { message: unknown }).message)
        : `Epoint HTTP ${response.status}`;
    return { ok: false, message };
  }
  return { ok: true, rows: parsed };
}

/** Taksit ödənişi — cavab `createEpointCheckout` ilə eyni formadadır (`redirect_url`, `transaction`). */
export async function createEpointInstallment(
  payload: EpointInstallmentRequest,
  privateKey: string,
): Promise<EpointCheckoutResponse> {
  const signed = createSignedEpointPayload(payload, privateKey);
  const response = await fetch(EPOINT_INSTALLMENT_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(signed),
    cache: "no-store",
  });

  const text = await response.text();
  let parsed: EpointCheckoutResponse;
  try {
    parsed = JSON.parse(text) as EpointCheckoutResponse;
  } catch {
    parsed = { status: "error", message: text || `Epoint HTTP ${response.status}` };
  }

  if (!response.ok) {
    return {
      ...parsed,
      status: parsed.status ?? "error",
      message: parsed.message ?? `Epoint HTTP ${response.status}`,
    };
  }
  return parsed;
}

export function epointResultIsSuccess(payload: EpointResultData) {
  const status = String(payload.status ?? "").toLowerCase();
  const code = String(payload.code ?? "").toLowerCase();
  return status === "success" || code === "success" || code === "000";
}

export function readEpointOrderId(payload: EpointResultData) {
  const value = payload.order_id ?? payload.orderId ?? payload.order;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function readEpointAmountCents(payload: EpointResultData) {
  const raw = payload.amount;
  const amount = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

// ── Yadda saxlanmış kart (Profil → Abunəliklərim → kartla avtomatik uzatma, lib/savedCards/) ──────────────────

const EPOINT_CARD_REGISTRATION_URL = "https://epoint.az/api/1/card-registration";
const EPOINT_CARD_STATUS_URL = "https://epoint.az/api/1/get-status-card";
const EPOINT_RECURRING_PAY_URL = "https://epoint.az/api/1/recurring-pay";
const EPOINT_EXECUTE_PAY_URL = "https://epoint.az/api/1/execute-pay";

/**
 * Nəticəsi bilinən cavab (`ok: true` — Epoint cavab verdi, `body` onun JSON-u) və ya nəqliyyat xətası
 * (`ok: false` — şəbəkə / 5xx / JSON deyil). Kartdan ödənişdə bu fərq VACİBDİR: nəqliyyat xətasında pulun
 * tutulub-tutulmadığı bilinmir, ona görə təkrar cəhd edilmir (ikiqat tutma riski).
 */
export type EpointPostResult =
  | { ok: true; httpStatus: number; body: Record<string, unknown> }
  | { ok: false; httpStatus: number | null; error: string };

async function postSignedEpoint(url: string, payload: Record<string, unknown>, privateKey: string): Promise<EpointPostResult> {
  const signed = createSignedEpointPayload(payload, privateKey);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(signed),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
  } catch (e) {
    return { ok: false, httpStatus: null, error: e instanceof Error ? e.message : "network error" };
  }
  const text = await response.text().catch(() => "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, httpStatus: response.status, error: text.slice(0, 300) || `Epoint HTTP ${response.status}` };
  }
  if (response.status >= 500 || !parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, httpStatus: response.status, error: `Epoint HTTP ${response.status}` };
  }
  return { ok: true, httpStatus: response.status, body: parsed as Record<string, unknown> };
}

export type EpointCardRegistrationRequest = {
  public_key: string;
  language: EpointLanguage;
  /** SavedCard.id — callback (`operation_code` 001) bu id ilə gəlir. */
  order_id: string;
  /** 0 = ödəniş kartı (biz yalnız bunu işlədirik), 1 = pul köçürmə kartı. */
  refund: 0;
  description?: string;
  success_redirect_url?: string;
  error_redirect_url?: string;
  /** ABB / Azericard: "unscheduled" — tutma vaxtı abunəliyin bitməsinə bağlıdır, sabit interval deyil. */
  recurring?: "unscheduled";
  /** Ymd; boş və ya 1 ildən uzaq olsa Epoint 1 il götürür. */
  recur_exp?: string;
};

/** POST /api/1/card-registration → { status, redirect_url, card_id }. Nəticə kabinetdəki result_url-ə gəlir. */
export function registerEpointCard(payload: EpointCardRegistrationRequest, privateKey: string) {
  return postSignedEpoint(EPOINT_CARD_REGISTRATION_URL, payload, privateKey);
}

/** POST /api/1/get-status-card → { status: new|active|pending|rejected|expired|session_expired, mask, name, … }. */
export function fetchEpointCardStatus(cardId: string, publicKey: string, privateKey: string) {
  return postSignedEpoint(EPOINT_CARD_STATUS_URL, { public_key: publicKey, card_id: cardId }, privateKey);
}

export type EpointSavedCardChargeRequest = {
  public_key: string;
  language: EpointLanguage;
  card_id: string;
  /** Transaction.id — callback gəlsə `/result` onu tanıyır (dispatcher idempotentdir). */
  order_id: string;
  amount: number;
  currency: "AZN";
  description?: string;
};

/**
 * Yadda saxlanmış kartdan tacir təşəbbüslü ödəniş (MIT). Default `recurring-pay` (ABB/Azericard-da təkrar ödəniş
 * kimi, qalan banklarda Epoint adi saxlanmış kart ödənişi kimi keçirir); `useRecurring: false` → `execute-pay`.
 * Sinxron cavab: { status: success|failed, code, transaction, amount, card_mask, … }.
 */
export function chargeEpointSavedCard(
  payload: EpointSavedCardChargeRequest,
  privateKey: string,
  opts: { useRecurring: boolean },
) {
  return postSignedEpoint(opts.useRecurring ? EPOINT_RECURRING_PAY_URL : EPOINT_EXECUTE_PAY_URL, payload, privateKey);
}
