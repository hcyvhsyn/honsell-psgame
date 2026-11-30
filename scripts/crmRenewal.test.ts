/**
 * /abunelik saf məntiq testləri: nömrə normallaşdırması, imzalı telefon tokeni, minimum məbləğ, CRM telefon hesabı,
 * imzalı sayt sessiyası.
 * İşə salmaq: npm run test:crmrenewal
 */
import assert from "node:assert/strict";
import { formatAzPhone, normalizeAzPhone } from "../lib/abunelik/phoneFormat";
import { createPhoneToken, verifyPhoneToken } from "../lib/abunelik/token";
import { renewalCharge } from "../lib/abunelik/charge";
import { CRM_PLACEHOLDER_EMAIL_SUFFIX, crmPlaceholderEmail, isCrmPlaceholderEmail } from "../lib/crmAccountEmail";
import { readSessionUserId, signSessionValue } from "../lib/sessionToken";
import { applySiteCharges } from "../lib/abunelik/paymentHistory";
import {
  AUTO_RENEW_DAYS_BEFORE,
  AUTO_RENEW_GRACE_DAYS,
  autoRenewDecision,
  pickAutoRenewMonths,
  walletRenewalCharge,
} from "../lib/abunelik/autoRenewShared";
import {
  CARD_NOTICE_DAYS_BEFORE,
  CARD_NOTICE_MIN_HOURS,
  autoChargeConsentText,
  cardChargeStep,
  cardLabel,
  classifyCardDecline,
  fmtAzDate,
} from "../lib/savedCards/shared";

// ── Nömrə ──
const az = { e164: "+994501234567", phone9: "501234567" };
for (const raw of ["050 123 45 67", "0501234567", "501234567", "+994 50 123 45 67", "994501234567", "00994501234567", "9940501234567", "(050) 123-45-67"]) {
  assert.deepEqual(normalizeAzPhone(raw), az, raw);
}
assert.equal(normalizeAzPhone("12345"), null);
assert.equal(normalizeAzPhone(""), null);
assert.equal(normalizeAzPhone("0123"), null);
assert.deepEqual(normalizeAzPhone("+90 532 123 45 67"), { e164: "+905321234567", phone9: "321234567" });
assert.equal(normalizeAzPhone("905321234567"), null, "xarici nömrə + olmadan qəbul edilmir");
assert.equal(formatAzPhone("+994501234567"), "+994 50 123 45 67");

// ── Token ──
process.env.ABUNELIK_COOKIE_SECRET = "test-secret";
const tok = createPhoneToken({ e164: az.e164, phone9: az.phone9, uid: "u1" });
const p = verifyPhoneToken(tok);
assert.ok(p);
assert.equal(p!.p9, az.phone9);
assert.equal(p!.uid, "u1");
// Dəyişdirilmiş payload rədd olunur
const [b64, sig] = tok.split(".");
const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(b64, "base64url").toString()), p9: "559999999" })).toString("base64url");
assert.equal(verifyPhoneToken(`${forged}.${sig}`), null, "saxta nömrə");
assert.equal(verifyPhoneToken(`${b64}.xxx`), null, "saxta imza");
assert.equal(verifyPhoneToken(""), null);
// Başqa açarla imzalanmış token keçmir
process.env.ABUNELIK_COOKIE_SECRET = "other-secret";
assert.equal(verifyPhoneToken(tok), null, "başqa açar");
process.env.ABUNELIK_COOKIE_SECRET = "test-secret";
// Vaxtı keçmiş
const realNow = Date.now;
Date.now = () => realNow() + 3 * 60 * 60 * 1000;
assert.equal(verifyPhoneToken(tok), null, "vaxtı keçib");
Date.now = realNow;

// ── Məbləğ ──
// CRM qiyməti + 3% xidmət haqqı; qiymət+haqq < 5 ₼ olanda kartdan 5 ₼, fərq cüzdana.
assert.deepEqual(renewalCharge(6), { priceCents: 600, serviceFeeCents: 18, payableCents: 618, chargeCents: 618, topUpCents: 0 });
assert.deepEqual(renewalCharge(9), { priceCents: 900, serviceFeeCents: 27, payableCents: 927, chargeCents: 927, topUpCents: 0 });
assert.deepEqual(renewalCharge(3), { priceCents: 300, serviceFeeCents: 9, payableCents: 309, chargeCents: 500, topUpCents: 191 });
assert.deepEqual(renewalCharge(12.99), { priceCents: 1299, serviceFeeCents: 39, payableCents: 1338, chargeCents: 1338, topUpCents: 0 });
assert.deepEqual(renewalCharge(5), { priceCents: 500, serviceFeeCents: 15, payableCents: 515, chargeCents: 515, topUpCents: 0 });
assert.deepEqual(renewalCharge(4.9), { priceCents: 490, serviceFeeCents: 15, payableCents: 505, chargeCents: 505, topUpCents: 0 });

// ── CRM telefon hesabı (placeholder e-poçt) ──
assert.equal(crmPlaceholderEmail("+994501234567"), "994501234567@crm.honsell.invalid");
assert.equal(crmPlaceholderEmail(normalizeAzPhone("050 123 45 67")!.e164), crmPlaceholderEmail("+994501234567"), "eyni nömrə → eyni ünvan");
assert.ok(isCrmPlaceholderEmail("994501234567@crm.honsell.invalid"));
assert.ok(isCrmPlaceholderEmail("Ad Soyad <994501234567@CRM.honsell.invalid>"));
assert.ok(!isCrmPlaceholderEmail("ali@gmail.com"));
assert.ok(!isCrmPlaceholderEmail("crm.honsell.invalid@gmail.com"));
assert.ok(!isCrmPlaceholderEmail(null));
assert.ok(("x" + CRM_PLACEHOLDER_EMAIL_SUFFIX).endsWith("@crm.honsell.invalid"));

// ── İmzalı sayt sessiyası ──
{
  const prevSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "test-session-secret";
  const v = signSessionValue("cmabc123");
  assert.equal(readSessionUserId(v), "cmabc123");
  assert.equal(readSessionUserId("cmabc123"), null, "imzasız köhnə cookie qəbul olunmur");
  assert.equal(readSessionUserId(`cmother.${v.split(".")[1]}`), null, "başqa id ilə imza keçmir");
  assert.equal(readSessionUserId(`${v}x`), null);
  assert.equal(readSessionUserId(""), null);
  process.env.SESSION_SECRET = "another-secret";
  assert.equal(readSessionUserId(v), null, "açar dəyişəndə sessiya bitir");
  if (prevSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = prevSecret;
}

// ── Ödəniş tarixçəsi: saytdan edilən ödəniş kartdan tutulan məbləğlə ──
{
  const at = "2026-11-28T10:15:30.123Z";
  const items = [
    {
      ref: "fam:abc",
      payments: [
        { paidAt: at, amountAzn: 6, months: 1 },
        { paidAt: "2026-10-28T09:00:00.000Z", amountAzn: 6, months: 1 },
      ],
    },
    { ref: "slot:x", payments: [{ paidAt: at, amountAzn: 8, months: 1 }] },
    { ref: "si:old" },
  ];
  const out = applySiteCharges(items, [{ ref: "fam:abc", createdAt: new Date(at), chargedAznCents: 618 }]);
  assert.deepEqual(out[0].payments![0], { paidAt: at, amountAzn: 6.18, months: 1, viaSite: true });
  assert.equal(out[0].payments![1].amountAzn, 6, "WhatsApp ilə edilən ödəniş olduğu kimi");
  assert.equal(out[0].payments![1].viaSite, undefined);
  assert.equal(out[1].payments![0].amountAzn, 8, "eyni an, başqa abunəlik — əvəz olunmur");
  assert.equal(out[2].payments, undefined, "köhnə CRM (payments yoxdur) sınmır");
}

// ── Balansdan avtomatik uzatma ──
{
  const opts = { options: [{ months: 1 }, { months: 3 }] };
  const base = { status: "ACTIVE", endDate: "2026-12-10T00:00:00.000Z", renewal: opts, blockedReason: null };
  assert.equal(autoRenewDecision({ ...base, daysLeft: AUTO_RENEW_DAYS_BEFORE + 1 }, null), "WAIT", "hələ tezdir");
  assert.equal(autoRenewDecision({ ...base, daysLeft: AUTO_RENEW_DAYS_BEFORE }, null), "DUE");
  assert.equal(autoRenewDecision({ ...base, daysLeft: 0 }, null), "DUE", "bu gün bitir");
  assert.equal(autoRenewDecision({ ...base, daysLeft: -AUTO_RENEW_GRACE_DAYS }, null), "DUE", "bitib, güzəşt günü");
  assert.equal(autoRenewDecision({ ...base, daysLeft: -AUTO_RENEW_GRACE_DAYS - 1 }, null), "WAIT", "çoxdan bitib");
  assert.equal(autoRenewDecision({ ...base, daysLeft: 2 }, base.endDate), "DONE", "bu dövr artıq uzadılıb");
  assert.equal(autoRenewDecision({ ...base, daysLeft: 2 }, "2026-11-10T00:00:00.000Z"), "DUE", "köhnə dövr — yeni dövr uzadılır");
  assert.equal(autoRenewDecision({ ...base, daysLeft: 2, blockedReason: "OPEN_RENEWAL" }, null), "BLOCKED");
  assert.equal(autoRenewDecision({ ...base, daysLeft: 2, renewal: null }, null), "BLOCKED");
  assert.equal(autoRenewDecision({ ...base, status: "PENDING", daysLeft: 1 }, null), "WAIT", "hazırlanan");
  assert.equal(autoRenewDecision({ ...base, daysLeft: null }, null), "WAIT");

  assert.equal(pickAutoRenewMonths(opts.options, 3), 3);
  assert.equal(pickAutoRenewMonths([{ months: 6 }, { months: 3 }], 1), 3, "seçilən yoxdursa ən qısa");
  assert.equal(pickAutoRenewMonths([], 1), null);

  // Balansdan: qiymət + 3%, Epoint 5 ₼ minimumu YOXDUR
  assert.deepEqual(walletRenewalCharge(3), { priceCents: 300, serviceFeeCents: 9, chargeCents: 309 });
  assert.deepEqual(walletRenewalCharge(12), { priceCents: 1200, serviceFeeCents: 36, chargeCents: 1236 });

  // Balans ödənişi CRM tarixçəsində yoxdursa (Family/NI/PS bank sətrindən gəlir) əlavə olunur, kart ödənişi yox
  const at = "2026-11-20T10:00:00.000Z";
  const items = [{ ref: "fam:x", payments: [{ paidAt: "2026-10-20T10:00:00.000Z", amountAzn: 6, months: 1 }] }];
  const out = applySiteCharges(items, [
    { ref: "fam:x", createdAt: new Date(at), chargedAznCents: 618, months: 1, paymentSource: "WALLET" },
    { ref: "fam:x", createdAt: new Date("2026-09-20T10:00:00.000Z"), chargedAznCents: 618, months: 1, paymentSource: "EPOINT" },
  ]);
  assert.equal(out[0].payments!.length, 2, "kart ödənişi CRM-də yoxdursa uydurulmur");
  assert.deepEqual(out[0].payments![0], { paidAt: at, amountAzn: 6.18, months: 1, viaSite: true, viaWallet: true });
  assert.equal(out[0].payments![1].amountAzn, 6);
  // CRM-də varsa təkrarlanmır, sadəcə nişanlanır
  const out2 = applySiteCharges([{ ref: "fam:x", payments: [{ paidAt: at, amountAzn: 6, months: 1 }] }], [
    { ref: "fam:x", createdAt: new Date(at), chargedAznCents: 618, months: 1, paymentSource: "WALLET" },
  ]);
  assert.equal(out2[0].payments!.length, 1);
  assert.equal(out2[0].payments![0].viaWallet, true);
}

// ── Yadda saxlanmış kartla avtomatik uzatma ──
{
  const now = new Date("2026-12-01T10:00:00Z");
  const base = { endDate: "2026-12-08", renewable: true, noticeForEnd: null, noticeSentAt: null, now };
  // Xəbərdarlıq pəncərəsindən əvvəl heç nə
  assert.equal(cardChargeStep({ ...base, daysLeft: CARD_NOTICE_DAYS_BEFORE + 1, due: false }), "WAIT");
  // 7 gün qalmış — xəbərdarlıq, tutma YOX
  assert.equal(cardChargeStep({ ...base, daysLeft: CARD_NOTICE_DAYS_BEFORE, due: false }), "NOTICE");
  // Gec açılıb (artıq uzatma vaxtıdır), amma xəbərdarlıq getməyib → əvvəl xəbərdarlıq, bu gün TUTULMUR
  assert.equal(cardChargeStep({ ...base, daysLeft: 2, due: true }), "NOTICE");
  // Xəbərdarlıq başqa dövr üçündür → yenidən xəbərdarlıq
  assert.equal(
    cardChargeStep({ ...base, daysLeft: 4, due: true, noticeForEnd: "2026-11-08", noticeSentAt: new Date("2026-11-01T10:00:00Z") }),
    "NOTICE",
  );
  const noticed = { ...base, noticeForEnd: "2026-12-08" };
  // Xəbərdarlıq gedib, hələ uzatma vaxtı deyil
  assert.equal(cardChargeStep({ ...noticed, daysLeft: 6, due: false, noticeSentAt: new Date("2026-11-30T10:00:00Z") }), "WAIT");
  // Uzatma vaxtıdır, xəbərdarlıqdan 20 saat keçməyib → gözlə
  const recent = new Date(now.getTime() - (CARD_NOTICE_MIN_HOURS - 1) * 3600_000);
  assert.equal(cardChargeStep({ ...noticed, daysLeft: 4, due: true, noticeSentAt: recent }), "WAIT");
  // ≥20 saat keçib → tut
  const old = new Date(now.getTime() - CARD_NOTICE_MIN_HOURS * 3600_000);
  assert.equal(cardChargeStep({ ...noticed, daysLeft: 4, due: true, noticeSentAt: old }), "CHARGE");
  // Uzadıla bilmir → heç nə (xəbərdarlıq da yox)
  assert.equal(cardChargeStep({ ...base, daysLeft: 5, due: false, renewable: false }), "WAIT");
  // Güzəşt müddəti keçib → heç nə
  assert.equal(cardChargeStep({ ...noticed, daysLeft: -AUTO_RENEW_GRACE_DAYS - 1, due: false, noticeSentAt: old }), "WAIT");
  assert.ok(CARD_NOTICE_DAYS_BEFORE > AUTO_RENEW_DAYS_BEFORE, "xəbərdarlıq tutmadan əvvəl olmalıdır");

  // Rədd kodları: qəti → kart söndürülür (təkrar cəhd qadağandır)
  for (const c of ["101", "104", "111", "125", "180", "208", "209"]) assert.equal(classifyCardDecline(c, ""), "HARD", c);
  for (const c of ["116", "121", "100", "907"]) assert.equal(classifyCardDecline(c, ""), "SOFT", c);
  for (const c of ["109", "120"]) assert.equal(classifyCardDecline(c, ""), "MERCHANT", c);
  assert.equal(classifyCardDecline("500", "User card not found"), "HARD");

  assert.equal(cardLabel("416973******1234"), "•••• 1234");
  assert.equal(cardLabel(null), "Kart");
  assert.equal(fmtAzDate("2026-12-12", now), "12 dekabr");
  assert.equal(fmtAzDate("2027-01-03", now), "3 yanvar 2027");
  const consent = autoChargeConsentText({ title: "Netflix", months: 3, chargeCents: 2163, card: "•••• 1234" });
  for (const part of ["Netflix", "3 ay", "21.63 ₼", "•••• 1234", `${AUTO_RENEW_DAYS_BEFORE} gün`, "söndürə"]) {
    assert.ok(consent.includes(part), `razılıq mətnində "${part}" yoxdur`);
  }
}

console.log("crmRenewal: bütün testlər keçdi");

// ── Birbaşa giriş linki ──
import("../lib/abunelik/token").then(({ createLinkToken, verifyLinkToken, createPhoneToken: cpt, verifyPhoneToken: vpt }) => {
  process.env.ABUNELIK_COOKIE_SECRET = "test-secret";
  const link = createLinkToken({ e164: az.e164, phone9: az.phone9 });
  assert.equal(verifyLinkToken(link)?.p9, az.phone9);
  assert.equal(vpt(link), null, "link tokeni cookie kimi keçmir");
  const cookieTok = cpt({ e164: az.e164, phone9: az.phone9, uid: null });
  assert.equal(verifyLinkToken(cookieTok), null, "cookie tokeni link kimi keçmir");
  const now = Date.now;
  Date.now = () => now() + 25 * 60 * 60 * 1000;
  assert.equal(verifyLinkToken(link), null, "link 24 saatdan sonra keçmir");
  Date.now = now;
  console.log("crmRenewal link: testlər keçdi");
});
