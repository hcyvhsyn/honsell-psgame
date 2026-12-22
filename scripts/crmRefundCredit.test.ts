/**
 * CRM geri ödənişi → balans: body yoxlaması (`npm run test:crmrefund`). DB-li axın lib/crmRefundCredit.ts-dədir.
 */
import assert from "node:assert/strict";
import { MAX_REFUND_CENTS, parseRefundCreditBody } from "../lib/crmRefundCreditRules";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`✓ ${name}`);
};

const ref = "crm-refund:cmxabc123def456";

test("credit: düzgün body", () => {
  const r = parseRefundCreditBody({ action: "credit", externalRef: ref, phone: "+994501234567", name: " Aysel ", amountAznCents: 900, label: "Netflix" });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.amountAznCents, 900);
    assert.equal(r.value.name, "Aysel");
  }
});

test("credit: məbləğ tam, müsbət və limitdə olmalıdır", () => {
  for (const amountAznCents of [0, -5, 9.5, MAX_REFUND_CENTS + 1, "900", null]) {
    assert.equal(parseRefundCreditBody({ action: "credit", externalRef: ref, phone: "+994501234567", amountAznCents }).ok, false, String(amountAznCents));
  }
  assert.equal(parseRefundCreditBody({ action: "credit", externalRef: ref, phone: "+994501234567", amountAznCents: MAX_REFUND_CENTS }).ok, true);
});

test("externalRef yalnız crm-refund:<id> formatında", () => {
  for (const externalRef of ["", "crm-refund:", "other:abcdef1", "crm-refund:abc def12", `crm-refund:${"x".repeat(81)}`]) {
    assert.equal(parseRefundCreditBody({ action: "reverse", externalRef }).ok, false, externalRef);
  }
  assert.equal(parseRefundCreditBody({ action: "reverse", externalRef: ref }).ok, true);
});

test("credit: nömrə məcburi; naməlum action rədd", () => {
  assert.equal(parseRefundCreditBody({ action: "credit", externalRef: ref, amountAznCents: 100 }).ok, false);
  assert.equal(parseRefundCreditBody({ action: "refund", externalRef: ref }).ok, false);
  assert.equal(parseRefundCreditBody(null).ok, false);
});

console.log(`\n${passed} test keçdi`);
