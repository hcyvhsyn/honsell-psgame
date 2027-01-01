/**
 * Sahibə alış bildirişi: `npm run test:ownersale` (lib/ownerSaleShared.ts).
 */
import assert from "node:assert/strict";
import { OWNER_SALE_RETRY_MS, ownerSalePayload, shouldRetryOwnerSale, type OwnerSale } from "../lib/ownerSaleShared";
import { splitPurchaseParts } from "../lib/splitPayment";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`✓ ${name}`);
}

const customer = { name: "Aysel", phone: "+994501234567", walletBalanceCents: 264 };
const sale = (paid: OwnerSale["paid"], o: Partial<OwnerSale> = {}): OwnerSale => ({
  key: "HON-ABC123",
  orderCode: "HON-ABC123",
  userId: "u1",
  items: [{ title: "Netflix", qty: 1, amountCents: 1200 }],
  totalCents: 1236,
  feeCents: 36,
  paid,
  ...o,
});
/** CRM-in yoxladığı qayda: hissələrin cəmi = alışın məbləği */
function parts(p: ReturnType<typeof ownerSalePayload>) {
  assert.equal(p.balanceCents + p.referralCents + p.epointCents, p.totalCents);
  return [p.balanceCents, p.referralCents, p.epointCents, p.cardChargedCents, p.toBalanceCents];
}

test("öz balansı / referal / Epoint", () => {
  assert.deepEqual(parts(ownerSalePayload(sale({ source: "WALLET" }), customer, null)), [1236, 0, 0, 0, 0]);
  assert.deepEqual(parts(ownerSalePayload(sale({ source: "REFERRAL" }), customer, null)), [0, 1236, 0, 0, 0]);
  assert.deepEqual(parts(ownerSalePayload(sale({ source: "EPOINT", cardChargedCents: 1236 }), customer, null)), [0, 0, 1236, 1236, 0]);
});

test("balans + kart: kartla yüklənən hissə öz balansı sayılmır", () => {
  const split = splitPurchaseParts(1236, [{ topUpCents: 536, fromBalanceCents: 700 }]);
  assert.deepEqual(parts(ownerSalePayload(sale({ source: "WALLET" }), customer, split)), [700, 0, 536, 536, 0]);
  // Çatmayan 2.36 ₼, kartdan minimum 5.00 ₼ → 2.64 ₼ balansda qalır
  const min = splitPurchaseParts(1236, [{ topUpCents: 500, fromBalanceCents: 1000 }]);
  assert.deepEqual(parts(ownerSalePayload(sale({ source: "WALLET" }), customer, min)), [1000, 0, 236, 500, 264]);
});

test("Epoint: 5 ₼ minimumu və taksit alışın məbləğinə qarışmır", () => {
  const p = ownerSalePayload(
    sale({ source: "EPOINT", cardChargedCents: 500, toBalanceCents: 88 }, { totalCents: 412, feeCents: 12 }),
    customer,
    null,
  );
  assert.deepEqual(parts(p), [0, 0, 412, 500, 88]);
  const inst = ownerSalePayload(
    sale({ source: "EPOINT", cardChargedCents: 1500, installment: { months: 6, feeCents: 264 } }),
    customer,
    null,
  );
  assert.deepEqual(inst.installment, { months: 6, feeCents: 264 });
  assert.deepEqual(parts(inst), [0, 0, 1236, 1500, 0]);
});

test("məhsul siyahısı 50 sətirdən çox getmir, boş ad yazılmır", () => {
  const p = ownerSalePayload(
    sale({ source: "WALLET" }, { items: Array.from({ length: 70 }, () => ({ title: "  ", qty: 1, amountCents: 1 })) }),
    customer,
    null,
  );
  assert.equal(p.items.length, 50);
  assert.equal(p.items[0].title, "Məhsul");
});

test("təkrar: yalnız şəbəkə / server xətasında; cəmi CRM deploy-undan (25 dəq.) uzun", () => {
  for (const s of [500, 502, 503, 504, 408, 429]) assert.equal(shouldRetryOwnerSale(s), true, String(s));
  for (const s of [400, 401, 404, 409]) assert.equal(shouldRetryOwnerSale(s), false, String(s));
  assert.equal(OWNER_SALE_RETRY_MS[0], 0);
  assert.ok(OWNER_SALE_RETRY_MS.reduce((a, b) => a + b, 0) > 25 * 60_000);
});

console.log(`\n${passed} test keçdi`);
