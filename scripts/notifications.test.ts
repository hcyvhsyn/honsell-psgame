import assert from "node:assert/strict";
import { buildNotifications, countUnread, EXPIRING_WINDOW_DAYS } from "../lib/notifications/shared";

const DAY = 86_400_000;
const now = Date.parse("2026-12-01T10:00:00Z");
const base = { now, verified: true, crmItems: [], codes: [], renewals: [], siteSubs: [] };

// Təsdiqlənməmiş — tək "nömrəni təsdiqlə", oxunmamışa sayılmır
{
  const items = buildNotifications({ ...base, verified: false });
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "verify_phone");
  assert.equal(countUnread(items, null), 0);
}

// Bitir (2 gün) / bitdi (3 gün əvvəl) / uzaq (10 gün) / çoxdan bitib (20 gün)
{
  const crmItems = [
    { ref: "slot:a", title: "Netflix kabineti", status: "EXPIRING", endDate: new Date(now + 2 * DAY).toISOString(), daysLeft: 2 },
    { ref: "fam:b", title: "Spotify Family", status: "EXPIRED", endDate: new Date(now - 3 * DAY).toISOString(), daysLeft: -3 },
    { ref: "si:c", title: "Spotify Individual", status: "ACTIVE", endDate: new Date(now + 10 * DAY).toISOString(), daysLeft: 10 },
    { ref: "ps:d", title: "PS Plus", status: "EXPIRED", endDate: new Date(now - 20 * DAY).toISOString(), daysLeft: -20 },
  ];
  const items = buildNotifications({ ...base, crmItems });
  assert.deepEqual(items.map((i) => i.kind).sort(), ["sub_expired", "sub_expiring"]);
  const exp = items.find((i) => i.kind === "sub_expiring")!;
  assert.match(exp.title, /2 gün sonra bitir/);
  assert.equal(exp.href, "/profile/abunelikler?uzat=slot%3Aa");
  // "bitir" bildirişinin anı = pəncərənin başlanğıcı (sabit id + sabit an → təkrar "yeni" olmur)
  assert.equal(Date.parse(exp.at), now + 2 * DAY - EXPIRING_WINDOW_DAYS * DAY);
  // Oxunub → 0; pəncərə başlanğıcından əvvəl oxunub → hər ikisi yeni
  assert.equal(countUnread(items, new Date(now)), 0);
  assert.equal(countUnread(items, new Date(now - 30 * DAY)), 2);
}

// Netflix kodu: vaxtı keçən atılır, canlı kod həmişə yuxarıda
{
  const items = buildNotifications({
    ...base,
    crmItems: [{ ref: "slot:a", title: "Netflix kabineti", status: "EXPIRING", endDate: new Date(now + DAY).toISOString(), daysLeft: 1 }],
    codes: [
      { id: "1", refs: ["slot:a"], code: "1234", kind: "netflix_household_code", profileName: "Kabinet 2", deviceName: "TV", receivedAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 14 * 60_000).toISOString() },
      { id: "2", refs: ["slot:a"], code: "9999", kind: "netflix_travel", profileName: null, deviceName: null, receivedAt: new Date(now - 20 * 60_000).toISOString(), expiresAt: new Date(now - 5 * 60_000).toISOString() },
    ],
  });
  assert.equal(items[0].kind, "netflix_code");
  assert.equal(items[0].code, "1234");
  assert.equal(items[0].body, "Profil: Kabinet 2 · TV");
  assert.equal(items.filter((i) => i.kind === "netflix_code").length, 1);
}

// Şifrə dəyişdi (səbəb ilə), yeniləmələr, sayt abunəliyi
{
  const pwAt = new Date(now - 2 * DAY).toISOString();
  const items = buildNotifications({
    ...base,
    crmItems: [{ ref: "slot:a", title: "Netflix kabineti", status: "ACTIVE", endDate: new Date(now + 20 * DAY).toISOString(), daysLeft: 20, passwordInfo: { lastChangedAt: pwAt, changes: [{ at: pwAt, reason: "Təhlükəsizlik" }] } }],
    renewals: [
      { id: "r1", ref: "slot:a", title: "Netflix kabineti", months: 1, status: "SUCCESS", resultEndDate: new Date(now + 20 * DAY), completedAt: new Date(now - DAY), updatedAt: new Date(now - DAY) },
      { id: "r2", ref: "fam:b", title: "Spotify Family", months: 1, status: "FAILED", resultEndDate: null, refundStatus: "WALLET", completedAt: null, updatedAt: new Date(now - DAY) },
      { id: "r3", ref: "fam:b", title: "Spotify Family", months: 1, status: "SUCCESS", resultEndDate: null, completedAt: new Date(now - 30 * DAY), updatedAt: new Date(now - 30 * DAY) },
    ],
    siteSubs: [{ id: "s1", title: "PS Plus Essential", expiresAt: new Date(now + DAY), autoRenew: true }],
  });
  const kinds = items.map((i) => i.kind);
  assert.ok(kinds.includes("password_changed"));
  assert.match(items.find((i) => i.kind === "password_changed")!.body, /Təhlükəsizlik/);
  assert.equal(kinds.filter((k) => k === "renewal_done").length, 1);
  assert.match(items.find((i) => i.kind === "renewal_failed")!.body, /balansına qaytarıldı/);
  assert.match(items.find((i) => i.id.startsWith("sexp:"))!.title, /sabah bitir/);
}
// Kabinet adı tanınmır: sabit id + sabit an; ad düzələndə / abunə bitəndə / köhnələndə yoxdur
{
  const seen = new Date(now - DAY).toISOString();
  const room = { ref: "slot:a", title: "Netflix Evimdə", status: "ACTIVE", endDate: new Date(now + 20 * DAY).toISOString(), daysLeft: 20 };
  const kinds = (over: object) =>
    buildNotifications({ ...base, crmItems: [{ ...room, profileName: { unknown: { name: "Kabinet B", at: seen } }, ...over }] }).filter((i) => i.kind === "profile_name");
  const [n] = kinds({});
  assert.equal(n.id, "prof:slot:a:Kabinet B");
  assert.equal(n.at, seen);
  assert.match(n.title, /Kabinet B/);
  assert.equal(n.href, "/profile/abunelikler?bax=slot%3Aa");
  assert.equal(kinds({ profileName: { unknown: null } }).length, 0);
  assert.equal(kinds({ profileName: undefined }).length, 0);
  assert.equal(kinds({ status: "EXPIRED" }).length, 0);
  assert.equal(kinds({ profileName: { unknown: { name: "Kabinet B", at: new Date(now - 15 * DAY).toISOString() } } }).length, 0);
}
console.log("notifications: OK");
