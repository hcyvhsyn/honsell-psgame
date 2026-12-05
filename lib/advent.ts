import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { computeDisplayPrice, getSettings, tryCentsToCostAzn, type PricingSettings } from "@/lib/pricing";
import { applyFlashDeal, getFlashDealOverrides, type FlashDealOverride } from "@/lib/flashDeals";
import { isNetflixProduct, isSellableServiceProduct, isSpotifyProduct } from "@/lib/storeScope";
import { serviceProductTitle } from "@/lib/serviceProductTitle";
import { streamingDeliveryMode } from "@/lib/streamingCart";
import { serviceInputRequirement, type ServiceInputRequirement } from "@/lib/serviceBundleShared";
import { cartServiceFeeCents } from "@/lib/cartServiceFee";
import { pushNetflixOrdersToCrm } from "@/lib/crmNetflix";
import { pushSpotifyOrdersToCrm } from "@/lib/crmSpotify";
import { SITE_URL } from "@/lib/site";
import {
  ADVENT_PENDING_PAYMENT_TTL_HOURS,
  ADVENT_PUBLIC_PATH,
  ADVENT_SECURE_LEAD_HOURS,
  ADVENT_SERVICE_TYPES,
  adventExpiresAt,
  adventLockWarnings,
  adventNeedsPsn,
  adventPriceNote,
  adventTotals,
  arrangeForPriceLocks,
  canOpenBox,
  decideAdventGamePrice,
  decideFulfillment,
  isBoxClosed,
  nextOpenablePosition,
  parseAdventServiceDetails,
  shouldSecureBox,
  type AdventBoxKind,
  type AdventDraft,
  type AdventPriceReason,
  type AdventServiceDetails,
  type AdventTotals,
} from "@/lib/adventShared";

/**
 * Advent təqvimi — server tərəfi. Qaydalar lib/adventShared.ts-dədir (saf, testli); bu fayl yalnız
 * DB, qiymət və pul hərəkətidir. Kart ödənişi: lib/adventCheckout.ts. Bax CLAUDE.md "Advent təqvimi".
 *
 * Pul qaydaları (hər yolda eyni):
 *   • Alıcıdan qutu qiymətlərinin cəmi + 3% xidmət haqqı tutulur (lib/cartServiceFee.ts).
 *   • Açılış alanın adına `amountAznCents = 0` PENDING sifariş yaradır (ProductGift claim-i kimi) —
 *     dəyər `metadata.giftValueCents`-dədir, CRM-ə (Netflix/Spotify) bu gedir.
 *   • Balansa keçid / qaytarma qutunun HAQQSIZ qiyməti ilədir; haqq qaytarılmır.
 */

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export class AdventFailure extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const HOUR = 60 * 60 * 1000;

// ─── Qiymət ──────────────────────────────────────────────────────────────────

/** Qiymət üçün lazım olan sütunlar — `embedding` çəkilmir (CLAUDE.md "Performans"). */
const GAME_PRICE_SELECT = {
  id: true,
  title: true,
  imageUrl: true,
  store: true,
  isActive: true,
  priceTryCents: true,
  discountTryCents: true,
  discountEndAt: true,
  customMarginPct: true,
  customPriceAznCents: true,
} as const;

type PricedGame = {
  id: string;
  title: string;
  imageUrl: string | null;
  store: string;
  isActive: boolean;
  priceTryCents: number;
  discountTryCents: number | null;
  discountEndAt: Date | null;
  customMarginPct: number | null;
  customPriceAznCents: number | null;
};

const SERVICE_SELECT = {
  id: true,
  type: true,
  title: true,
  imageUrl: true,
  priceAznCents: true,
  isActive: true,
  metadata: true,
} as const;

type ServiceRow = {
  id: string;
  type: string;
  title: string;
  imageUrl: string | null;
  priceAznCents: number;
  isActive: boolean;
  metadata: unknown;
};

/** PS Store (TRY) endirimi qiymətə həqiqətən tətbiq olunurmu — `computeDisplayPrice` ilə eyni şərtlər. */
function tryDiscountActive(g: PricedGame, now: Date): boolean {
  if (g.customPriceAznCents != null && g.customPriceAznCents > 0) return false;
  if (g.discountTryCents == null || g.discountTryCents >= g.priceTryCents) return false;
  return !g.discountEndAt || g.discountEndAt.getTime() > now.getTime();
}

/** Oyunun indiki satış qiyməti — checkout ilə eyni (endirim + flash deal). */
function currentGameCents(g: PricedGame, settings: PricingSettings, flash?: FlashDealOverride | null): number {
  return Math.round(applyFlashDeal(computeDisplayPrice(g, settings), flash).finalAzn * 100);
}

function priceGame(g: PricedGame, settings: PricingSettings, flash: FlashDealOverride | undefined, now: Date) {
  const discountActive = tryDiscountActive(g, now);
  const decision = decideAdventGamePrice({
    now,
    discountActive,
    discountEndAt: g.discountEndAt,
    currentCents: currentGameCents(g, settings, flash),
    fullCents: Math.round(computeDisplayPrice({ ...g, discountTryCents: null }, settings).finalAzn * 100),
  });
  const costTry = discountActive ? g.discountTryCents! : g.priceTryCents;
  return { decision, costCents: Math.round(tryCentsToCostAzn(costTry, settings) * 100) };
}

/** Açılış anında oyunun qiyməti. Oyun kataloqdan çıxıbsa null (admin əl ilə həll edir). */
async function liveGameCents(gameId: string): Promise<number | null> {
  const g = await prisma.game.findFirst({ where: { id: gameId, store: "PS", isActive: true }, select: GAME_PRICE_SELECT });
  if (!g) return null;
  const [settings, flash] = await Promise.all([getSettings(), getFlashDealOverrides([g.id])]);
  return currentGameCents(g, settings, flash.get(g.id));
}

/** Qutuya qoyula bilən xidmət: aktiv, satışda, icazəli tip; STREAMING yalnız Netflix, PLATFORM yalnız Spotify
 *  (HBO/Prime stoku CRM slotlarıdır — açılışa qədər rezerv edə bilmirik). */
function isAdventService(s: ServiceRow): boolean {
  if (!s.isActive || s.priceAznCents <= 0) return false;
  if (!ADVENT_SERVICE_TYPES.includes(s.type) || !isSellableServiceProduct(s)) return false;
  if (s.type === "STREAMING") return isNetflixProduct(s.type, s.metadata);
  if (s.type === "PLATFORM") return isSpotifyProduct(s.type, s.metadata);
  return true;
}

export type AdventServiceOption = {
  id: string;
  type: string;
  title: string;
  imageUrl: string | null;
  priceAznCents: number;
};

const SERVICE_TYPE_ORDER = ["PS_PLUS", "EA_PLAY", "TRY_BALANCE", "STREAMING", "PLATFORM"];

/** Konstruktorun "Paketlər" tabı: qutuya qoyula bilən BÜTÜN xidmətlər (quote ilə eyni süzgəc — `isAdventService`). */
export async function listAdventServiceOptions(): Promise<AdventServiceOption[]> {
  const rows = await prisma.serviceProduct.findMany({
    where: { isActive: true, type: { in: [...ADVENT_SERVICE_TYPES] }, priceAznCents: { gt: 0 } },
    select: SERVICE_SELECT,
  });
  return rows
    .filter(isAdventService)
    .map((s) => ({
      id: s.id,
      type: s.type,
      title: serviceProductTitle(s) || s.title,
      imageUrl: s.imageUrl,
      priceAznCents: s.priceAznCents,
    }))
    .sort(
      (a, b) =>
        SERVICE_TYPE_ORDER.indexOf(a.type) - SERVICE_TYPE_ORDER.indexOf(b.type) ||
        a.priceAznCents - b.priceAznCents ||
        a.title.localeCompare(b.title, "az"),
    );
}

// ─── Quote ───────────────────────────────────────────────────────────────────

export type AdventQuoteLine = {
  position: number;
  kind: AdventBoxKind;
  productKind: string | null;
  gameId: string | null;
  serviceProductId: string | null;
  title: string;
  imageUrl: string | null;
  messageText: string | null;
  priceCents: number;
  listCents: number;
  /** Server-only — client-ə getmir (`serializeQuote`). */
  costCents: number;
  reason: AdventPriceReason;
  priceLockUntil: Date | null;
};

export type AdventQuote = {
  quotedAt: Date;
  lines: AdventQuoteLine[];
  totals: AdventTotals;
};

/**
 * Konstruktorun qiymət təklifi və checkout-un tək qiymət mənbəyi. Qiymətlər həmişə serverdə, DB-dən
 * hesablanır; client-in göndərdiyi rəqəm yalnız "qiymət dəyişib" yoxlaması üçündür.
 */
export async function quoteAdvent(draft: AdventDraft, now: Date = new Date()): Promise<AdventQuote> {
  const gameIds = draft.boxes.flatMap((b) => (b.kind === "GAME" ? [b.gameId] : []));
  const serviceIds = draft.boxes.flatMap((b) => (b.kind === "SERVICE" ? [b.serviceProductId] : []));

  const [games, services, settings, flash] = await Promise.all([
    gameIds.length
      ? prisma.game.findMany({ where: { id: { in: gameIds }, store: "PS", isActive: true }, select: GAME_PRICE_SELECT })
      : Promise.resolve([] as PricedGame[]),
    serviceIds.length
      ? prisma.serviceProduct.findMany({ where: { id: { in: serviceIds } }, select: SERVICE_SELECT })
      : Promise.resolve([] as ServiceRow[]),
    getSettings(),
    getFlashDealOverrides(gameIds),
  ]);
  const gameById = new Map(games.map((g) => [g.id, g]));
  const serviceById = new Map(services.map((s) => [s.id, s]));

  const lines: AdventQuoteLine[] = draft.boxes.map((b, i) => {
    const position = i + 1;
    if (b.kind === "MESSAGE") {
      return {
        position,
        kind: "MESSAGE",
        productKind: null,
        gameId: null,
        serviceProductId: null,
        title: "Mesaj",
        imageUrl: null,
        messageText: b.text,
        priceCents: 0,
        listCents: 0,
        costCents: 0,
        reason: "MESSAGE",
        priceLockUntil: null,
      };
    }
    if (b.kind === "GAME") {
      const g = gameById.get(b.gameId);
      if (!g) {
        throw new AdventFailure("GAME_UNAVAILABLE", `${position}-ci qutudakı oyun hazırda satışda deyil.`, 409, { position });
      }
      const { decision, costCents } = priceGame(g, settings, flash.get(g.id), now);
      if (decision.priceCents <= 0) {
        throw new AdventFailure("GAME_UNAVAILABLE", `${position}-ci qutudakı oyunun qiyməti yoxdur.`, 409, { position });
      }
      return {
        position,
        kind: "GAME",
        productKind: "GAME",
        gameId: g.id,
        serviceProductId: null,
        title: g.title,
        imageUrl: g.imageUrl,
        messageText: null,
        priceCents: decision.priceCents,
        listCents: decision.listCents,
        costCents,
        reason: decision.reason,
        priceLockUntil: decision.priceLockUntil,
      };
    }
    const s = serviceById.get(b.serviceProductId);
    if (!s || !isAdventService(s)) {
      throw new AdventFailure("SERVICE_UNAVAILABLE", `${position}-ci qutudakı paket təqvimə qoyula bilmir.`, 409, { position });
    }
    return {
      position,
      kind: "SERVICE",
      productKind: s.type,
      gameId: null,
      serviceProductId: s.id,
      title: serviceProductTitle(s) || s.title,
      imageUrl: s.imageUrl,
      messageText: null,
      priceCents: s.priceAznCents,
      listCents: s.priceAznCents,
      costCents: 0,
      reason: "SERVICE",
      priceLockUntil: null,
    };
  });

  return { quotedAt: now, lines, totals: adventTotals(lines) };
}

/** Client-ə gedən forma: maya çıxarılır, tarixlər ISO, hər qutuya izah + konstruktor köməkçiləri. */
export function serializeQuote(q: AdventQuote, startAt: Date | null) {
  return {
    quotedAt: q.quotedAt.toISOString(),
    lines: q.lines.map((l) => ({
      position: l.position,
      kind: l.kind,
      productKind: l.productKind,
      gameId: l.gameId,
      serviceProductId: l.serviceProductId,
      title: l.title,
      imageUrl: l.imageUrl,
      messageText: l.messageText,
      priceCents: l.priceCents,
      listCents: l.listCents,
      reason: l.reason,
      priceLockUntil: l.priceLockUntil?.toISOString() ?? null,
      note: adventPriceNote(l.reason, l.priceLockUntil),
    })),
    totals: q.totals,
    /** Hər gün bir qutu açılsa belə son tarixə çatmayan endirimli qutular. */
    lockWarnings: adventLockWarnings(q.lines, startAt ?? q.quotedAt).map((w) => ({
      position: w.position,
      priceLockUntil: w.priceLockUntil.toISOString(),
    })),
    /** "Endirimliləri önə çək" düyməsi üçün təklif olunan sıra (köhnə mövqelər). */
    suggestedOrder: arrangeForPriceLocks(q.lines),
  };
}

// ─── Təqvim yaratmaq ─────────────────────────────────────────────────────────

export function newAdventToken(): string {
  return randomBytes(16).toString("base64url");
}

export function newAdventOrderCode(): string {
  return `ADV-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export function adventShareUrl(token: string): string {
  return `${SITE_URL}${ADVENT_PUBLIC_PATH}/${token}`;
}

export function resolveSenderName(draft: AdventDraft, buyer: { name: string | null }): string {
  return draft.senderName || buyer.name?.trim() || "Dostun";
}

/** Təqvim + qutular. Status/ödəniş sahələri çağırana görə (cüzdan → ACTIVE, kart → PENDING_PAYMENT). */
export async function insertAdventCalendar(
  tx: Tx,
  p: {
    draft: AdventDraft;
    quote: AdventQuote;
    buyer: { id: string; name: string | null };
    token: string;
    orderCode: string;
    status: "ACTIVE" | "PENDING_PAYMENT";
    paymentSource: "WALLET" | "EPOINT";
    chargedCents: number;
    paidAt: Date | null;
  },
) {
  return tx.adventCalendar.create({
    data: {
      token: p.token,
      status: p.status,
      buyerId: p.buyer.id,
      recipientName: p.draft.recipientName,
      senderName: resolveSenderName(p.draft, p.buyer),
      title: p.draft.title,
      message: p.draft.message,
      startsAt: p.draft.startsAt,
      boxCount: p.quote.lines.length,
      subtotalCents: p.quote.totals.subtotalCents,
      serviceFeeCents: p.quote.totals.serviceFeeCents,
      chargedCents: p.chargedCents,
      paymentSource: p.paymentSource,
      orderCode: p.orderCode,
      paidAt: p.paidAt,
      expiresAt: p.paidAt ? adventExpiresAt(p.paidAt) : null,
      boxes: {
        create: p.quote.lines.map((l) => ({
          position: l.position,
          kind: l.kind,
          productKind: l.productKind,
          gameId: l.gameId,
          serviceProductId: l.serviceProductId,
          titleSnap: l.title,
          imageSnap: l.imageUrl,
          messageText: l.messageText,
          priceAznCents: l.priceCents,
          listAznCents: l.listCents,
          costAznCents: l.costCents,
          priceReason: l.reason,
          priceLockUntil: l.priceLockUntil,
        })),
      },
    },
    select: { id: true, token: true, orderCode: true },
  });
}

/** Alıcının sifariş tarixçəsi üçün ödəniş sətri (haqqsız cəm). Kart yolunda da yazılır. */
export async function insertAdventPurchaseRow(
  tx: Tx,
  p: { userId: string; calendarId: string; orderCode: string; subtotalCents: number; boxCount: number; paymentSource: "WALLET" | "EPOINT" },
) {
  return tx.transaction.create({
    data: {
      userId: p.userId,
      type: "SERVICE_PURCHASE",
      status: "SUCCESS",
      amountAznCents: -p.subtotalCents,
      orderCode: p.orderCode,
      metadata: JSON.stringify({
        kind: "ADVENT_CALENDAR",
        paymentSource: p.paymentSource,
        orderCode: p.orderCode,
        adventCalendarId: p.calendarId,
        boxCount: p.boxCount,
      }),
    },
    select: { id: true },
  });
}

/** Cüzdandan alış: şərtli debet (balans çatmasa heç nə dəyişmir, ikiqat klik də bloklanır). */
export async function purchaseAdventWithWallet(
  buyer: { id: string; name: string | null },
  draft: AdventDraft,
  quote: AdventQuote,
): Promise<{ calendarId: string; token: string; orderCode: string }> {
  const { subtotalCents, serviceFeeCents, totalCents } = quote.totals;
  const token = newAdventToken();
  const orderCode = newAdventOrderCode();
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const paid = await tx.user.updateMany({
      where: { id: buyer.id, walletBalance: { gte: totalCents } },
      data: { walletBalance: { decrement: totalCents } },
    });
    if (paid.count !== 1) {
      throw new AdventFailure("INSUFFICIENT_BALANCE", "Balansın kifayət etmir. Kartla ödə və ya balansı artır.", 400);
    }

    const cal = await insertAdventCalendar(tx, {
      draft,
      quote,
      buyer,
      token,
      orderCode,
      status: "ACTIVE",
      paymentSource: "WALLET",
      chargedCents: totalCents,
      paidAt: now,
    });
    const payment = await insertAdventPurchaseRow(tx, {
      userId: buyer.id,
      calendarId: cal.id,
      orderCode,
      subtotalCents,
      boxCount: quote.lines.length,
      paymentSource: "WALLET",
    });
    if (serviceFeeCents > 0) {
      await tx.transaction.create({
        data: {
          userId: buyer.id,
          type: "SERVICE_FEE",
          status: "SUCCESS",
          amountAznCents: -serviceFeeCents,
          orderCode,
          metadata: JSON.stringify({ paymentSource: "WALLET", orderCode, adventCalendarId: cal.id, baseCents: subtotalCents }),
        },
      });
    }
    await tx.adventCalendar.update({ where: { id: cal.id }, data: { paymentTransactionId: payment.id } });
    return { calendarId: cal.id, token: cal.token, orderCode: cal.orderCode };
  });
}

// ─── Alan: bağlama, açılış, tamamlama ────────────────────────────────────────

const CALENDAR_SELECT = {
  id: true,
  token: true,
  status: true,
  buyerId: true,
  recipientId: true,
  recipientName: true,
  senderName: true,
  title: true,
  message: true,
  startsAt: true,
  expiresAt: true,
  boxCount: true,
  orderCode: true,
  psnAccountId: true,
  claimedAt: true,
  paidAt: true,
  subtotalCents: true,
  serviceFeeCents: true,
  chargedCents: true,
  paymentSource: true,
  completedAt: true,
  createdAt: true,
  boxes: { orderBy: { position: "asc" as const } },
} as const;

async function loadCalendar(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  return prisma.adventCalendar.findUnique({ where: { token }, select: CALENDAR_SELECT });
}

type LoadedCalendar = NonNullable<Awaited<ReturnType<typeof loadCalendar>>>;
type LoadedBox = LoadedCalendar["boxes"][number];

/** Çatdırılma hesabı: istənilən → təqvimdə yadda qalan → default → ilk. Yalnız alanın öz hesabları. */
async function resolvePsnAccountId(userId: string, requested: string | null, remembered: string | null): Promise<string | null> {
  const accounts = await prisma.psnAccount.findMany({ where: { userId }, select: { id: true, isDefault: true } });
  if (accounts.length === 0) return null;
  if (requested) {
    if (!accounts.some((a) => a.id === requested)) {
      throw new AdventFailure("PSN_ACCOUNT_INVALID", "Seçilən PSN hesabı tapılmadı.", 400);
    }
    return requested;
  }
  if (remembered && accounts.some((a) => a.id === remembered)) return remembered;
  return (accounts.find((a) => a.isDefault) ?? accounts[0]).id;
}

/**
 * Təqvimi alanın hesabına bağlayır. Alıcı bağlaya bilməz — linki yoxlamaq üçün açıb səhvən
 * "almasın" deyə (sonra əsl alan girə bilməzdi). Bağlanmış təqvimi başqası götürə bilməz.
 */
export async function claimAdvent(
  token: string,
  user: { id: string },
  requestedPsnId: string | null = null,
): Promise<LoadedCalendar> {
  const cal = await loadCalendar(token);
  if (!cal || cal.status === "PENDING_PAYMENT" || cal.status === "CANCELLED") {
    throw new AdventFailure("NOT_FOUND", "Təqvim tapılmadı.", 404);
  }
  if (cal.buyerId === user.id) {
    throw new AdventFailure(
      "BUYER_CANNOT_CLAIM",
      "Bu təqvimi sən almısan — linki hədiyyə edəcəyin şəxsə göndər. Qutuları yalnız o aça bilər.",
      403,
    );
  }
  if (cal.recipientId && cal.recipientId !== user.id) {
    throw new AdventFailure("ALREADY_CLAIMED", "Bu təqvim artıq başqa hesaba bağlanıb.", 409);
  }
  if (cal.status !== "ACTIVE" && !cal.recipientId) {
    throw new AdventFailure("NOT_ACTIVE", "Bu təqvim artıq aktiv deyil.", 409);
  }

  const psnAccountId = await resolvePsnAccountId(user.id, requestedPsnId, cal.psnAccountId);
  if (cal.recipientId === user.id && psnAccountId === cal.psnAccountId) return cal;

  const upd = await prisma.adventCalendar.updateMany({
    where: { id: cal.id, OR: [{ recipientId: null }, { recipientId: user.id }] },
    data: {
      recipientId: user.id,
      claimedAt: cal.claimedAt ?? new Date(),
      ...(psnAccountId ? { psnAccountId } : {}),
    },
  });
  if (upd.count !== 1) throw new AdventFailure("ALREADY_CLAIMED", "Bu təqvim artıq başqa hesaba bağlanıb.", 409);
  return (await loadCalendar(token))!;
}

type FulfillmentInputs = {
  psnAccountId: string | null;
  service: ServiceRow | null;
  details: AdventServiceDetails;
};

/** Alanın adına PENDING sifariş — ProductGift claim-i ilə eyni forma (admin /admin/orders-da "🎁 GIFT" görür). */
async function createFulfillment(
  tx: Tx,
  cal: Pick<LoadedCalendar, "id" | "buyerId" | "orderCode">,
  box: LoadedBox,
  recipientId: string,
  inp: FulfillmentInputs,
  opts: { secured?: boolean } = {},
): Promise<string> {
  const base = {
    paymentSource: "GIFT" as const,
    giftSource: "ADVENT",
    fromCart: false,
    manualDelivery: true,
    fulfillmentStage: "NEW",
    orderCode: `ADV-${randomBytes(3).toString("hex").toUpperCase()}`,
    adventOrderCode: cal.orderCode,
    adventCalendarId: cal.id,
    adventBoxId: box.id,
    adventPosition: box.position,
    giftedById: cal.buyerId,
    /** Alıcının bu qutu üçün ödədiyi (haqqsız). CRM-ə məbləğ kimi bu gedir (sətrin özü 0-dır). */
    giftValueCents: box.priceAznCents,
    adventCostCents: box.costAznCents,
    ...(opts.secured ? { adventSecured: true } : {}),
  };

  if (box.productKind === "GAME") {
    const row = await tx.transaction.create({
      data: {
        userId: recipientId,
        type: "PURCHASE",
        status: "PENDING",
        amountAznCents: 0,
        gameId: box.gameId,
        psnAccountId: inp.psnAccountId,
        metadata: JSON.stringify({ ...base, store: "PS" }),
      },
      select: { id: true },
    });
    return row.id;
  }

  const kind = box.productKind ?? "SERVICE";
  let extra: Record<string, unknown> = { kind };
  if (kind === "STREAMING") {
    const meta = (inp.service?.metadata as Record<string, unknown> | null) ?? {};
    const deliveryMode = streamingDeliveryMode(meta);
    extra = {
      kind,
      deliveryMode,
      ...(deliveryMode === "GMAIL" && inp.details.gmail ? { gmail: inp.details.gmail } : {}),
      ...(inp.details.password ? { customerPassword: inp.details.password } : {}),
      ...(typeof inp.details.hasAccount === "boolean" ? { hasAccount: inp.details.hasAccount } : {}),
    };
  } else if (kind === "PLATFORM") {
    const meta = (inp.service?.metadata as Record<string, unknown> | null) ?? {};
    extra = {
      kind,
      category: String(meta.category ?? ""),
      musicBrand: String(meta.musicBrand ?? "") || null,
      planType: String(meta.planType ?? "") || null,
      durationMonths: Number(meta.durationMonths) || null,
      ...(inp.details.gmail ? { gmail: inp.details.gmail } : {}),
      ...(inp.details.password ? { customerPassword: inp.details.password } : {}),
      ...(inp.details.accounts?.length ? { accounts: inp.details.accounts } : {}),
      ...(typeof inp.details.hasAccount === "boolean" ? { hasAccount: inp.details.hasAccount } : {}),
    };
  }

  const row = await tx.transaction.create({
    data: {
      userId: recipientId,
      type: "SERVICE_PURCHASE",
      status: "PENDING",
      amountAznCents: 0,
      serviceProductId: box.serviceProductId,
      psnAccountId: adventNeedsPsn(kind) ? inp.psnAccountId : null,
      metadata: JSON.stringify({ ...base, ...extra }),
    },
    select: { id: true },
  });
  return row.id;
}

/** Qutunun dəyərini alanın (və ya müddət bitəndə alıcının) balansına yazır. */
async function creditBox(
  tx: Tx,
  userId: string,
  cal: Pick<LoadedCalendar, "id" | "orderCode">,
  box: LoadedBox,
  kind: "ADVENT_BOX_TO_BALANCE" | "ADVENT_EXPIRED_REFUND",
): Promise<string | null> {
  if (box.priceAznCents <= 0) return null;
  await tx.user.update({ where: { id: userId }, data: { walletBalance: { increment: box.priceAznCents } } });
  const row = await tx.transaction.create({
    data: {
      userId,
      type: "DEPOSIT",
      status: "SUCCESS",
      amountAznCents: box.priceAznCents,
      metadata: JSON.stringify({
        kind,
        orderCode: cal.orderCode,
        adventCalendarId: cal.id,
        adventBoxId: box.id,
        adventPosition: box.position,
        title: box.titleSnap,
      }),
    },
    select: { id: true },
  });
  return row.id;
}

async function markCompletedIfDone(calendarId: string) {
  const closed = await prisma.adventBox.count({ where: { calendarId, status: { in: ["SEALED", "SECURED"] } } });
  if (closed === 0) {
    await prisma.adventCalendar.updateMany({
      where: { id: calendarId, status: "ACTIVE" },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
  }
}

function pushServiceOrdersToCrm(ids: string[]) {
  if (ids.length === 0) return;
  void pushNetflixOrdersToCrm(ids);
  void pushSpotifyOrdersToCrm(ids);
}

export type AdventChoice = "BALANCE" | "PAY_DIFFERENCE";

/**
 * Açılış və "tamamla"-nın ortaq nüvəsi: hesab / məlumat / qiyməti yoxlayıb ya sifariş yaradır,
 * ya da qutuya `pendingAction` yazır. Qiymət yoxlaması həmişə SİFARİŞİN YARANDIĞI an üçündür.
 */
async function settleBox(p: {
  cal: LoadedCalendar;
  box: LoadedBox;
  recipientId: string;
  mode: "OPEN" | "RESOLVE";
  requestedPsnId: string | null;
  detailsRaw: unknown;
  choice: AdventChoice | null;
  now: Date;
}) {
  const { cal, box, recipientId, now } = p;

  // Hesab (lazımdırsa)
  let psnAccountId: string | null = null;
  if (adventNeedsPsn(box.productKind)) {
    psnAccountId = await resolvePsnAccountId(recipientId, p.requestedPsnId, cal.psnAccountId);
  }

  // Netflix / Spotify məlumatı
  let service: ServiceRow | null = null;
  let details: AdventServiceDetails = {};
  let detailsOk = true;
  if (box.kind === "SERVICE" && box.serviceProductId) {
    service = await prisma.serviceProduct.findUnique({ where: { id: box.serviceProductId }, select: SERVICE_SELECT });
    if (service && serviceInputRequirement(service).kind !== "NONE") {
      if (p.detailsRaw == null) {
        detailsOk = false;
      } else {
        const parsed = parseAdventServiceDetails(service, p.detailsRaw);
        if (!parsed.ok) throw new AdventFailure(parsed.code, parsed.error, 400);
        details = parsed.value;
      }
    }
  }

  // Qiymət (yalnız qoruması bitmiş oyun)
  let currentCents: number | null = null;
  if (box.productKind === "GAME" && box.gameId && box.priceLockUntil && now > box.priceLockUntil) {
    currentCents = await liveGameCents(box.gameId);
  }

  const decision = decideFulfillment({
    kind: box.kind,
    productKind: box.productKind,
    priceAznCents: box.priceAznCents,
    priceLockUntil: box.priceLockUntil,
    now,
    hasPsnAccount: psnAccountId != null,
    detailsOk,
    currentCents,
  });

  if (p.choice && !(decision.action === "PENDING" && decision.pending === "PRICE_CHANGED")) {
    // Seçim yalnız qiymət dəyişəndə mənalıdır; qiymət geri düşübsə adi çatdırılma davam edir.
    if (decision.action === "PENDING") {
      throw new AdventFailure("CHOICE_NOT_ALLOWED", "Bu qutu üçün seçim tələb olunmur.", 400);
    }
  }

  const deliveredIds: string[] = [];
  await prisma.$transaction(async (tx) => {
    // Vəziyyət qoruması — eyni qutu iki dəfə emal olunmasın.
    const guard = await tx.adventBox.updateMany({
      where:
        p.mode === "OPEN"
          ? { id: box.id, status: "SEALED" }
          : { id: box.id, status: "OPENED", pendingAction: box.pendingAction },
      data: p.mode === "OPEN" ? { status: "OPENED", openedAt: now } : { updatedAt: now },
    });
    if (guard.count !== 1) throw new AdventFailure("CONFLICT", "Qutu artıq emal olunub. Səhifəni yenilə.", 409);

    if (decision.action === "MESSAGE") {
      await tx.adventBox.update({
        where: { id: box.id },
        data: { outcome: "MESSAGE", pendingAction: null, resolvedAt: now },
      });
      return;
    }

    const deliver = async () => {
      const fid = await createFulfillment(tx, cal, box, recipientId, { psnAccountId, service, details });
      deliveredIds.push(fid);
      await tx.adventBox.update({
        where: { id: box.id },
        data: { outcome: "DELIVERY", pendingAction: null, fulfillmentTransactionId: fid, resolvedAt: now },
      });
      if (psnAccountId && psnAccountId !== cal.psnAccountId) {
        await tx.adventCalendar.update({ where: { id: cal.id }, data: { psnAccountId } });
      }
    };

    if (decision.action === "DELIVER") {
      await deliver();
      return;
    }

    if (decision.pending === "PRICE_CHANGED" && p.choice === "BALANCE") {
      const creditId = await creditBox(tx, recipientId, cal, box, "ADVENT_BOX_TO_BALANCE");
      await tx.adventBox.update({
        where: { id: box.id },
        data: { status: "CONVERTED", outcome: "BALANCE", pendingAction: null, balanceTransactionId: creditId, resolvedAt: now },
      });
      return;
    }

    if (decision.pending === "PRICE_CHANGED" && p.choice === "PAY_DIFFERENCE") {
      const diff = decision.differenceCents ?? 0;
      const fee = cartServiceFeeCents(diff);
      const paid = await tx.user.updateMany({
        where: { id: recipientId, walletBalance: { gte: diff + fee } },
        data: { walletBalance: { decrement: diff + fee } },
      });
      if (paid.count !== 1) {
        throw new AdventFailure("INSUFFICIENT_BALANCE", "Fərqi ödəmək üçün balansın kifayət etmir.", 400, {
          differenceCents: diff,
          serviceFeeCents: fee,
        });
      }
      await tx.transaction.create({
        data: {
          userId: recipientId,
          type: "SERVICE_PURCHASE",
          status: "SUCCESS",
          amountAznCents: -diff,
          metadata: JSON.stringify({
            kind: "ADVENT_PRICE_DIFFERENCE",
            paymentSource: "WALLET",
            orderCode: cal.orderCode,
            adventCalendarId: cal.id,
            adventBoxId: box.id,
            paidCents: box.priceAznCents,
            currentCents,
          }),
        },
      });
      if (fee > 0) {
        await tx.transaction.create({
          data: {
            userId: recipientId,
            type: "SERVICE_FEE",
            status: "SUCCESS",
            amountAznCents: -fee,
            metadata: JSON.stringify({ paymentSource: "WALLET", orderCode: cal.orderCode, adventBoxId: box.id, baseCents: diff }),
          },
        });
      }
      await deliver();
      return;
    }

    await tx.adventBox.update({
      where: { id: box.id },
      data: { pendingAction: decision.pending, outcome: null },
    });
  });

  if (box.kind === "SERVICE") pushServiceOrdersToCrm(deliveredIds);
  await markCompletedIfDone(cal.id);
}

/** Qutunu açır (sırayla). Bağlanmamış təqvimi açılışda avtomatik alana bağlayır. */
export async function openAdventBox(p: {
  token: string;
  user: { id: string };
  position: number;
  psnAccountId?: string | null;
  details?: unknown;
  now?: Date;
}) {
  const now = p.now ?? new Date();
  const cal = await claimAdvent(p.token, p.user, p.psnAccountId ?? null);

  const check = canOpenBox({
    calendarStatus: cal.status,
    startsAt: cal.startsAt,
    expiresAt: cal.expiresAt,
    now,
    boxes: cal.boxes,
    position: p.position,
  });
  if (!check.ok) throw new AdventFailure(check.code, check.error, check.code === "NOT_FOUND" ? 404 : 409);

  const box = cal.boxes.find((b) => b.position === p.position)!;
  if (box.status === "SECURED") {
    // Sifariş cron tərəfindən artıq yaradılıb — yalnız açılır.
    const upd = await prisma.adventBox.updateMany({
      where: { id: box.id, status: "SECURED" },
      data: { status: "OPENED", openedAt: now },
    });
    if (upd.count !== 1) throw new AdventFailure("CONFLICT", "Qutu artıq açılıb. Səhifəni yenilə.", 409);
    await markCompletedIfDone(cal.id);
  } else {
    await settleBox({
      cal,
      box,
      recipientId: p.user.id,
      mode: "OPEN",
      requestedPsnId: p.psnAccountId ?? null,
      detailsRaw: p.details ?? null,
      choice: null,
      now,
    });
  }
  return getAdventView(p.token, p.user, now);
}

/** Açılmış, amma gözləyən qutunu tamamlayır: PSN hesabı / Netflix-Spotify məlumatı / qiymət seçimi. */
export async function resolveAdventBox(p: {
  token: string;
  user: { id: string };
  position: number;
  psnAccountId?: string | null;
  details?: unknown;
  choice?: AdventChoice | null;
  now?: Date;
}) {
  const now = p.now ?? new Date();
  const cal = await loadCalendar(p.token);
  if (!cal || cal.recipientId !== p.user.id) throw new AdventFailure("NOT_FOUND", "Təqvim tapılmadı.", 404);
  if (cal.status !== "ACTIVE" && cal.status !== "COMPLETED") {
    throw new AdventFailure("NOT_ACTIVE", "Bu təqvim artıq aktiv deyil.", 409);
  }
  const box = cal.boxes.find((b) => b.position === p.position);
  if (!box) throw new AdventFailure("NOT_FOUND", "Belə qutu yoxdur.", 404);
  if (box.status !== "OPENED" || !box.pendingAction) {
    throw new AdventFailure("NOTHING_PENDING", "Bu qutu üçün gözləyən addım yoxdur.", 409);
  }
  await settleBox({
    cal,
    box,
    recipientId: p.user.id,
    mode: "RESOLVE",
    requestedPsnId: p.psnAccountId ?? null,
    detailsRaw: p.details ?? null,
    choice: p.choice ?? null,
    now,
  });
  return getAdventView(p.token, p.user, now);
}

// ─── Görünüş ─────────────────────────────────────────────────────────────────

export type AdventRole = "BUYER" | "RECIPIENT" | "GUEST";

/**
 * `/advent/<token>` datası. ⚠️ BAĞLI qutunun içi alana və qonağa HEÇ VAXT göndərilmir (yalnız alıcı
 * görür — o, özü yığıb). Açılmış qutunun içini yalnız alan və alıcı görür; link başqasına düşsə
 * qonaq yalnız üz qabığını görür.
 */
export async function getAdventView(token: string, viewer: { id: string } | null, now: Date = new Date()) {
  const cal = await loadCalendar(token);
  if (!cal) return null;
  const role: AdventRole =
    viewer && viewer.id === cal.buyerId ? "BUYER" : viewer && viewer.id === cal.recipientId ? "RECIPIENT" : "GUEST";
  if ((cal.status === "PENDING_PAYMENT" || cal.status === "CANCELLED") && role !== "BUYER") return null;

  const next = cal.status === "ACTIVE" ? nextOpenablePosition(cal.boxes) : null;

  // Çatdırılma statusu (açılmış qutuların sifarişləri).
  const fIds = cal.boxes.map((b) => b.fulfillmentTransactionId).filter((x): x is string => Boolean(x));
  const fRows = fIds.length
    ? await prisma.transaction.findMany({ where: { id: { in: fIds } }, select: { id: true, status: true } })
    : [];
  const fStatus = new Map(fRows.map((r) => [r.id, r.status]));

  // DETAILS gözləyən qutular üçün forma tələbi; PRICE_CHANGED üçün indiki fərq.
  const needDetails = cal.boxes.filter((b) => b.pendingAction === "DETAILS" && b.serviceProductId);
  const detailServices = needDetails.length
    ? await prisma.serviceProduct.findMany({
        where: { id: { in: needDetails.map((b) => b.serviceProductId!) } },
        select: SERVICE_SELECT,
      })
    : [];
  const requirementById = new Map<string, ServiceInputRequirement>(
    detailServices.map((s) => [s.id, serviceInputRequirement(s)]),
  );
  const differenceByBox = new Map<string, number>();
  if (role === "RECIPIENT") {
    for (const b of cal.boxes.filter((x) => x.pendingAction === "PRICE_CHANGED" && x.gameId)) {
      const cur = await liveGameCents(b.gameId!);
      if (cur != null) differenceByBox.set(b.id, Math.max(0, cur - b.priceAznCents));
    }
  }

  const boxes = cal.boxes.map((b) => {
    const closed = isBoxClosed(b.status);
    const showContent = role === "BUYER" || (role === "RECIPIENT" && !closed);
    const diff = differenceByBox.get(b.id);
    return {
      position: b.position,
      state: closed ? ("CLOSED" as const) : (b.status as "OPENED" | "CONVERTED" | "REFUNDED"),
      isNext: b.position === next,
      openedAt: b.openedAt?.toISOString() ?? null,
      content: showContent
        ? {
            kind: b.kind,
            productKind: b.productKind,
            title: b.titleSnap,
            imageUrl: b.imageSnap,
            messageText: b.messageText,
            outcome: b.outcome,
            pendingAction: b.pendingAction,
            deliveryStatus: b.fulfillmentTransactionId ? (fStatus.get(b.fulfillmentTransactionId) ?? null) : null,
            requirement: b.pendingAction === "DETAILS" && b.serviceProductId ? (requirementById.get(b.serviceProductId) ?? null) : null,
            differenceCents: diff ?? null,
            differenceFeeCents: diff != null ? cartServiceFeeCents(diff) : null,
            valueCents: b.priceAznCents,
            // Yalnız alıcıya: qiymət detalları və qoruma.
            ...(role === "BUYER"
              ? {
                  listCents: b.listAznCents,
                  priceReason: b.priceReason,
                  priceLockUntil: b.priceLockUntil?.toISOString() ?? null,
                  boxStatus: b.status,
                }
              : {}),
          }
        : null,
    };
  });

  return {
    role,
    calendar: {
      status: cal.status,
      title: cal.title,
      recipientName: cal.recipientName,
      senderName: cal.senderName,
      message: cal.message,
      boxCount: cal.boxCount,
      openedCount: cal.boxes.filter((b) => !isBoxClosed(b.status)).length,
      startsAt: cal.startsAt?.toISOString() ?? null,
      started: !cal.startsAt || cal.startsAt <= now,
      expiresAt: cal.expiresAt?.toISOString() ?? null,
      claimed: Boolean(cal.recipientId),
      nextPosition: next,
      ...(role === "RECIPIENT" ? { psnAccountId: cal.psnAccountId } : {}),
      ...(role === "BUYER"
        ? {
            shareUrl: adventShareUrl(cal.token),
            orderCode: cal.orderCode,
            subtotalCents: cal.subtotalCents,
            serviceFeeCents: cal.serviceFeeCents,
            chargedCents: cal.chargedCents,
            paymentSource: cal.paymentSource,
            paidAt: cal.paidAt?.toISOString() ?? null,
            claimedAt: cal.claimedAt?.toISOString() ?? null,
          }
        : {}),
    },
    boxes,
  };
}

export type AdventView = NonNullable<Awaited<ReturnType<typeof getAdventView>>>;

/** Profil: aldığım və mənə gələn təqvimlər (qısa siyahı). */
export async function listAdventsForUser(userId: string) {
  const rows = await prisma.adventCalendar.findMany({
    where: {
      OR: [
        { buyerId: userId, status: { not: "CANCELLED" } },
        { recipientId: userId },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      token: true,
      status: true,
      buyerId: true,
      recipientId: true,
      title: true,
      recipientName: true,
      senderName: true,
      boxCount: true,
      chargedCents: true,
      paidAt: true,
      expiresAt: true,
      claimedAt: true,
      createdAt: true,
      boxes: { select: { status: true } },
    },
  });
  const item = (r: (typeof rows)[number]) => ({
    token: r.token,
    url: adventShareUrl(r.token),
    status: r.status,
    title: r.title,
    recipientName: r.recipientName,
    senderName: r.senderName,
    boxCount: r.boxCount,
    openedCount: r.boxes.filter((b) => !isBoxClosed(b.status)).length,
    paidAt: r.paidAt?.toISOString() ?? null,
    expiresAt: r.expiresAt?.toISOString() ?? null,
  });
  return {
    bought: rows
      .filter((r) => r.buyerId === userId)
      .map((r) => ({ ...item(r), chargedCents: r.chargedCents, claimed: Boolean(r.recipientId), claimedAt: r.claimedAt?.toISOString() ?? null })),
    received: rows.filter((r) => r.recipientId === userId && r.buyerId !== userId).map(item),
  };
}

// ─── Cron ────────────────────────────────────────────────────────────────────

/**
 * Saatlıq: (1) qoruması bitmək üzrə olan endirimli qutuların sifarişini yaradır, (2) müddəti bitmiş
 * təqvimləri bağlayır (bağlı qutular balansa), (3) ödənilməmiş köhnə kart sifarişlərini ləğv edir.
 */
export async function runAdventMaintenance(now: Date = new Date()) {
  const stats = { secured: 0, secureSkipped: 0, expired: 0, credited: 0, cancelled: 0, errors: [] as string[] };

  // (1) Qoruma
  const due = await prisma.adventBox.findMany({
    where: {
      status: "SEALED",
      productKind: "GAME",
      priceLockUntil: { gt: now, lte: new Date(now.getTime() + ADVENT_SECURE_LEAD_HOURS * HOUR) },
      calendar: { status: "ACTIVE", recipientId: { not: null }, psnAccountId: { not: null } },
    },
    include: { calendar: { select: { id: true, buyerId: true, orderCode: true, recipientId: true, psnAccountId: true } } },
    take: 200,
  });
  for (const row of due) {
    const { calendar: c, ...box } = row;
    if (!shouldSecureBox({ status: box.status, productKind: box.productKind, priceLockUntil: box.priceLockUntil, now })) continue;
    const acc = await prisma.psnAccount.findFirst({ where: { id: c.psnAccountId!, userId: c.recipientId! }, select: { id: true } });
    if (!acc) {
      stats.secureSkipped++;
      continue;
    }
    try {
      await prisma.$transaction(async (tx) => {
        const g = await tx.adventBox.updateMany({ where: { id: box.id, status: "SEALED" }, data: { status: "SECURED", securedAt: now } });
        if (g.count !== 1) return;
        const fid = await createFulfillment(tx, c, box as LoadedBox, c.recipientId!, { psnAccountId: acc.id, service: null, details: {} }, { secured: true });
        await tx.adventBox.update({ where: { id: box.id }, data: { outcome: "DELIVERY", fulfillmentTransactionId: fid, resolvedAt: now } });
      });
      stats.secured++;
    } catch (e) {
      stats.errors.push(`secure ${box.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // (2) Müddət bitməsi
  const expired = await prisma.adventCalendar.findMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    select: { id: true, buyerId: true, recipientId: true, orderCode: true, boxes: true },
    take: 100,
  });
  for (const cal of expired) {
    try {
      await prisma.$transaction(async (tx) => {
        const g = await tx.adventCalendar.updateMany({ where: { id: cal.id, status: "ACTIVE" }, data: { status: "EXPIRED", completedAt: now } });
        if (g.count !== 1) return;
        for (const box of cal.boxes) {
          if (box.status === "SECURED") {
            await tx.adventBox.update({ where: { id: box.id }, data: { status: "OPENED", openedAt: now } });
          } else if (box.status === "SEALED" && box.kind === "MESSAGE") {
            await tx.adventBox.update({ where: { id: box.id }, data: { status: "OPENED", outcome: "MESSAGE", openedAt: now, resolvedAt: now } });
          } else if (box.status === "SEALED" || (box.status === "OPENED" && box.pendingAction)) {
            // Bağlanıbsa alana, heç kim götürməyibsə alıcıya qaytarılır.
            const toUser = cal.recipientId ?? cal.buyerId;
            const creditId = await creditBox(tx, toUser, cal, box, cal.recipientId ? "ADVENT_BOX_TO_BALANCE" : "ADVENT_EXPIRED_REFUND");
            await tx.adventBox.update({
              where: { id: box.id },
              data: {
                status: cal.recipientId ? "CONVERTED" : "REFUNDED",
                outcome: "BALANCE",
                pendingAction: null,
                balanceTransactionId: creditId,
                openedAt: box.openedAt ?? now,
                resolvedAt: now,
              },
            });
            stats.credited++;
          }
        }
      });
      stats.expired++;
    } catch (e) {
      stats.errors.push(`expire ${cal.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // (3) Ödənilməmiş kart sifarişləri. Gec gələn uğurlu callback onu yenə aktivləşdirir (lib/adventCheckout.ts).
  const stale = await prisma.adventCalendar.updateMany({
    where: {
      status: "PENDING_PAYMENT",
      createdAt: { lt: new Date(now.getTime() - ADVENT_PENDING_PAYMENT_TTL_HOURS * HOUR) },
    },
    data: { status: "CANCELLED" },
  });
  stats.cancelled = stale.count;

  return stats;
}
