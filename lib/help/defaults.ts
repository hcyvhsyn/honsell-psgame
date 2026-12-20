import type { HelpAction, HelpCategory, HelpDevice, HelpService } from "./shared";

/**
 * Başlanğıc məzmun — admin "Hazır qaralamaları əlavə et" basanda PASSİV yaranır (slug-a görə, mövcudlara
 * toxunmur). Mətnlər öz proseslərimizdən götürülüb (CRM aktivləşmə mesajları, "Necə daxil olum?", Netflix kodu
 * bloku, CRM `streaming_slot_problem`). Ekran yazıları (`screenText`) yalnız axtarış üçün açar sözlərdir — admin
 * real ekran görüntüsü + video əlavə edib aktiv etməzdən əvvəl yoxlamalıdır.
 */
export type HelpArticleSeed = {
  slug: string;
  service: HelpService;
  devices: HelpDevice[];
  kinds: string[];
  category: HelpCategory;
  title: string;
  screenText: string | null;
  steps: string[];
  action: HelpAction | null;
  needsSupport: boolean;
};

export const DEFAULT_HELP_ARTICLES: HelpArticleSeed[] = [
  {
    slug: "netflix-tv-ev-kodu",
    service: "netflix",
    devices: ["TV"],
    kinds: ["SLOT"],
    category: "CODE",
    title: "TV «Netflix Evi» deyir, kod istəyir",
    screenText: "Netflix Household · Netflix Hanesi · Watch temporarily · I'm traveling · Geçici olarak izle",
    steps: [
      "TV ekranında «Müvəqqəti izlə» (Watch temporarily / Geçici olarak izle) seçimini seç.",
      "Kodu e-poçta göndərməyi seç — kod hesabın poçtuna gəlir, biz onu avtomatik sayta ötürürük.",
      "Aşağıdakı «Netflix kodu» blokunu aç — 4 rəqəmli kod adətən 20–40 saniyəyə orada görünür.",
      "Kodu TV-yə yaz. Kod qısa müddət etibarlıdır — gecikdinsə, TV-dən yenisini istə.",
      "«Netflix Evini yenilə» (Update Netflix Household) düyməsinə yalnız Netflix kartında «Bizə yazmadan özün aç» yazılıbsa bas — o hesablarda sistem özü təsdiqləyir. Yazılmayıbsa BASMA: o, bütün hesaba təsir edir.",
    ],
    action: "NETFLIX_CODE",
    needsSupport: false,
  },
  {
    slug: "netflix-kod-isteyir",
    service: "netflix",
    devices: ["PHONE", "COMPUTER", "TABLET"],
    kinds: ["SLOT"],
    category: "CODE",
    title: "Netflix təsdiq kodu istəyir",
    screenText: "kod · code · doğrulama kodu · verification code",
    steps: [
      "Netflix kodu hara göndərsin soruşursa, e-poçtu seç.",
      "Aşağıdakı «Netflix kodu» blokunu aç — kod adətən 20–40 saniyəyə orada görünür.",
      "Kodu Netflix-ə yaz.",
      "2–3 dəqiqədə kod görünməsə, «Kömək lazımdır» düyməsi ilə bizə yaz.",
    ],
    action: "NETFLIX_CODE",
    needsSupport: false,
  },
  {
    slug: "netflix-sifre-yanlisdir",
    service: "netflix",
    devices: [],
    kinds: ["SLOT"],
    category: "LOGIN",
    title: "«Şifrə yanlışdır» deyir / hesabdan çıxış edildi",
    screenText: "Incorrect password · Yanlış parola · Şifrə yanlışdır · signed out",
    steps: [
      "Abunəliklərim → Netflix kartında «Giriş məlumatları»nı aç — şifrə dəyişibsə, yenisi orada yazılıb.",
      "«Şifrə son dəfə dəyişib» sətrində nə vaxt və niyə dəyişdiyini görəcəksən.",
      "Şifrəni «Kopyala» ilə götür və yenidən daxil ol — əl ilə yazanda böyük/kiçik hərfə diqqət et.",
      "Şifrəni, e-poçtu və hesab ayarlarını dəyişmə — hesab ortaqdır.",
    ],
    action: "CREDENTIALS",
    needsSupport: false,
  },
  {
    slug: "netflix-profil-pin",
    service: "netflix",
    devices: [],
    kinds: ["SLOT"],
    category: "PROFILE",
    title: "Profil PIN istəyir / profilimi tapmıram",
    screenText: "PIN · Profile lock · Kim izləyir · Who's watching",
    steps: [
      "Abunəliklərim → Netflix kartında «Giriş məlumatları»nda profil adın və PIN-in yazılıb.",
      "«Kim izləyir?» ekranında öz profilini seç və PIN-i yaz.",
      "Yalnız öz profilindən istifadə et — digər profillər başqa müştərilərindir.",
      "Profilin siyahıda yoxdursa, başqa profilə keçmə — bizə yaz, düzəldək.",
    ],
    action: "CREDENTIALS",
    needsSupport: false,
  },
  {
    slug: "netflix-abunelik-bitib",
    service: "netflix",
    devices: [],
    kinds: [],
    category: "SUBSCRIPTION",
    title: "Hesab açılmır — abunəliyin bitib ola bilər",
    screenText: "membership · üyelik · abunəlik bitib",
    steps: [
      "Abunəliklərim-də kartın sağında neçə gün qaldığına bax.",
      "«Bitib» yazılıbsa, kartda müddəti seç və «Kartla ödə» bas — otaq dərhal uzanır.",
      "Uzadandan sonra tətbiqdən çıx və «Giriş məlumatları» ilə yenidən daxil ol.",
    ],
    action: "RENEW",
    needsSupport: false,
  },
  {
    slug: "spotify-premium-gorunmur",
    service: "spotify",
    devices: [],
    kinds: ["FAMILY"],
    category: "LOGIN",
    title: "Spotify Premium görünmür / ailə dəvəti gəlməyib",
    screenText: "Spotify Free · Premium Family · invite · dəvət",
    steps: [
      "Abunəliklərim → Spotify kartında «Giriş məlumatları» varsa, həmin e-poçt və şifrə ilə daxil ol.",
      "Giriş məlumatı yoxdursa, e-poçtuna gələn ailə planı dəvətini aç və «Qəbul et» bas (spam qovluğunu da yoxla).",
      "Spotify tətbiqini tam bağla və yenidən aç.",
      "Hesab ailə planının üzvüdür — ünvanı və plan ayarlarını dəyişmə.",
    ],
    action: "CREDENTIALS",
    needsSupport: false,
  },
  {
    slug: "youtube-premium-gorunmur",
    service: "youtube",
    devices: [],
    kinds: ["FAMILY"],
    category: "LOGIN",
    title: "YouTube Premium aktiv deyil / dəvət gəlməyib",
    screenText: "YouTube Premium · family · ailə · invite",
    steps: [
      "Gmail-inə gələn YouTube ailə planı dəvətini aç və «Qəbul et» bas (spam qovluğunu da yoxla).",
      "YouTube-a həmin Gmail hesabı ilə daxil ol — Premium həmin hesabda aktiv olur.",
      "Başqa Gmail ilə daxil olmusansa, hesabı dəyiş.",
    ],
    action: null,
    needsSupport: false,
  },
  {
    slug: "ps-plus-oyunlar-acilmir",
    service: "playstation",
    devices: ["CONSOLE"],
    kinds: [],
    category: "PLAYBACK",
    title: "PS Plus oyunları açılmır / abunəlik görünmür",
    screenText: "PlayStation Plus · lisenziya · license · Restore licenses",
    steps: [
      "Konsolda abunəliyin olduğu hesabla daxil olduğuna əmin ol — hesab Abunəliklərim-də kartda yazılıb.",
      "Lisenziyaları bərpa et: PS5 — Parametrlər → İstifadəçilər və hesablar → Digər → Lisenziyaları bərpa et; PS4 — Parametrlər → Hesabın idarə olunması → Lisenziyaları bərpa et.",
      "Konsolu yenidən başlat və oyunu yenidən aç.",
    ],
    action: null,
    needsSupport: false,
  },
  {
    slug: "odenis-kecdi-uzanmadi",
    service: "general",
    devices: [],
    kinds: [],
    category: "SUBSCRIPTION",
    title: "Ödəniş etdim, abunəlik uzanmayıb",
    screenText: "ödəniş · payment · uzatma",
    steps: [
      "Abunəliklərim səhifəsini yenilə — kartda «Uzadılır…» yazılıbsa, yeniləmə emal olunur.",
      "Təsdiq WhatsApp-a gəlir. Netflix otağı və Family dərhal, qalanları bir az sonra uzanır.",
      "Kartdan pul tutulub, amma 1 saat keçib və abunəlik uzanmayıbsa — bizə yaz.",
    ],
    action: "RENEW",
    needsSupport: false,
  },
];
