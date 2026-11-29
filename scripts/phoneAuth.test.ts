/**
 * Nömrə ilə giriş / qeydiyyat / şifrə bərpası — saf hesab seçimi (lib/phoneAuthShared.ts) və placeholder e-poçtlar.
 * İşə salmaq: npm run test:phoneauth
 */
import assert from "node:assert/strict";
import {
  belongsToPhone,
  hasPassword,
  phoneOwner,
  pickCodeLoginAccount,
  pickResetAccount,
  rankPhoneAccounts,
  safeNextPath,
  type PhoneAccountCandidate,
} from "../lib/phoneAuthShared";
import {
  crmPlaceholderEmail,
  isCrmPlaceholderEmail,
  isPlaceholderEmail,
  sitePlaceholderEmail,
} from "../lib/crmAccountEmail";

const E = "+994501234567";
const OTHER = "+994551112233";

let seq = 0;
function acc(p: Partial<PhoneAccountCandidate>): PhoneAccountCandidate {
  seq++;
  return {
    id: p.id ?? `u${seq}`,
    email: p.email ?? `user${seq}@gmail.com`,
    phone: p.phone ?? null,
    passwordHash: p.passwordHash ?? "salt:hash",
    disabled: p.disabled ?? false,
    emailVerified: p.emailVerified ?? true,
    verifiedPhone: p.verifiedPhone ?? null,
    role: p.role ?? "USER",
    lastLoginAt: p.lastLoginAt ?? null,
    createdAt: p.createdAt ?? new Date(2026, 0, seq),
  };
}

// ── Placeholder e-poçtlar ──
assert.equal(sitePlaceholderEmail(E), "994501234567@tel.honsell.invalid");
assert.equal(sitePlaceholderEmail(E, "a1b2c3"), "994501234567.a1b2c3@tel.honsell.invalid");
assert.ok(isPlaceholderEmail(sitePlaceholderEmail(E)));
assert.ok(isPlaceholderEmail(crmPlaceholderEmail(E)));
assert.ok(isPlaceholderEmail("Ad <x@tel.honsell.invalid>"));
assert.ok(!isPlaceholderEmail("ali@gmail.com"));
assert.ok(!isPlaceholderEmail("invalid@gmail.com"));
assert.ok(!isPlaceholderEmail(null));
// Sayt hesabı CRM hesabı SAYILMIR (retireUnusedCrmAccounts ona toxunmamalıdır)
assert.ok(!isCrmPlaceholderEmail(sitePlaceholderEmail(E)));

// ── Şifrə ──
assert.ok(hasPassword("abc:def"));
assert.ok(!hasPassword("pending:abcdef"), "CRM telefon hesabının şifrəsi yoxdur");
assert.ok(!hasPassword(""));

// ── Nömrəyə aidlik ──
assert.ok(belongsToPhone({ verifiedPhone: E, phone: null }, E));
assert.ok(belongsToPhone({ verifiedPhone: null, phone: "050 123 45 67" }, E), "köhnə hesab, sərbəst format");
assert.ok(belongsToPhone({ verifiedPhone: null, phone: "0501234567" }, E));
assert.ok(!belongsToPhone({ verifiedPhone: OTHER, phone: "0501234567" }, E), "başqa nömrəni sübut edib");
assert.ok(!belongsToPhone({ verifiedPhone: null, phone: "+90 501 234 56 7" }, E), "başqa ölkə, eyni son rəqəmlər");
assert.ok(!belongsToPhone({ verifiedPhone: null, phone: null }, E));

// ── Sıralama: sübut olunmuş bağ > real > təsdiqli > son giriş ──
{
  const legacy = acc({ phone: "0501234567", lastLoginAt: new Date(2026, 5, 1) });
  const bound = acc({ verifiedPhone: E });
  assert.equal(rankPhoneAccounts([legacy, bound], E)[0].id, bound.id);
  const crm = acc({ verifiedPhone: E, email: crmPlaceholderEmail(E) });
  const real = acc({ verifiedPhone: E });
  assert.equal(rankPhoneAccounts([crm, real], E)[0].id, real.id);
}

// ── Şifrə bərpası hədəfi ──
{
  const bound = acc({ verifiedPhone: E });
  const legacy = acc({ phone: "0501234567" });
  const r = pickResetAccount([legacy, bound], E);
  assert.equal(r.status === "found" && r.account.id, bound.id, "bağlı hesab köhnədən üstündür");

  const onlyLegacy = pickResetAccount([acc({ phone: "+994 50 123 45 67" })], E);
  assert.equal(onlyLegacy.status, "found");

  const crmOnly = acc({ verifiedPhone: E, email: crmPlaceholderEmail(E), passwordHash: "pending:x" });
  const c = pickResetAccount([crmOnly], E);
  assert.equal(c.status === "found" && c.account.id, crmOnly.id, "CRM hesabına ilk şifrə təyin olunur");

  const twoReal = pickResetAccount([acc({ phone: "0501234567" }), acc({ phone: "501234567" })], E);
  assert.equal(twoReal.status, "ambiguous");

  const disabled = pickResetAccount([acc({ verifiedPhone: E, disabled: true })], E);
  assert.equal(disabled.status, "none", "bloklanmış hesab seçilmir");

  const elsewhere = pickResetAccount([acc({ verifiedPhone: OTHER, phone: "0501234567" })], E);
  assert.equal(elsewhere.status, "none", "başqa nömrəni sübut etmiş hesab bu nömrə ilə bərpa olunmur");

  assert.equal(pickResetAccount([], E).status, "none");

  // Kodla giriş: bərpa ilə eyni seçim, amma admin kodla açılmır
  const admin = acc({ verifiedPhone: E, role: "ADMIN" });
  assert.equal(pickCodeLoginAccount([admin], E).status, "none", "admin yalnız şifrə ilə");
  const user = acc({ verifiedPhone: E });
  const pickedUser = pickCodeLoginAccount([admin, user], E);
  assert.ok(pickedUser.status === "found" && pickedUser.account.id === user.id);
  const crmLogin = pickCodeLoginAccount([acc({ email: crmPlaceholderEmail(E), verifiedPhone: E, passwordHash: "pending:x" })], E);
  assert.equal(crmLogin.status, "found", "CRM telefon hesabı (şifrəsiz) kodla açılır")
}

// ── Nömrə tutulubmu (qeydiyyat / başqa hesaba bağlama) ──
{
  const crm = acc({ verifiedPhone: E, email: crmPlaceholderEmail(E), passwordHash: "pending:x" });
  assert.equal(phoneOwner([crm], E), null, "CRM telefon hesabı qeydiyyatı bloklamır — müştəriyə verilir");
  const incomplete = acc({ phone: "0501234567", emailVerified: false });
  assert.equal(phoneOwner([incomplete], E), null, "tamamlanmamış köhnə qeydiyyat bloklamır");
  const legacy = acc({ phone: "0501234567" });
  assert.equal(phoneOwner([legacy], E)?.id, legacy.id, "köhnə tamamlanmış hesab nömrəni tutur");
  assert.equal(phoneOwner([legacy], E, { verifiedOnly: true }), null, "təsdiqdə yalnız sübut olunmuş bağ sayılır");
  const me = acc({ verifiedPhone: E });
  assert.equal(phoneOwner([me], E, { exceptUserId: me.id }), null);
  assert.equal(phoneOwner([acc({ verifiedPhone: E, disabled: true })], E), null);
}

// ── Yönləndirmə ──
assert.equal(safeNextPath("/profile"), "/profile");
assert.equal(safeNextPath("/cart?x=1"), "/cart?x=1");
assert.equal(safeNextPath("//evil.com"), "/");
assert.equal(safeNextPath("https://evil.com"), "/");
assert.equal(safeNextPath("/\\evil.com"), "/");
assert.equal(safeNextPath(null, "/profile"), "/profile");

console.log("phoneAuth: bütün testlər keçdi");
