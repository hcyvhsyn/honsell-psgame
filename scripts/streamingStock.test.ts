/** Streaming stoku: `npm run test:streamingstock` */
import assert from "node:assert/strict";
import {
  availableFor,
  canSellSeats,
  computeStreamingAvailability,
  stockShortages,
  type CrmStreamingStock,
} from "../lib/streamingStockShared";

const crm: CrmStreamingStock = {
  HBO_MAX_PAYLASIMLI_STANDART: { group: "HboMAX", free: 3 },
  HBO_MAX_PAYLASIMLI_PREMIUM: { group: "HboMAX", free: 3 },
  PRIME_VIDEO_PAYLASIMLI: { group: "Amazon Prime Video", free: 0 },
};

// gözləyən sifarişlər qrup üzrə çıxılır (Standart 1 nəfər + Premium 1 nəfər = HBO-dan 2)
const av = computeStreamingAvailability(crm, { HBO_MAX_PAYLASIMLI_STANDART: 1, HBO_MAX_PAYLASIMLI_PREMIUM: 1, NETFLIX_YANIMDA: 5 });
assert.equal(av.HBO_MAX_PAYLASIMLI_STANDART, 1);
assert.equal(av.HBO_MAX_PAYLASIMLI_PREMIUM, 1);
assert.equal(av.PRIME_VIDEO_PAYLASIMLI, 0);

// Netflix və bağlanmamış plan CRM cavabında yoxdur → limitsiz
assert.equal(availableFor(av, "NETFLIX_YANIMDA"), null);
assert.equal(canSellSeats(availableFor(av, "NETFLIX_YANIMDA"), 2), true);

// nəfər sayı
assert.equal(canSellSeats(1, 1), true);
assert.equal(canSellSeats(1, 2), false);
assert.equal(canSellSeats(0, 1), false);

// CRM əlçatmaz → hər şey limitsiz, səbət bloklanmır
assert.deepEqual(computeStreamingAvailability(null, { X: 1 }), {});
assert.deepEqual(stockShortages(null, {}, { HBO_MAX_PAYLASIMLI_STANDART: 9 }), []);

// səbətdə eyni qrupdan iki plan birlikdə sığmalıdır
const full = computeStreamingAvailability(crm, {});
assert.deepEqual(stockShortages(crm, full, { HBO_MAX_PAYLASIMLI_STANDART: 2 }), []);
assert.equal(stockShortages(crm, full, { HBO_MAX_PAYLASIMLI_STANDART: 2, HBO_MAX_PAYLASIMLI_PREMIUM: 2 }).length, 2);
assert.deepEqual(stockShortages(crm, full, { PRIME_VIDEO_PAYLASIMLI: 1, NETFLIX_YANIMDA: 3 }), [
  { planKey: "PRIME_VIDEO_PAYLASIMLI", need: 1, available: 0 },
]);

console.log("✓ streamingStock: bütün testlər keçdi");
