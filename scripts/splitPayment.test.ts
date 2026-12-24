/**
 * Balans + kart: `npm run test:splitpay` (lib/splitPayment.ts).
 */
import assert from "node:assert/strict";
import { splitTopUp } from "../lib/splitPayment";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`✓ ${name}`);
}

test("balans çatmır: kartla yalnız çatmayan hissə", () => {
  // 20.60 ₼ ödəniş, balansda 12.00 → kartla 8.60
  assert.deepEqual(splitTopUp(2060, 1200), { topUpCents: 860, fromBalanceCents: 1200, leftoverCents: 0 });
});

test("çatmayan hissə 5 ₼-dan az: kartdan 5 ₼, artığı balansda qalır", () => {
  // 6.18 ₼, balansda 4.00 → çatmır 2.18, kartdan 5.00, 2.82 balansda qalır
  assert.deepEqual(splitTopUp(618, 400), { topUpCents: 500, fromBalanceCents: 400, leftoverCents: 282 });
});

test("qismən ödəniş lazım deyil", () => {
  assert.equal(splitTopUp(618, 0), null); // balans boş — adi kart
  assert.equal(splitTopUp(618, 618), null); // çatır — balansdan ödə
  assert.equal(splitTopUp(618, 1000), null);
  assert.equal(splitTopUp(0, 500), null);
  assert.equal(splitTopUp(618, -5), null);
});

console.log(`\n${passed} test keçdi`);
