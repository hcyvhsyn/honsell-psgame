// Saf (client-safe, DB-siz) — test: npm run test:notifications

/**
 * Sayt bildirişləri (header 🔔, 2026-11-30). Ayrıca bildiriş cədvəli YOXDUR — siyahı hər sorğuda mövcud
 * datadan qurulur: CRM abunəlikləri (bitir / bitdi / şifrə dəyişdi / kabinet adı tanınmır), Netflix kodları (CRM, son 15 dəq.),
 * saytdan yeniləmələr (`CrmRenewalOrder`) və saytdan alınan abunəliklər (`Subscription`). Oxunub-oxunmama
 * `User.notificationsReadAt`-dır: `at` ondan sonradırsa oxunmamışdır. Bildiriş id-ləri sabitdir (eyni hadisə
 * hər sorğuda eyni id) — client yeni Netflix kodunu id ilə tanıyır.
 */

export type NotificationKind =
  | "netflix_code"
  | "sub_expiring"
  | "sub_expired"
  | "password_changed"
  | "profile_name"
  | "renewal_done"
  | "renewal_failed"
  | "verify_phone";

export type NotificationTone = "info" | "success" | "warning" | "danger";

export type SiteNotification = {
  id: string;
  kind: NotificationKind;
  tone: NotificationTone;
  title: string;
  body: string;
  /** ISO — sıralama və oxunmamış hesabı */
  at: string;
  href: string | null;
  /** Yalnız `netflix_code` */
  code?: string;
  expiresAt?: string;
  profileName?: string | null;
  deviceName?: string | null;
};

export type NotificationsResponse = {
  items: SiteNotification[];
  unread: number;
  /** Aktiv Netflix otağı var — client kodlar üçün tez-tez yoxlayır */
  hasNetflix: boolean;
  readAt: string | null;
};

/** "Bitir" xəbərdarlığı bitməyə neçə gün qalmış başlayır */
export const EXPIRING_WINDOW_DAYS = 3;
/** Bitmiş abunəlik neçə gün siyahıda qalır */
export const EXPIRED_SHOW_DAYS = 7;
/** Şifrə dəyişikliyi / yeniləmə nəticəsi neçə gün göstərilir */
export const EVENT_SHOW_DAYS = 14;

const DAY = 24 * 60 * 60 * 1000;

export const NETFLIX_CODE_LABEL: Record<string, string> = {
  netflix_household_code: "Netflix doğrulama kodu",
  netflix_travel: "Netflix müvəqqəti giriş kodu",
  netflix_signin: "Netflix giriş kodu",
  netflix_code_other: "Netflix kodu",
};

export type CrmSubInput = {
  ref: string;
  title: string;
  status: string;
  endDate: string | null;
  daysLeft: number | null;
  passwordInfo?: { lastChangedAt: string | null; changes: { at: string; reason: string }[] } | null;
  /** Netflix otağı: hesabda tanınmayan kabinet adı görünüb (CRM) */
  profileName?: { unknown: { name: string; at: string } | null } | null;
};
export type NetflixCodeInput = {
  id: string;
  refs: string[];
  code: string;
  kind: string;
  profileName: string | null;
  deviceName: string | null;
  receivedAt: string;
  expiresAt: string;
};
export type RenewalInput = {
  id: string;
  ref: string;
  title: string;
  months: number;
  status: string;
  resultEndDate: Date | string | null;
  refundStatus?: string | null;
  completedAt: Date | string | null;
  updatedAt: Date | string;
};
export type SiteSubInput = { id: string; title: string; expiresAt: Date | string; autoRenew: boolean };

export type BuildInput = {
  now: number;
  /** null — nömrə WhatsApp ilə təsdiqlənməyib (CRM datası çəkilmir) */
  verified: boolean;
  crmItems: CrmSubInput[];
  codes: NetflixCodeInput[];
  renewals: RenewalInput[];
  siteSubs: SiteSubInput[];
};

const iso = (v: Date | string | number) => new Date(v).toISOString();
const ms = (v: Date | string | null | undefined) => (v == null ? NaN : new Date(v).getTime());

/** Bakı vaxtı ilə "12.12.2026" */
export function bakuDate(v: Date | string | number): string {
  const d = new Date(new Date(v).getTime() + 4 * 60 * 60 * 1000);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getUTCFullYear()}`;
}

function daysText(d: number): string {
  if (d <= 0) return "bu gün bitir";
  if (d === 1) return "sabah bitir";
  return `${d} gün sonra bitir`;
}

const crmHref = (ref: string) => `/profile/abunelikler?uzat=${encodeURIComponent(ref)}`;

export function buildNotifications(input: BuildInput): SiteNotification[] {
  const { now } = input;
  const out: SiteNotification[] = [];

  if (!input.verified) {
    out.push({
      id: "verify-phone",
      kind: "verify_phone",
      tone: "info",
      title: "Nömrəni təsdiqlə",
      body: "Abunəliklərini, Netflix kodlarını və xəbərdarlıqları görmək üçün WhatsApp nömrəni kodla təsdiqlə.",
      // Sabit köhnə tarix — həmişə "oxunmuş" sayılsın, nişanı daimi yandırmasın.
      at: iso(0),
      href: "/profile/abunelikler",
    });
  }

  const titleByRef = new Map(input.crmItems.map((i) => [i.ref, i.title]));

  // 1) Netflix kodları — yalnız vaxtı keçməyənlər
  for (const c of input.codes) {
    if (!(ms(c.expiresAt) > now)) continue;
    const sub = c.refs.map((r) => titleByRef.get(r)).find(Boolean);
    const who = [c.profileName && `Profil: ${c.profileName}`, c.deviceName].filter(Boolean).join(" · ");
    out.push({
      id: `nfx:${c.id}`,
      kind: "netflix_code",
      tone: "info",
      title: NETFLIX_CODE_LABEL[c.kind] ?? "Netflix kodu",
      body: who || sub || "Netflix hesabına gələn kod",
      at: iso(c.receivedAt),
      href: c.refs[0] ? crmHref(c.refs[0]) : "/profile/abunelikler",
      code: c.code,
      expiresAt: iso(c.expiresAt),
      profileName: c.profileName,
      deviceName: c.deviceName,
    });
  }

  // 2) CRM abunəlikləri — bitir / bitdi / şifrə dəyişdi
  for (const s of input.crmItems) {
    const end = ms(s.endDate);
    if (s.status !== "PENDING" && Number.isFinite(end)) {
      const daysLeft = s.daysLeft ?? Math.ceil((end - now) / DAY);
      if (end > now && daysLeft <= EXPIRING_WINDOW_DAYS) {
        out.push({
          id: `exp:${s.ref}:${s.endDate}`,
          kind: "sub_expiring",
          tone: "warning",
          title: `${s.title} ${daysText(daysLeft)}`,
          body: `Bitmə tarixi: ${bakuDate(end)}. Kəsilməsin deyə saytdan uzada bilərsən.`,
          at: iso(Math.min(now, end - EXPIRING_WINDOW_DAYS * DAY)),
          href: crmHref(s.ref),
        });
      } else if (end <= now && now - end <= EXPIRED_SHOW_DAYS * DAY) {
        out.push({
          id: `end:${s.ref}:${s.endDate}`,
          kind: "sub_expired",
          tone: "danger",
          title: `${s.title} bitdi`,
          body: `${bakuDate(end)} tarixində bitdi. Davam etmək üçün uzat.`,
          at: iso(end),
          href: crmHref(s.ref),
        });
      }
    }
    const pw = ms(s.passwordInfo?.lastChangedAt);
    if (Number.isFinite(pw) && pw <= now && now - pw <= EVENT_SHOW_DAYS * DAY) {
      const reason = s.passwordInfo?.changes.find((c) => Math.abs(ms(c.at) - pw) < 60_000)?.reason;
      out.push({
        id: `pw:${s.ref}:${iso(pw)}`,
        kind: "password_changed",
        tone: "info",
        title: `${s.title} — şifrə dəyişdi`,
        body: reason ? `Səbəb: ${reason}. Yeni şifrə abunəlik kartındadır.` : "Yeni şifrə abunəlik kartındadır.",
        at: iso(pw),
        href: crmHref(s.ref),
      });
    }
  }

  // 2b) Netflix-də kabinet adı dəyişib, sistemdə köhnə qalıb — müştəri özünü tanıyıb kartda düzəldir
  for (const s of input.crmItems) {
    const u = s.profileName?.unknown;
    const at = ms(u?.at);
    if (!u || s.status === "EXPIRED" || !Number.isFinite(at) || now - at > EVENT_SHOW_DAYS * DAY) continue;
    out.push({
      id: `prof:${s.ref}:${u.name}`,
      kind: "profile_name",
      tone: "warning",
      title: `Netflix-də «${u.name}» kabineti səninkidir?`,
      body: "Kabinet adını dəyişmisənsə, saytda da mütləq düzəlt — yoxsa TV təsdiqi gecikir.",
      at: iso(at),
      href: `/profile/abunelikler?bax=${encodeURIComponent(s.ref)}`,
    });
  }

  // 3) Saytdan yeniləmələr
  for (const r of input.renewals) {
    const at = ms(r.completedAt) || ms(r.updatedAt);
    if (!Number.isFinite(at) || now - at > EVENT_SHOW_DAYS * DAY) continue;
    if (r.status === "SUCCESS") {
      out.push({
        id: `ren:${r.id}`,
        kind: "renewal_done",
        tone: "success",
        title: `${r.title} uzadıldı`,
        body: r.resultEndDate
          ? `${r.months} ay əlavə olundu. Yeni bitmə tarixi: ${bakuDate(r.resultEndDate)}.`
          : `${r.months} ay əlavə olundu.`,
        at: iso(at),
        href: crmHref(r.ref),
      });
    } else if (r.status === "FAILED") {
      out.push({
        id: `ren:${r.id}`,
        kind: "renewal_failed",
        tone: "danger",
        title: `${r.title} uzadılmadı`,
        body:
          r.refundStatus === "WALLET"
            ? "Ödəniş balansına qaytarıldı."
            : "Ödəniş geri qaytarılacaq — sualın varsa WhatsApp-dan yaz.",
        at: iso(at),
        href: crmHref(r.ref),
      });
    }
  }

  // 4) Saytdan alınan abunəliklər (PS Plus / EA Play …)
  for (const s of input.siteSubs) {
    const end = ms(s.expiresAt);
    if (!Number.isFinite(end) || end <= now) continue;
    const daysLeft = Math.ceil((end - now) / DAY);
    if (daysLeft > EXPIRING_WINDOW_DAYS) continue;
    out.push({
      id: `sexp:${s.id}:${iso(end)}`,
      kind: "sub_expiring",
      tone: "warning",
      title: `${s.title} ${daysText(daysLeft)}`,
      body: s.autoRenew
        ? `Bitmə tarixi: ${bakuDate(end)}. Avtomatik uzatma açıqdır — balansda kifayət qədər pul olsun.`
        : `Bitmə tarixi: ${bakuDate(end)}.`,
      at: iso(Math.min(now, end - EXPIRING_WINDOW_DAYS * DAY)),
      href: `/profile/abunelikler#abunelik-site-${s.id}`,
    });
  }

  // Netflix kodları həmişə yuxarıda (canlı), qalanı yenidən köhnəyə
  return out.sort((a, b) => {
    const ac = a.kind === "netflix_code" ? 1 : 0;
    const bc = b.kind === "netflix_code" ? 1 : 0;
    if (ac !== bc) return bc - ac;
    return ms(b.at) - ms(a.at);
  });
}

export function countUnread(items: SiteNotification[], readAt: string | Date | null): number {
  const r = readAt == null ? -Infinity : ms(readAt);
  return items.filter((n) => n.kind !== "verify_phone" && ms(n.at) > r).length;
}
