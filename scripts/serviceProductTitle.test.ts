import assert from "node:assert/strict";
import { serviceProductTitle } from "../lib/serviceProductTitle";

// Prod-da görünən hal: xam kod başlıq, plan metadata-da
assert.equal(
  serviceProductTitle({ title: "NETFLIX_VVIP 1 ay", type: "STREAMING", metadata: { service: "NETFLIX_VVIP", variantSlug: "standart", durationMonths: 1 } }),
  "Netflix Standart (öz hesab) · 1 ay"
);
// metadata string kimi (Transaction-da olduğu kimi) və variantsız
assert.equal(
  serviceProductTitle({ title: "NETFLIX_VVIP 1 ay", type: "STREAMING", metadata: JSON.stringify({ service: "NETFLIX_VVIP", durationMonths: 1 }) }),
  "Netflix (öz hesab) · 1 ay"
);
// Otaq + nəfər
assert.equal(
  serviceProductTitle({ title: "Netflix Evimdə 3 ay · 2 nəfərlik", type: "STREAMING", metadata: { service: "NETFLIX_EVIMD", durationMonths: 3, seats: 2 } }),
  "Netflix Evimdə · 3 ay · 2 nəfər"
);
// Admin xidməti: düzgün ad toxunulmur
assert.equal(
  serviceProductTitle({ title: "HBO Max Standart · paylaşımlı · 1 ay", type: "STREAMING", metadata: { service: "HBO_MAX_PAYLASIMLI_STANDART" } }),
  "HBO Max Standart · paylaşımlı · 1 ay"
);
// Xam kod başlıqda — oxunaqlı ad
assert.equal(serviceProductTitle({ title: "HBO_MAX 3 ay", type: "STREAMING", metadata: {} }), "HBO Max 3 ay");
assert.equal(serviceProductTitle({ title: "FOO_BAR_BAZ 1 ay", type: "STREAMING", metadata: null }), "Foo Bar Baz 1 ay");
// Qeyri-streaming: dəyişmir (PS Plus və s.)
assert.equal(serviceProductTitle({ title: "PS Plus Extra 3 ay", type: "PS_PLUS", metadata: {} }), "PS Plus Extra 3 ay");
assert.equal(serviceProductTitle({ title: "Spotify Premium Individual 1 ay", type: "PLATFORM", metadata: { musicBrand: "SPOTIFY_PREMIUM" } }), "Spotify Premium Individual 1 ay");

console.log("serviceProductTitle: OK");
