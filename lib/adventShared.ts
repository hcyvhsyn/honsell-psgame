/**
 * Advent təqvimi — SAF qaydalar (client-safe: prisma / server-only import YOXDUR).
 * Server tərəfi: lib/advent.ts, kart ödənişi: lib/adventCheckout.ts. Test: `npm run test:advent`.
 *
 * Axın: alıcı 3–24 qutu yığır (oyun / PS Plus / EA Play / TRY balans / Netflix / Spotify / mesaj) →
 * ödəyir (cüzdan və ya kart, +3% xidmət haqqı) → `/advent/<token>` linkini paylaşır → alan linki açıb
 * təqvimi öz hesabına bağlayır və qutuları SIRAYLA, istənilən vaxt açır. Hər açılış alanın adına adi
 * PENDING sifariş yaradır (ProductGift claim-i ilə eyni forma, paymentSource "GIFT").
 *
 * ⚠️ ENDİRİM RİSKİ — "qiymət qoruması":
 *   Qutunun nə vaxt açılacağı bilinmir, oyunu isə AÇILANDA alırıq. Endirimli qiymətlə satıb endirim
 *   bitəndən sonra alsaq zərərə düşərik. Ona görə endirimli oyunun qiyməti yalnız `priceLockUntil`-ə
 *   qədər qorunur (`decideAdventGamePrice`):
 *     • endirim yoxdur                       → kataloq qiyməti, son tarix yoxdur (təqvim bitənə qədər)
 *     • bitmə tarixi məlum, ≥ 48 saat qalıb → endirimli qiymət, son tarix = bitmə − 24 saat (admin
 *                                              əl ilə alır, vaxt lazımdır)
 *     • bitmə tarixi məlum, tez bitir        → TAM qiymət (endirim qorunmur), son tarix yoxdur
 *     • bitmə tarixi bilinmir (PS Store çox vaxt vermir) → endirimli qiymət, son tarix = indi + 48 saat
 *   Son tarixdən sonra açılan qutuda qiymət yenidən yoxlanılır (`decideFulfillment`): bahalaşmayıbsa
 *   çatdırılır, bahalaşıbsa alan seçir — ödənilən məbləğ balansa, ya da fərqi balansdan ödəyib oyunu alır.
 *   Alan PSN hesabını bağlayıbsa cron son tarixdən `ADVENT_SECURE_LEAD_HOURS` əvvəl sifarişi özü yaradır
 *   (`shouldSecureBox`) — qutu UI-da bağlı qalır.
 */
import { serviceInputRequirement, validateServiceBundleMemberDetails } from "@/lib/serviceBundleShared";
import { newPasswordValid } from "@/lib/accountPassword";
import { countsTowardMinOrder } from "@/lib/cartLimits";
import { cartServiceFeeCents } from "@/lib/cartServiceFee";

// ─── Sabitlər ────────────────────────────────────────────────────────────────

export const ADVENT_MIN_BOXES = 3;
export const ADVENT_MAX_BOXES = 24;
/** Konstruktorun hazır ölçüləri — istənilən say 3–24 da olur. */
export const ADVENT_PRESET_SIZES: readonly number[] = [7, 12, 24];
/** Ödənişdən bu qədər gün sonra təqvim bitir, bağlı qutular balansa keçir. */
export const ADVENT_VALIDITY_DAYS = 180;
/** `startsAt` ən çox bu qədər gün irəli ola bilər. */
export const ADVENT_MAX_START_DAYS = 60;

/** Endirimin bitməsindən bu qədər əvvəl qoruma bağlanır — admin oyunu əl ilə alır, vaxt lazımdır. */
export const ADVENT_DELIVERY_BUFFER_HOURS = 24;
/** Bitmə tarixi bilinməyən endirim ödənişdən bu qədər saat qorunur. */
export const ADVENT_UNKNOWN_END_LOCK_HOURS = 48;
/** Qoruma pəncərəsi bundan qısadırsa endirim verilmir (tam qiymət). */
export const ADVENT_MIN_LOCK_WINDOW_HOURS = 24;
/** Cron bağlı qutunun sifarişini son tarixdən bu qədər saat əvvəl özü yaradır. */
export const ADVENT_SECURE_LEAD_HOURS = 6;
/** Ödənilməmiş kart sifarişi bu qədər saatdan sonra CANCELLED olur. */
export const ADVENT_PENDING_PAYMENT_TTL_HOURS = 24;

export const ADVENT_RECIPIENT_NAME_MAX = 60;
export const ADVENT_SENDER_NAME_MAX = 60;
export const ADVENT_TITLE_MAX = 80;
export const ADVENT_MESSAGE_MAX = 500;
export const ADVENT_BOX_MESSAGE_MAX = 500;

/** Alanın açdığı səhifə: `/advent/<token>`. */
export const ADVENT_PUBLIC_PATH = "/advent";
/** Alıcının təqvimləri (profil). Kart ödənişindən sonra bura qayıdılır. */
export const ADVENT_BUYER_PATH = "/profile/advent";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Qutuya qoyula bilən xidmət tipləri. STREAMING yalnız Netflix, PLATFORM yalnız Spotify (server yoxlayır). */
export const ADVENT_SERVICE_TYPES: readonly string[] = [
  "PS_PLUS",
  "EA_PLAY",
  "TRY_BALANCE",
  "STREAMING",
  "PLATFORM",
];

/** Bu məhsul tipi çatdırılma üçün alanın PSN hesabını tələb edir. */
export function adventNeedsPsn(productKind: string | null | undefined): boolean {
  return (
    productKind === "GAME" ||
    productKind === "PS_PLUS" ||
    productKind === "EA_PLAY" ||
    productKind === "TRY_BALANCE"
  );
}

// ─── Tiplər ──────────────────────────────────────────────────────────────────

export type AdventBoxKind = "GAME" | "SERVICE" | "MESSAGE";

export type AdventBoxInput =
  | { kind: "GAME"; gameId: string }
  | { kind: "SERVICE"; serviceProductId: string }
  | { kind: "MESSAGE"; text: string };

export type AdventDraft = {
  recipientName: string;
  /** null → alıcının profil adı. */
  senderName: string | null;
  title: string | null;
  message: string | null;
  startsAt: Date | null;
  boxes: AdventBoxInput[];
};

export type AdventCalendarStatus = "PENDING_PAYMENT" | "ACTIVE" | "COMPLETED" | "EXPIRED" | "CANCELLED";
export type AdventBoxStatus = "SEALED" | "SECURED" | "OPENED" | "CONVERTED" | "REFUNDED";
export type AdventPendingAction = "PSN_ACCOUNT" | "DETAILS" | "PRICE_CHANGED";
export type AdventOutcome = "MESSAGE" | "DELIVERY" | "BALANCE";

export type AdventPriceReason =
  | "NO_DISCOUNT"
  | "DISCOUNT_LOCKED"
  | "DISCOUNT_UNKNOWN_END"
  | "DISCOUNT_ENDS_SOON"
  | "SERVICE"
  | "MESSAGE";

export type AdventError = { ok: false; code: string; error: string };

// ─── Input parse ─────────────────────────────────────────────────────────────

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  // İdarəedici simvollar atılır, sətir sonları saxlanılır (mesaj çoxsətirli ola bilər).
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim().slice(0, max);
}

function fail(code: string, error: string): AdventError {
  return { ok: false, code, error };
}

/**
 * Konstruktordan gələn JSON-u yoxlayır. Server də, client də işlədir — eyni qayda, eyni mətn.
 * Qiymət burada YOXDUR — o, serverdə DB-dən hesablanır (`quoteAdvent`).
 */
export function parseAdventDraft(
  raw: unknown,
  now: Date = new Date(),
): { ok: true; value: AdventDraft } | AdventError {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!o) return fail("INVALID", "Təqvim məlumatı göndərilməyib.");

  const recipientName = cleanText(o.recipientName, ADVENT_RECIPIENT_NAME_MAX);
  if (!recipientName) return fail("RECIPIENT_NAME", "Hədiyyəni alacaq şəxsin adını yaz.");
  const senderName = cleanText(o.senderName, ADVENT_SENDER_NAME_MAX) || null;
  const title = cleanText(o.title, ADVENT_TITLE_MAX) || null;
  const message = cleanText(o.message, ADVENT_MESSAGE_MAX) || null;

  let startsAt: Date | null = null;
  if (o.startsAt != null && o.startsAt !== "") {
    const d = new Date(String(o.startsAt));
    if (Number.isNaN(d.getTime())) return fail("STARTS_AT", "Başlama tarixi düzgün deyil.");
    if (d.getTime() > now.getTime() + ADVENT_MAX_START_DAYS * DAY) {
      return fail("STARTS_AT", `Başlama tarixi ən çox ${ADVENT_MAX_START_DAYS} gün sonra ola bilər.`);
    }
    // Keçmiş tarix = "dərhal" — xəta deyil.
    startsAt = d.getTime() > now.getTime() ? d : null;
  }

  if (!Array.isArray(o.boxes)) return fail("BOXES", "Qutular göndərilməyib.");
  if (o.boxes.length < ADVENT_MIN_BOXES || o.boxes.length > ADVENT_MAX_BOXES) {
    return fail("BOX_COUNT", `Təqvimdə ${ADVENT_MIN_BOXES}–${ADVENT_MAX_BOXES} qutu olmalıdır.`);
  }

  const boxes: AdventBoxInput[] = [];
  const seenGames = new Set<string>();
  for (let i = 0; i < o.boxes.length; i++) {
    const b = o.boxes[i] && typeof o.boxes[i] === "object" ? (o.boxes[i] as Record<string, unknown>) : null;
    const n = i + 1;
    if (!b) return fail("BOX_INVALID", `${n}-ci qutu boşdur.`);
    if (b.kind === "GAME") {
      const gameId = typeof b.gameId === "string" ? b.gameId.trim() : "";
      if (!gameId) return fail("BOX_INVALID", `${n}-ci qutuda oyun seçilməyib.`);
      // Eyni oyunu eyni hesaba iki dəfə almaq olmur.
      if (seenGames.has(gameId)) return fail("DUPLICATE_GAME", `${n}-ci qutudakı oyun artıq başqa qutudadır.`);
      seenGames.add(gameId);
      boxes.push({ kind: "GAME", gameId });
    } else if (b.kind === "SERVICE") {
      const serviceProductId = typeof b.serviceProductId === "string" ? b.serviceProductId.trim() : "";
      if (!serviceProductId) return fail("BOX_INVALID", `${n}-ci qutuda paket seçilməyib.`);
      boxes.push({ kind: "SERVICE", serviceProductId });
    } else if (b.kind === "MESSAGE") {
      const text = cleanText(b.text, ADVENT_BOX_MESSAGE_MAX);
      if (!text) return fail("BOX_INVALID", `${n}-ci mesaj qutusu boşdur.`);
      boxes.push({ kind: "MESSAGE", text });
    } else {
      return fail("BOX_INVALID", `${n}-ci qutunun növü düzgün deyil.`);
    }
  }

  if (!boxes.some((b) => b.kind !== "MESSAGE")) {
    return fail("NO_PAID_BOX", "Ən azı bir qutuda oyun və ya paket olmalıdır.");
  }

  return { ok: true, value: { recipientName, senderName, title, message, startsAt, boxes } };
}

// ─── Qiymət qoruması ─────────────────────────────────────────────────────────

export type AdventGamePriceInput = {
  now: Date;
  /** PS Store (TRY) endirimi hazırda qiymətə tətbiq olunur. Flash deal TƏK başına endirim sayılmır —
   *  o, bizim marjamızdır, maya dəyişmir. */
  discountActive: boolean;
  /** null = PS Store bitmə tarixini verməyib. */
  discountEndAt: Date | null;
  /** Hazırkı satış qiyməti (endirim + flash deal), qəpik. */
  currentCents: number;
  /** TRY endirimi çıxarılmış qiymət (flash deal-sız), qəpik. */
  fullCents: number;
};

export type AdventPriceDecision = {
  priceCents: number;
  listCents: number;
  /** null = təqvim bitənə qədər etibarlıdır. */
  priceLockUntil: Date | null;
  reason: AdventPriceReason;
};

export function decideAdventGamePrice(i: AdventGamePriceInput): AdventPriceDecision {
  const fullCents = Math.max(i.fullCents, i.currentCents);
  if (!i.discountActive) {
    return { priceCents: i.currentCents, listCents: fullCents, priceLockUntil: null, reason: "NO_DISCOUNT" };
  }
  if (i.discountEndAt) {
    const lock = new Date(i.discountEndAt.getTime() - ADVENT_DELIVERY_BUFFER_HOURS * HOUR);
    if (lock.getTime() - i.now.getTime() < ADVENT_MIN_LOCK_WINDOW_HOURS * HOUR) {
      // Endirim alan qutuya çatana qədər çox güman bitəcək — endirimi vəd etmirik.
      return { priceCents: fullCents, listCents: fullCents, priceLockUntil: null, reason: "DISCOUNT_ENDS_SOON" };
    }
    return { priceCents: i.currentCents, listCents: fullCents, priceLockUntil: lock, reason: "DISCOUNT_LOCKED" };
  }
  return {
    priceCents: i.currentCents,
    listCents: fullCents,
    priceLockUntil: new Date(i.now.getTime() + ADVENT_UNKNOWN_END_LOCK_HOURS * HOUR),
    reason: "DISCOUNT_UNKNOWN_END",
  };
}

/** Konstruktorda qutunun altında göstərilən izah (müraciət "sən"). */
export function adventPriceNote(reason: AdventPriceReason, lockUntil: Date | null): string | null {
  const when = lockUntil ? formatBakuDateTime(lockUntil) : "";
  switch (reason) {
    case "DISCOUNT_LOCKED":
    case "DISCOUNT_UNKNOWN_END":
      return `Endirimli qiymət ${when}-dək qorunur. Qutu bu vaxta qədər açılmasa, açılanda qiymət yoxlanılır: bahalaşıbsa dəyəri balansa keçir və ya fərq ödənilir.`;
    case "DISCOUNT_ENDS_SOON":
      return "Bu oyunun endirimi tezliklə bitir — qutuda tam qiymətlə hesablanır.";
    default:
      return null;
  }
}

/** "12.12.2026 18:00" — Bakı vaxtı (UTC+4, yay vaxtı yoxdur). Intl-dən asılı deyil ki, server/client eyni yazsın. */
export function formatBakuDateTime(d: Date): string {
  const b = new Date(d.getTime() + 4 * HOUR);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(b.getUTCDate())}.${p(b.getUTCMonth() + 1)}.${b.getUTCFullYear()} ${p(b.getUTCHours())}:${p(b.getUTCMinutes())}`;
}

// ─── Konstruktor köməkçiləri ─────────────────────────────────────────────────

export type AdventQuoteLineLike = {
  position: number;
  kind: AdventBoxKind;
  productKind: string | null;
  priceCents: number;
  listCents: number;
  priceLockUntil: Date | null;
};

export type AdventTotals = {
  subtotalCents: number;
  listTotalCents: number;
  savingsCents: number;
  serviceFeeCents: number;
  totalCents: number;
  /** 20 ₼ minimum yoxlaması üçün PlayStation hissəsi (lib/cartLimits.ts). */
  minOrderBaseCents: number;
  paidBoxes: number;
  messageBoxes: number;
};

export function adventTotals(lines: readonly AdventQuoteLineLike[]): AdventTotals {
  let subtotalCents = 0;
  let listTotalCents = 0;
  let minOrderBaseCents = 0;
  let paidBoxes = 0;
  let messageBoxes = 0;
  for (const l of lines) {
    if (l.kind === "MESSAGE") {
      messageBoxes++;
      continue;
    }
    paidBoxes++;
    subtotalCents += l.priceCents;
    listTotalCents += Math.max(l.listCents, l.priceCents);
    if (countsTowardMinOrder(l.productKind)) minOrderBaseCents += l.priceCents;
  }
  const serviceFeeCents = cartServiceFeeCents(subtotalCents);
  return {
    subtotalCents,
    listTotalCents,
    savingsCents: Math.max(0, listTotalCents - subtotalCents),
    serviceFeeCents,
    totalCents: subtotalCents + serviceFeeCents,
    minOrderBaseCents,
    paidBoxes,
    messageBoxes,
  };
}

/**
 * "Endirimliləri önə çək": qorunan endirimli qutular son tarixə görə ən öndə, qalanların sırası
 * dəyişmir. Açılış sıralı olduğu üçün öndəki qutu daha tez açılır → endirim itmir.
 * Qaytarır: köhnə mövqelərin yeni sırası (1-dən), məs. [3, 1, 2].
 */
export function arrangeForPriceLocks(lines: readonly AdventQuoteLineLike[]): number[] {
  const locked = lines
    .filter((l) => l.priceLockUntil != null)
    .sort((a, b) => a.priceLockUntil!.getTime() - b.priceLockUntil!.getTime() || a.position - b.position);
  const rest = lines.filter((l) => l.priceLockUntil == null).sort((a, b) => a.position - b.position);
  return [...locked, ...rest].map((l) => l.position);
}

/**
 * Hər gün bir qutu açılsa belə son tarixə çatmayacaq endirimli qutular — konstruktor xəbərdarlığı.
 * (Açılış istənilən vaxtdır, bu yalnız ehtiyatlı təxmindir: N-ci qutu ≈ başlanğıc + N−1 gün.)
 */
export function adventLockWarnings(
  lines: readonly AdventQuoteLineLike[],
  startAt: Date,
): { position: number; priceLockUntil: Date }[] {
  return lines
    .filter((l) => l.priceLockUntil != null)
    .filter((l) => startAt.getTime() + (l.position - 1) * DAY > l.priceLockUntil!.getTime())
    .map((l) => ({ position: l.position, priceLockUntil: l.priceLockUntil! }));
}

// ─── Açılış sırası ───────────────────────────────────────────────────────────

export function isBoxClosed(status: string): boolean {
  return status === "SEALED" || status === "SECURED";
}

/** Növbəti açıla bilən qutu — ən kiçik mövqeli bağlı qutu. Hamısı açıqdırsa null. */
export function nextOpenablePosition(boxes: readonly { position: number; status: string }[]): number | null {
  let next: number | null = null;
  for (const b of boxes) {
    if (isBoxClosed(b.status) && (next == null || b.position < next)) next = b.position;
  }
  return next;
}

export type AdventOpenCheck =
  | { ok: true }
  | { ok: false; code: "NOT_ACTIVE" | "NOT_STARTED" | "EXPIRED" | "NOT_FOUND" | "ALREADY_OPEN" | "OUT_OF_ORDER"; error: string };

export function canOpenBox(p: {
  calendarStatus: string;
  startsAt: Date | null;
  expiresAt: Date | null;
  now: Date;
  boxes: readonly { position: number; status: string }[];
  position: number;
}): AdventOpenCheck {
  if (p.calendarStatus !== "ACTIVE") return { ok: false, code: "NOT_ACTIVE", error: "Bu təqvim aktiv deyil." };
  if (p.expiresAt && p.now.getTime() >= p.expiresAt.getTime()) {
    return { ok: false, code: "EXPIRED", error: "Təqvimin müddəti bitib." };
  }
  if (p.startsAt && p.now.getTime() < p.startsAt.getTime()) {
    return { ok: false, code: "NOT_STARTED", error: `Qutular ${formatBakuDateTime(p.startsAt)}-dən açılır.` };
  }
  const box = p.boxes.find((b) => b.position === p.position);
  if (!box) return { ok: false, code: "NOT_FOUND", error: "Belə qutu yoxdur." };
  if (!isBoxClosed(box.status)) return { ok: false, code: "ALREADY_OPEN", error: "Bu qutu artıq açılıb." };
  const next = nextOpenablePosition(p.boxes);
  if (next !== p.position) {
    return { ok: false, code: "OUT_OF_ORDER", error: `Qutular sırayla açılır — əvvəlcə ${next}-ci qutunu aç.` };
  }
  return { ok: true };
}

// ─── Çatdırılma qərarı ───────────────────────────────────────────────────────

export type AdventFulfillmentDecision =
  | { action: "MESSAGE" }
  | { action: "DELIVER" }
  | { action: "PENDING"; pending: AdventPendingAction; differenceCents?: number };

/**
 * Açılış (və ya sonrakı "tamamla") anında nə ediləcəyi. Sıra vacibdir: əvvəl hesab, sonra məlumat,
 * ən sonda qiymət — qiymət yoxlaması həmişə SİFARİŞİN YARANDIĞI an üçün edilməlidir.
 *
 * `currentCents` — oyunun indiki satış qiyməti; oyun kataloqdan çıxıbsa null (admin həll edir → çatdır).
 */
export function decideFulfillment(p: {
  kind: string;
  productKind: string | null;
  priceAznCents: number;
  priceLockUntil: Date | null;
  now: Date;
  hasPsnAccount: boolean;
  detailsOk: boolean;
  currentCents: number | null;
}): AdventFulfillmentDecision {
  if (p.kind === "MESSAGE") return { action: "MESSAGE" };
  if (adventNeedsPsn(p.productKind) && !p.hasPsnAccount) return { action: "PENDING", pending: "PSN_ACCOUNT" };
  if (!p.detailsOk) return { action: "PENDING", pending: "DETAILS" };
  if (
    p.productKind === "GAME" &&
    p.priceLockUntil != null &&
    p.now.getTime() > p.priceLockUntil.getTime() &&
    p.currentCents != null &&
    p.currentCents > p.priceAznCents
  ) {
    return { action: "PENDING", pending: "PRICE_CHANGED", differenceCents: p.currentCents - p.priceAznCents };
  }
  return { action: "DELIVER" };
}

/** Cron qoruması: alan PSN hesabını bağlayıb, qutu bağlıdır və son tarix yaxınlaşır (amma keçməyib). */
export function shouldSecureBox(p: {
  status: string;
  productKind: string | null;
  priceLockUntil: Date | null;
  now: Date;
}): boolean {
  if (p.status !== "SEALED" || p.productKind !== "GAME" || !p.priceLockUntil) return false;
  const lock = p.priceLockUntil.getTime();
  const t = p.now.getTime();
  return t >= lock - ADVENT_SECURE_LEAD_HOURS * HOUR && t < lock;
}

export function adventExpiresAt(paidAt: Date): Date {
  return new Date(paidAt.getTime() + ADVENT_VALIDITY_DAYS * DAY);
}

// ─── Xidmət məlumatı (Netflix / Spotify) ─────────────────────────────────────

export type AdventServiceDetails = {
  gmail?: string;
  password?: string;
  accounts?: { email: string; password: string }[];
  hasAccount?: boolean;
};

/**
 * Netflix / Spotify qutusu açılanda alandan tələb olunan məlumat. Qaydalar səbətdəki dəst üzvü
 * ilə eynidir (`serviceInputRequirement` + `validateServiceBundleMemberDetails`), üstəlik yeni
 * açılacaq hesabda şifrə qaydası (`newPasswordValid`) — checkout-dakı kimi.
 */
export function parseAdventServiceDetails(
  product: { type: string; metadata?: unknown },
  raw: unknown,
): { ok: true; value: AdventServiceDetails } | AdventError {
  const req = serviceInputRequirement(product);
  if (req.kind === "NONE") return { ok: true, value: {} };

  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const hasAccount = typeof o.hasAccount === "boolean" ? o.hasAccount : true;
  const details: AdventServiceDetails = {
    gmail: typeof o.gmail === "string" ? o.gmail.trim().toLowerCase() : undefined,
    password: typeof o.password === "string" ? o.password : undefined,
    accounts: Array.isArray(o.accounts)
      ? o.accounts.map((a) => {
          const r = a && typeof a === "object" ? (a as Record<string, unknown>) : {};
          return {
            email: typeof r.email === "string" ? r.email.trim().toLowerCase() : "",
            password: typeof r.password === "string" ? r.password : "",
          };
        })
      : undefined,
  };

  const err = validateServiceBundleMemberDetails(req, details);
  if (err) return fail("DETAILS_INVALID", err);

  if (req.kind === "ACCOUNTS") {
    return { ok: true, value: { accounts: details.accounts, hasAccount } };
  }
  if (req.kind === "EMAIL_PASSWORD" && product.type === "STREAMING") {
    if (!hasAccount && !newPasswordValid(details.password ?? "")) {
      return fail(
        "DETAILS_INVALID",
        "Yeni Netflix şifrəsi ən azı 10 simvol olmalı, hərf və xüsusi simvol daxil etməlidir.",
      );
    }
    return { ok: true, value: { gmail: details.gmail, password: details.password, hasAccount } };
  }
  return {
    ok: true,
    value: req.kind === "EMAIL" ? { gmail: details.gmail } : { gmail: details.gmail, password: details.password },
  };
}
