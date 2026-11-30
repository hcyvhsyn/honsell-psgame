import assert from "node:assert/strict";
import { COUNTRY_CODES } from "../lib/countryCodes";
import { composePhone, splitPhone, DEFAULT_PHONE_COUNTRY } from "../lib/phoneCountry";

const AZ = DEFAULT_PHONE_COUNTRY;
const TR = COUNTRY_CODES.find((c) => c.iso2 === "TR")!;
const US = COUNTRY_CODES.find((c) => c.iso2 === "US")!;

// AZ — bütün yazılış formaları eyni nömrəyə
assert.equal(composePhone(AZ, "050 123 45 67"), "+994501234567");
assert.equal(composePhone(AZ, "501234567"), "+994501234567");
assert.equal(composePhone(AZ, "994501234567"), "+994501234567");
assert.equal(composePhone(AZ, "9940501234567"), "+994501234567");
assert.equal(composePhone(AZ, "+994 50 123 45 67"), "+994501234567");
assert.equal(composePhone(AZ, "00994501234567"), "+994501234567");
// Başqa ölkə seçilib
assert.equal(composePhone(TR, "0532 123 45 67"), "+905321234567");
assert.equal(composePhone(US, "(202) 555-0123"), "+12025550123");
// "+" ilə yazılan seçicidən üstündür
assert.equal(composePhone(AZ, "+90 532 123 45 67"), "+905321234567");
assert.equal(composePhone(AZ, ""), "");
assert.equal(composePhone(AZ, "000"), "");

// splitPhone
assert.deepEqual(splitPhone("+994501234567"), { country: AZ, local: "501234567" });
assert.equal(splitPhone("+905321234567").country.iso2, "TR");
assert.equal(splitPhone("+905321234567").local, "5321234567");
assert.deepEqual(splitPhone("050 123 45 67"), { country: AZ, local: "050 123 45 67" });
assert.deepEqual(splitPhone(""), { country: AZ, local: "" });
// Gediş-dönüş
for (const n of ["+994501234567", "+905321234567", "+447911123456"]) {
  const { country, local } = splitPhone(n);
  assert.equal(composePhone(country, local), n);
}
console.log("phoneCountry: OK");
