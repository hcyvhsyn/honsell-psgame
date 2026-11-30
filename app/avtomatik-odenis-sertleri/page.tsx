import type { Metadata } from "next";
import Link from "next/link";
import { BellRing, CreditCard, Mail, MessageCircle, Repeat, ShieldCheck } from "lucide-react";
import SiteFooter from "@/components/SiteFooter";
import SiteHeaderServer from "@/components/SiteHeaderServer";
import { SITE_NAME } from "@/lib/site";
import { AUTO_RENEW_DAYS_BEFORE, AUTO_RENEW_GRACE_DAYS } from "@/lib/abunelik/autoRenewShared";
import { CARD_NOTICE_DAYS_BEFORE } from "@/lib/savedCards/shared";
import { CART_SERVICE_FEE_PCT } from "@/lib/cartServiceFee";
import { EPOINT_MIN_CHARGE_AZN_CENTS } from "@/lib/cartLimits";
import { supportWhatsAppHref } from "@/lib/supportContact";

/**
 * Kartın yadda saxlanması və abunəliklərin avtomatik uzadılması şərtləri. Razılıq checkbox-ları
 * (lib/savedCards/shared.ts) bu səhifəyə istinad edir — mətni ciddi dəyişəndə orada razılıq versiyasını artır.
 * Rəqəmlər (gün, faiz, minimum) koddakı sabitlərdən gəlir ki, səhifə ilə real davranış ayrılmasın.
 */
const description =
  "Honsell-də kartın yadda saxlanması və abunəliklərin kartdan avtomatik uzadılması qaydaları: razılıq, xəbərdarlıq, ləğv və geri qaytarma.";

export const metadata: Metadata = {
  title: "Avtomatik ödəniş şərtləri",
  description,
  alternates: { canonical: "/avtomatik-odenis-sertleri" },
  openGraph: {
    title: "Avtomatik ödəniş şərtləri | Honsell Store",
    description,
    url: "/avtomatik-odenis-sertleri",
    type: "website",
  },
};

const updatedAt = "30 noyabr 2026";
const minAzn = (EPOINT_MIN_CHARGE_AZN_CENTS / 100).toFixed(0);

const sections: { title: string; items: string[] }[] = [
  {
    title: "1. Xidmət nədir",
    items: [
      "Avtomatik uzatma — abunəliyiniz bitməyə yaxın hər dəfə yenidən ödəniş etmədən uzadılması üçün sizin açdığınız seçimdir. Ödəniş mənbəyi Honsell balansınız və ya yadda saxladığınız bank kartı ola bilər.",
      "Avtomatik uzatma yalnız siz Profil → Abunəliklərim bölməsində onu konkret abunəlik üçün açdıqda işləyir. Heç bir abunəlik özbaşına avtomatik uzadılmır.",
    ],
  },
  {
    title: "2. Kartın yadda saxlanması",
    items: [
      "Kart məlumatlarını Honsell saytında deyil, ödəniş tərəfdaşımız Epoint-in və bankınızın təhlükəsiz səhifəsində daxil edirsiniz; bank kartı 3-D Secure ilə təsdiqləyir. Bu addımda abunəlik üçün pul tutulmur.",
      "Honsell kart nömrəsini, CVV kodunu və kartın son istifadə tarixini görmür və saxlamır. Bizdə yalnız Epoint-in verdiyi kart identifikatoru, maskalanmış nömrə (ilk 6 və son 4 rəqəm) və kartın adı saxlanılır.",
      "Yalnız sizə məxsus və ya istifadəsinə qanuni icazəniz olan kartı əlavə edin.",
      "Bir hesabda eyni anda ən çox 3 kart saxlamaq olar. Kartı istənilən vaxt Abunəliklərim → Kartlarım bölməsindən silə bilərsiniz — silinən kart bir daha istifadə olunmur.",
    ],
  },
  {
    title: "3. Avtomatik ödənişə razılıq",
    items: [
      "Kartdan avtomatik ödəniş hər abunəlik üçün AYRICA razılıqla açılır. Razılıq mətnində abunəlik, uzatma müddəti, kartdan tutulacaq məbləğ, kart və tutma vaxtı göstərilir; razılıq qutusu əvvəlcədən işarələnmir.",
      `Məbləğ abunəliyin qiyməti üstəgəl ${CART_SERVICE_FEE_PCT}% xidmət haqqıdır. Cəmi ${minAzn} ₼-dan azdırsa, ödəniş sisteminin minimumuna görə kartdan ${minAzn} ₼ tutulur və fərq Honsell balansınıza yazılır.`,
      `Ödəniş abunəliyin bitmə tarixindən ${AUTO_RENEW_DAYS_BEFORE} gün əvvəl tutulur və abunəlik seçdiyiniz müddətə uzadılır — yeni müddət köhnə bitmə tarixinin üstünə gəlir, gün itmir.`,
      "Razılığın verildiyi an, razılıq mətninin versiyası və IP ünvanı mübahisə halında sübut kimi saxlanılır.",
    ],
  },
  {
    title: "4. Xəbərdarlıq və qəbz",
    items: [
      `Hər ödənişdən əvvəl — adətən bitmə tarixindən ${CARD_NOTICE_DAYS_BEFORE} gün əvvəl, istənilən halda tutmadan ən azı 1 gün əvvəl — WhatsApp-a məbləğ, kart və ləğv linki olan xəbərdarlıq göndərilir. Xəbərdarlıq göndərilə bilməyibsə ödəniş tutulmur.`,
      "Ödəniş tutulduqdan sonra WhatsApp-a qəbz göndərilir: məbləğ, kart, sifariş nömrəsi və yeni bitmə tarixi. Bütün ödənişlər profilinizdə də görünür.",
      "Ödəniş alınmadıqda səbəbi və nə edə biləcəyiniz barədə bildiriş göndərilir.",
    ],
  },
  {
    title: "5. Qiymət dəyişikliyi",
    items: [
      "Abunəliyin qiyməti razılıq verdiyiniz məbləğdən baha olarsa, kartınızdan pul TUTULMUR — sizə yeni qiymət barədə bildiriş göndərilir və avtomatik ödəniş yalnız yeni məbləği təsdiqlədikdən sonra davam edir.",
      "Qiymət ucuzlaşarsa, kartdan aşağı (cari) məbləğ tutulur.",
    ],
  },
  {
    title: "6. Ləğv etmək",
    items: [
      "Avtomatik uzatmanı istənilən vaxt Abunəliklərim səhifəsində abunəliyin «Avtomatik uzat» açarı ilə söndürə və ya ödəniş üsulunu dəyişə bilərsiniz. Xəbərdarlıq mesajındakı link sizi birbaşa həmin abunəliyə aparır.",
      "Növbəti ödənişin tutulmaması üçün söndürmə tutma tarixindən əvvəl edilməlidir. Artıq tutulmuş ödəniş üçün 7-ci bəndə baxın.",
      "Kartı silsəniz, həmin kartla açıq olan bütün avtomatik uzatmalar dərhal söndürülür.",
    ],
  },
  {
    title: "7. Geri qaytarma",
    items: [
      "Ödəniş tutulub, lakin abunəlik uzadıla bilməyibsə (texniki səbəb, abunəlik artıq mövcud deyil və s.), ödənilən məbləğ tam qaytarılır.",
      "Avtomatik ödənişdən sonra abunəliyinizin əvvəlki bitmə tarixinə qədər (yəni yeni müddət başlamamış) bizə yazsanız, uzatma ləğv edilir və ödəniş tam qaytarılır.",
      "Yeni müddət başladıqdan sonra rəqəmsal xidmət göstərilmiş sayılır və Geri qaytarma siyasətimizə uyğun olaraq geri qaytarılmır.",
      "Geri ödəniş ödənişin edildiyi karta (müddəti bankınızdan asılıdır) və ya istəyinizlə Honsell balansınıza edilir.",
    ],
  },
  {
    title: "8. Ödəniş alınmadıqda",
    items: [
      `Keçici səbəbdən (kartda vəsait yoxdur, limit aşılıb, bank cavab vermir) alınmayan ödəniş abunəliyin bitmə tarixindən ${AUTO_RENEW_GRACE_DAYS} gün sonrayadək gündə ən çox bir dəfə yenidən cəhd olunur.`,
      "Bank kartı qəti rədd edərsə (kartın müddəti bitib, kart bloklanıb, ödəniş sizin istəyinizlə bankda dayandırılıb), kart avtomatik deaktiv edilir və bir daha cəhd olunmur.",
      "Bu halda abunəliyinizi Abunəliklərim səhifəsindən «Uzat» düyməsi ilə özünüz uzada bilərsiniz.",
    ],
  },
  {
    title: "9. Məlumatlar",
    items: [
      "Kart identifikatoru və razılıq qeydləri yalnız avtomatik ödənişi həyata keçirmək, sizə bildiriş göndərmək və mübahisəli halları araşdırmaq üçün istifadə olunur və üçüncü tərəflərə satılmır.",
      "Ətraflı məlumat üçün Məxfilik siyasətinə baxın.",
    ],
  },
  {
    title: "10. Şərtlərin dəyişməsi",
    items: [
      "Bu şərtlərdə dəyişiklik olduqda səhifədə yeni tarix göstərilir. Dəyişiklik avtomatik ödənişin məbləğinə və ya qaydasına təsir edərsə, avtomatik ödəniş yalnız yeni razılığınızdan sonra davam edir.",
    ],
  },
];

const highlights = [
  { icon: CreditCard, title: "Kart nömrəsi bizdə yoxdur", text: "Kart Epoint-də saxlanılır, bizdə yalnız •••• 1234." },
  { icon: BellRing, title: "Əvvəlcədən xəbər", text: "Hər ödənişdən əvvəl WhatsApp-a məbləğ və ləğv linki." },
  { icon: Repeat, title: "İstənilən vaxt söndür", text: "Bir açar — Abunəliklərim səhifəsində." },
];

export default function AutoPaymentTermsPage() {
  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <SiteHeaderServer />

      <section className="site-container py-10 lg:py-14">
        <div className="max-w-4xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-violet-400/25 bg-violet-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-violet-200">
            <ShieldCheck className="h-3.5 w-3.5" />
            Avtomatik ödəniş
          </span>
          <h1 className="mt-5 text-4xl font-black tracking-tight text-white sm:text-5xl">
            Kartın yadda saxlanması və avtomatik ödəniş şərtləri
          </h1>
          <p className="mt-5 text-base leading-8 text-zinc-300">
            Bu səhifə {SITE_NAME} abunəliklərinin balansdan və ya yadda saxlanmış kartdan avtomatik uzadılması
            qaydalarını izah edir. Avtomatik ödənişi açmaqla bu şərtləri qəbul etmiş olursunuz.
          </p>
          <p className="mt-3 text-sm text-zinc-500">Son yenilənmə: {updatedAt}</p>
        </div>
      </section>

      <section className="site-container grid gap-5 pb-12 lg:grid-cols-3">
        {highlights.map((h) => (
          <article key={h.title} className="rounded-2xl border border-white/10 bg-white/[0.035] p-5">
            <h.icon className="h-6 w-6 text-violet-200" />
            <h2 className="mt-4 text-lg font-bold text-white">{h.title}</h2>
            <p className="mt-2 text-sm leading-6 text-zinc-400">{h.text}</p>
          </article>
        ))}
      </section>

      <section className="site-container pb-14">
        <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
          <aside className="h-fit rounded-2xl border border-white/10 bg-zinc-900/45 p-6">
            <MessageCircle className="h-7 w-7 text-violet-200" />
            <h2 className="mt-4 text-2xl font-black text-white">Sual və ya ləğv?</h2>
            <p className="mt-3 text-sm leading-7 text-zinc-400">
              Tutulmuş ödənişi geri qaytarmaq və ya avtomatik ödənişlə bağlı hər hansı sual üçün bizə yazın.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <a
                href={supportWhatsAppHref("Salam! Avtomatik ödənişlə bağlı sualım var.")}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-500"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </a>
              <a
                href="mailto:info@honsell.site"
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-4 text-sm font-bold text-white transition hover:bg-white/[0.09]"
              >
                <Mail className="h-4 w-4" />
                info@honsell.site
              </a>
            </div>
          </aside>

          <div className="space-y-5">
            {sections.map((section) => (
              <section key={section.title} className="rounded-2xl border border-white/10 bg-zinc-900/45 p-6">
                <h2 className="text-xl font-black text-white">{section.title}</h2>
                <ul className="mt-4 space-y-3 text-sm leading-6 text-zinc-400">
                  {section.items.map((item) => (
                    <li key={item} className="flex gap-3">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-300" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </section>

      <section className="site-container pb-16">
        <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-zinc-900/80 to-zinc-950 p-6 text-sm leading-7 text-zinc-400">
          <p>
            Əlaqəli sənədlər:{" "}
            <Link href="/mexfilik-siyaseti" className="font-semibold text-white hover:text-violet-200">
              Məxfilik siyasəti
            </Link>{" "}
            ·{" "}
            <Link href="/geri-qaytarma-siyaseti" className="font-semibold text-white hover:text-violet-200">
              Geri qaytarma siyasəti
            </Link>
          </p>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
