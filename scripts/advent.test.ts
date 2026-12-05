/**
 * Advent təqvimi — saf qaydalar (lib/adventShared.ts).
 * İşə salmaq: npm run test:advent
 */
import assert from "node:assert/strict";
import {
  ADVENT_DELIVERY_BUFFER_HOURS,
  ADVENT_SECURE_LEAD_HOURS,
  ADVENT_UNKNOWN_END_LOCK_HOURS,
  adventLockWarnings,
  adventTotals,
  arrangeForPriceLocks,
  canOpenBox,
  decideAdventGamePrice,
  decideFulfillment,
  formatBakuDateTime,
  nextOpenablePosition,
  parseAdventDraft,
  parseAdventServiceDetails,
  shouldSecureBox,
} from "@/lib/adventShared";

const H = 60 * 60 * 1000;
const D = 24 * H;
const now = new Date("2026-12-05T08:00:00Z");
const at = (ms: number) => new Date(now.getTime() + ms);

// ─── parseAdventDraft ──────────────────────────────────────────────────────
{
  const ok = parseAdventDraft(
    {
      recipientName: "  Aysel ",
      senderName: "",
      message: "Sevgilim üçün 🎄",
      boxes: [
        { kind: "GAME", gameId: "g1" },
        { kind: "SERVICE", serviceProductId: "s1" },
        { kind: "MESSAGE", text: "Səni sevirəm" },
      ],
    },
    now,
  );
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.value.recipientName, "Aysel");
    assert.equal(ok.value.senderName, null);
    assert.equal(ok.value.boxes.length, 3);
    assert.equal(ok.value.startsAt, null);
  }

  const box = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: "GAME", gameId: `g${i}` }));
  assert.equal(parseAdventDraft({ recipientName: "A", boxes: box(2) }, now).ok, false, "3-dən az qutu");
  assert.equal(parseAdventDraft({ recipientName: "A", boxes: box(25) }, now).ok, false, "24-dən çox qutu");
  assert.equal(parseAdventDraft({ recipientName: "A", boxes: box(24) }, now).ok, true);
  assert.equal(parseAdventDraft({ recipientName: "", boxes: box(3) }, now).ok, false, "ad məcburidir");

  const dup = parseAdventDraft(
    { recipientName: "A", boxes: [{ kind: "GAME", gameId: "x" }, { kind: "GAME", gameId: "x" }, { kind: "MESSAGE", text: "hi" }] },
    now,
  );
  assert.ok(!dup.ok && dup.code === "DUPLICATE_GAME");

  const onlyMsg = parseAdventDraft(
    { recipientName: "A", boxes: [1, 2, 3].map((i) => ({ kind: "MESSAGE", text: `m${i}` })) },
    now,
  );
  assert.ok(!onlyMsg.ok && onlyMsg.code === "NO_PAID_BOX");

  // startsAt: keçmiş → null, uzaq gələcək → xəta
  const past = parseAdventDraft({ recipientName: "A", startsAt: "2020-01-01", boxes: box(3) }, now);
  assert.ok(past.ok && past.value.startsAt === null);
  const far = parseAdventDraft({ recipientName: "A", startsAt: at(90 * D).toISOString(), boxes: box(3) }, now);
  assert.ok(!far.ok && far.code === "STARTS_AT");
  const soon = parseAdventDraft({ recipientName: "A", startsAt: at(3 * D).toISOString(), boxes: box(3) }, now);
  assert.ok(soon.ok && soon.value.startsAt?.getTime() === at(3 * D).getTime());
}

// ─── decideAdventGamePrice (qiymət qoruması) ───────────────────────────────
{
  // Endirim yoxdur → kataloq qiyməti, son tarix yoxdur
  const a = decideAdventGamePrice({ now, discountActive: false, discountEndAt: null, currentCents: 4000, fullCents: 4000 });
  assert.deepEqual(a, { priceCents: 4000, listCents: 4000, priceLockUntil: null, reason: "NO_DISCOUNT" });

  // Flash deal (TRY endirimi yox) — bizim marjamız, qoruma lazım deyil
  const flash = decideAdventGamePrice({ now, discountActive: false, discountEndAt: null, currentCents: 3500, fullCents: 4000 });
  assert.equal(flash.priceCents, 3500);
  assert.equal(flash.priceLockUntil, null);

  // Bitmə tarixi məlum, uzaqdadır → endirimli qiymət, son tarix = bitmə − bufer
  const end = at(10 * D);
  const b = decideAdventGamePrice({ now, discountActive: true, discountEndAt: end, currentCents: 2000, fullCents: 4000 });
  assert.equal(b.reason, "DISCOUNT_LOCKED");
  assert.equal(b.priceCents, 2000);
  assert.equal(b.listCents, 4000);
  assert.equal(b.priceLockUntil?.getTime(), end.getTime() - ADVENT_DELIVERY_BUFFER_HOURS * H);

  // Tez bitir (36 saat) → pəncərə < 24 saat → TAM qiymət
  const c = decideAdventGamePrice({ now, discountActive: true, discountEndAt: at(36 * H), currentCents: 2000, fullCents: 4000 });
  assert.deepEqual(c, { priceCents: 4000, listCents: 4000, priceLockUntil: null, reason: "DISCOUNT_ENDS_SOON" });

  // Sərhəd: düz 48 saat → pəncərə tam 24 saat → qorunur
  const edge = decideAdventGamePrice({ now, discountActive: true, discountEndAt: at(48 * H), currentCents: 2000, fullCents: 4000 });
  assert.equal(edge.reason, "DISCOUNT_LOCKED");

  // Bitmə tarixi bilinmir → endirimli, son tarix = indi + 48 saat
  const d = decideAdventGamePrice({ now, discountActive: true, discountEndAt: null, currentCents: 2000, fullCents: 4000 });
  assert.equal(d.reason, "DISCOUNT_UNKNOWN_END");
  assert.equal(d.priceLockUntil?.getTime(), now.getTime() + ADVENT_UNKNOWN_END_LOCK_HOURS * H);

  // fullCents səhvən aşağı gəlsə list heç vaxt qiymətdən aşağı olmur
  const e = decideAdventGamePrice({ now, discountActive: false, discountEndAt: null, currentCents: 3000, fullCents: 2500 });
  assert.equal(e.listCents, 3000);
}

// ─── adventTotals ──────────────────────────────────────────────────────────
{
  const t = adventTotals([
    { position: 1, kind: "GAME", productKind: "GAME", priceCents: 2000, listCents: 4000, priceLockUntil: null },
    { position: 2, kind: "SERVICE", productKind: "STREAMING", priceCents: 1000, listCents: 1000, priceLockUntil: null },
    { position: 3, kind: "MESSAGE", productKind: null, priceCents: 0, listCents: 0, priceLockUntil: null },
  ]);
  assert.equal(t.subtotalCents, 3000);
  assert.equal(t.serviceFeeCents, 90, "3% haqq");
  assert.equal(t.totalCents, 3090);
  assert.equal(t.savingsCents, 2000);
  assert.equal(t.minOrderBaseCents, 2000, "Netflix 20 ₼ minimuma sayılmır");
  assert.equal(t.paidBoxes, 2);
  assert.equal(t.messageBoxes, 1);
}

// ─── arrangeForPriceLocks / adventLockWarnings ─────────────────────────────
{
  const lines = [
    { position: 1, kind: "GAME" as const, productKind: "GAME", priceCents: 1, listCents: 1, priceLockUntil: null },
    { position: 2, kind: "GAME" as const, productKind: "GAME", priceCents: 1, listCents: 1, priceLockUntil: at(5 * D) },
    { position: 3, kind: "MESSAGE" as const, productKind: null, priceCents: 0, listCents: 0, priceLockUntil: null },
    { position: 4, kind: "GAME" as const, productKind: "GAME", priceCents: 1, listCents: 1, priceLockUntil: at(2 * D) },
  ];
  assert.deepEqual(arrangeForPriceLocks(lines), [4, 2, 1, 3]);

  // Gündə bir qutu: 4-cü qutu ≈ +3 gün, son tarixi +2 gün → xəbərdarlıq; 2-ci ≈ +1 gün < +5 gün → yox
  assert.deepEqual(
    adventLockWarnings(lines, now).map((w) => w.position),
    [4],
  );
}

// ─── Açılış sırası ─────────────────────────────────────────────────────────
{
  const boxes = [
    { position: 1, status: "OPENED" },
    { position: 2, status: "SECURED" },
    { position: 3, status: "SEALED" },
  ];
  assert.equal(nextOpenablePosition(boxes), 2);
  assert.equal(nextOpenablePosition([{ position: 1, status: "OPENED" }]), null);

  const base = { calendarStatus: "ACTIVE", startsAt: null, expiresAt: at(100 * D), now, boxes };
  assert.deepEqual(canOpenBox({ ...base, position: 2 }), { ok: true });
  assert.equal((canOpenBox({ ...base, position: 3 }) as { code: string }).code, "OUT_OF_ORDER");
  assert.equal((canOpenBox({ ...base, position: 1 }) as { code: string }).code, "ALREADY_OPEN");
  assert.equal((canOpenBox({ ...base, position: 9 }) as { code: string }).code, "NOT_FOUND");
  assert.equal((canOpenBox({ ...base, position: 2, startsAt: at(H) }) as { code: string }).code, "NOT_STARTED");
  assert.equal((canOpenBox({ ...base, position: 2, expiresAt: at(-H) }) as { code: string }).code, "EXPIRED");
  assert.equal((canOpenBox({ ...base, position: 2, calendarStatus: "PENDING_PAYMENT" }) as { code: string }).code, "NOT_ACTIVE");
}

// ─── decideFulfillment ─────────────────────────────────────────────────────
{
  const game = {
    kind: "GAME",
    productKind: "GAME",
    priceAznCents: 2000,
    priceLockUntil: at(D),
    now,
    hasPsnAccount: true,
    detailsOk: true,
    currentCents: null as number | null,
  };
  assert.deepEqual(decideFulfillment({ ...game, kind: "MESSAGE", productKind: null }), { action: "MESSAGE" });
  assert.deepEqual(decideFulfillment(game), { action: "DELIVER" }, "son tarixdən əvvəl → çatdır");
  assert.deepEqual(decideFulfillment({ ...game, hasPsnAccount: false }), { action: "PENDING", pending: "PSN_ACCOUNT" });

  const late = { ...game, now: at(2 * D) };
  assert.deepEqual(decideFulfillment({ ...late, currentCents: 4000 }), {
    action: "PENDING",
    pending: "PRICE_CHANGED",
    differenceCents: 2000,
  });
  assert.deepEqual(decideFulfillment({ ...late, currentCents: 1800 }), { action: "DELIVER" }, "yenə endirimdədir");
  assert.deepEqual(decideFulfillment({ ...late, currentCents: null }), { action: "DELIVER" }, "kataloqda yoxdur → admin");
  assert.deepEqual(decideFulfillment({ ...late, priceLockUntil: null, currentCents: 9999 }), { action: "DELIVER" }, "qorumasız qutu");

  // Netflix: PSN lazım deyil, məlumat çatmır → DETAILS
  assert.deepEqual(
    decideFulfillment({ ...game, kind: "SERVICE", productKind: "STREAMING", hasPsnAccount: false, detailsOk: false }),
    { action: "PENDING", pending: "DETAILS" },
  );
  // PS Plus PSN istəyir
  assert.deepEqual(
    decideFulfillment({ ...game, kind: "SERVICE", productKind: "PS_PLUS", priceLockUntil: null, hasPsnAccount: false }),
    { action: "PENDING", pending: "PSN_ACCOUNT" },
  );
}

// ─── shouldSecureBox ───────────────────────────────────────────────────────
{
  const lock = at(10 * H);
  const s = { status: "SEALED", productKind: "GAME", priceLockUntil: lock };
  assert.equal(shouldSecureBox({ ...s, now }), false, "hələ tezdir");
  assert.equal(shouldSecureBox({ ...s, now: new Date(lock.getTime() - ADVENT_SECURE_LEAD_HOURS * H) }), true);
  assert.equal(shouldSecureBox({ ...s, now: new Date(lock.getTime() - H) }), true);
  assert.equal(shouldSecureBox({ ...s, now: lock }), false, "son tarix keçib → açılışda yoxlanılır");
  assert.equal(shouldSecureBox({ ...s, status: "OPENED", now: new Date(lock.getTime() - H) }), false);
  assert.equal(shouldSecureBox({ ...s, priceLockUntil: null, now }), false);
}

// ─── parseAdventServiceDetails ─────────────────────────────────────────────
{
  // PS Plus — məlumat tələb olunmur
  const none = parseAdventServiceDetails({ type: "PS_PLUS", metadata: {} }, null);
  assert.ok(none.ok);

  const spotify = { type: "PLATFORM", metadata: { accountSlots: 2, musicBrand: "SPOTIFY" } };
  const bad = parseAdventServiceDetails(spotify, { accounts: [{ email: "a@b.com", password: "12345" }] });
  assert.ok(!bad.ok, "2 hesab tələb olunur");
  const good = parseAdventServiceDetails(spotify, {
    accounts: [
      { email: "A@b.com", password: "12345" },
      { email: "c@d.com", password: "67890" },
    ],
    hasAccount: false,
  });
  assert.ok(good.ok && good.value.accounts?.[0].email === "a@b.com" && good.value.hasAccount === false);
}

// ─── formatBakuDateTime ────────────────────────────────────────────────────
assert.equal(formatBakuDateTime(new Date("2026-12-12T14:00:00Z")), "12.12.2026 18:00");

console.log("advent: bütün testlər keçdi ✓");
