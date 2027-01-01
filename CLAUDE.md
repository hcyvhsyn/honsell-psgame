# CLAUDE.md

Honsell PS Store — Next.js (App Router) + Prisma + Postgres (local Docker, pgvector).
Öz serverində `next start` ilə işləyir (Vercel deyil). Media Cloudflare R2 → `honsell.site/cdn` proxy-si (aşağıya bax).

---

# Səhifə konteyneri (HƏR YENİ SƏHİFƏDƏ RİAYƏT ET)

Navbar qabığı, footer və səhifədəki bütün bloklar **eyni şaquli xəttdə** oturmalıdır.
Tək həqiqət mənbəyi [app/globals.css](app/globals.css) başındakı tokenlərdir:

```css
:root { --site-max-width: 80rem; --site-gutter: 1rem; }   /* sm: 1.5rem, lg: 2rem */
.site-container { width:100%; max-width:var(--site-max-width);
                  margin-inline:auto; padding-inline:var(--site-gutter); }
```

**Qayda:** hər üst səviyyə blok ya `site-container` sinfi ilə, ya da onunla bit-bərabər
olan `mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8` ilə sarınır. Yeni səhifə yazanda
**`site-container`** işlət — 90+ köhnə blok hələ Tailwind variantındadır, ikisi eyni
həndəsəni verir, ona görə qarışıq olması problem deyil.

- **Şaquli boşluq konteynerdən kənarda / üstündə** verilir (`py-*` eyni elementə əlavə
  oluna bilər), **üfüqi padding ƏLAVƏ ETMƏ** — `site-container px-4` yazsan blok
  navbar-dan içəri sürüşür.
- **Öz `max-w-[1360px]` / `max-w-[96rem]` kimi dəyər uydurma.** Belə "bir az daha geniş"
  bloklar məhz bu problemi yaradırdı (footer 1320px, navbar 1280px, bloklar 1280−32px —
  üç fərqli kənar xətti).
- **Fon tam-enli, məzmun konteynerdə.** Rəngli/gradient zolaq lazımdırsa xarici
  `<section>` tam en olsun, içəridəki `<div className="site-container">` məzmunu tutsun.
- **Dar oxunuş bloku istisnadır** — `max-w-3xl`/`max-w-5xl` mətn bölmələri qəsdən
  daralır; onlar konteynerin **içində** mərkəzləşir, konteyneri əvəz etmir.
- **CSS Module-dan** ([SiteFooter.module.css](components/SiteFooter.module.css) kimi)
  Tailwind sinfi işlətmək olmur → birbaşa `var(--site-max-width)` / `var(--site-gutter)`
  oxu, rəqəm yazma.
- Navbar ([SiteHeader.tsx](components/SiteHeader.tsx)) və footer artıq bu tokenlərə
  bağlıdır. Konteyner enini dəyişmək lazımdırsa **yalnız `:root` tokenini** dəyiş —
  navbar, footer və bütün səhifələr birlikdə sürüşür.

**Alt menyu boşluğu qlobaldır.** `MobileBottomNav` (fixed, `xl:hidden`) 1280px-dən dar hər
ekranda — iPad daxil — görünür. Footer-li səhifədə boşluğu footer verir, footer-siz səhifədə
`body:has(.honsell-mobile-bottom-nav):not(:has(.honsell-site-footer))` ([app/globals.css](app/globals.css)).
Yeni səhifəyə bunun üçün `pb-24` və s. **əlavə etmə**; `SiteFooter`-dən `honsell-site-footer` sinfini silmə.

⚠️ Navbar-ın daxili padding-i (`px-4 md:px-5 xl:px-6`) qabığın **içindədir** — o, kartın
sərhədini yerindən tərpətmir. Hizalanma meyarı qabığın **kənarı**dır, loqonun yeri yox.

---

# Performans — donma qaydaları (2026-10, ölçülüb)

Sayt telefonda donurdu; səbəb JS/server DEYİL (TBT ≈ 0, TTFB 0.1–0.3s), **GPU və
ağır şəkillər** idi. Ölçmə: `/oyunlar` mobil — blur elementi 142 → 2, şəkil 5.4 MB →
2.0 MB, daimi animasiya 7 → 0. Yeni kod yazanda bunları POZMA:

- **Təkrarlanan kartda / şəkil üstündə `backdrop-blur` YOX.** Hər nişan scroll-da
  hər kadr arxasındakı şəkli yenidən bulanıqlaşdırır (kataloqda 24 kart × 6). Əvəzinə
  yarımşəffaf tünd fon (`bg-black/60`). Yapışqan/`fixed` elementdə də (navbar, alt
  menyu, Reels yazısı) — navbar-da desktop `blur(12px)`, toxunmalı cihazda
  (`@media (hover: none) and (pointer: coarse)`) blur yoxdur, fon 94% tutqundur.
- **Daimi (`infinite`) dekorativ animasiya YOX**, xüsusən `filter`/`background-position`/
  `box-shadow` animasiya edən. Navbar ikonları yalnız hover-də "pop" edir. Lazımdırsa
  yalnız `transform`/`opacity` və `ScrollAnimationManager` (`data-scroll-anim`) ilə
  ekrandan çıxanda dayansın. Köhnə `html.is-scrolling *` yaması SİLİNİB — hər scroll
  başı/sonu bütün sənədin üslubunu yenidən hesablatdırırdı; geri qaytarma.
- **PS Store qapaqları `psStoreSizedUrl(url, en)` ilə** ([lib/cdnImage.ts](lib/cdnImage.ts)):
  `image.api.playstation.com` `?w=` ilə özü ölçüləndirir (1024px/324 KB → 592px/112 KB),
  Node optimizer-inə yük yoxdur. Pillələr: 370/444/592/764. `ProductImage`-də `psWidth`.
  `GameCard`-da qapaq TƏKDİR — arxadakı `blur-xl` nüsxə silinib.
- **`public/`-a böyük fayl qoyma.** `bronze/silver/gold/diamond.svg` hər biri 2.2 MB
  idi (80px ikonun içində base64 raster), `mascote.png` 1.4 MB — indi `.webp`
  (~8–10 KB). Köhnə fayllar qalıb, kod onları yükləmir.
- **Saniyəlik taymer üçün `useSecondTicker`** ([lib/useSecondTicker.ts](lib/useSecondTicker.ts)) —
  bütün səhifəyə TƏK `setInterval`; hər kartın öz taymeri olmasın.
- Skeleton (`honsell-img-skeleton`) `opacity` nəbzidir, `background-position` yox.
- **Oyun sorğusunda `SELECT *` / `select`-siz `findMany` YAZMA** — `Game.embedding` (512 Float) hər sətrə
  gəlir. `/endirimler` belə ~10k sətir çəkirdi → hər açılış ~24 s (2026-11). Kart üçün `GAME_CARD_SELECT` /
  `GAME_CARD_COLUMNS_SQL` ([lib/gameCardMapper.ts](lib/gameCardMapper.ts)); böyük siyahını sıralamaq lazımdırsa
  keşdə yalnız `[id, açar]` saxla, səhifənin kartlarını ayrıca çək (bax [app/endirimler/page.tsx](app/endirimler/page.tsx)).

# Müştəri UI qaydaları (2026-11 UX təmizliyi)

- **Oyun adı göstərmədə `displayGameTitle`** ([lib/gameTitle.ts](lib/gameTitle.ts), test `npm run test:gametitle`):
  PS Store TR adının sonundakı "PS4™ ve PS5™" kəsilir (platforma nişandadır), qalan "ve" → "və". `buildGameCard`,
  oyun səhifəsi (h1, səbət), flash deal və bannerlər işlədir. DB `title`-ı DƏYİŞMƏ — axtarış, sürüm qruplaşdırması
  və SEO meta xam adla işləyir.
- **Xidmət paketinin adı müştəriyə `serviceProductTitle`** ([lib/serviceProductTitle.ts](lib/serviceProductTitle.ts), test
  `npm run test:servicetitle`): DB `ServiceProduct.title` bəzən xam koddur ("NETFLIX_VVIP 1 ay" — admin cədvəli StreamingPlatform
  sətri olmayan Netflix planına belə ad yazırdı, müştəri sifarişlərdə kodu görürdü, 2026-11). Netflix adı metadata-dan qurulur
  ("Netflix Standart (öz hesab) · 1 ay"), qalanlarda xam kod oxunaqlı ada çevrilir. Sifarişlər, profil, Abunəliklərim, rəy,
  CRM-in sayt hesabı görünüşü və checkout snapshot-u bunu işlədir — yeni müştəri görünüşündə də `.title`-ı birbaşa göstərmə.
- **Valyuta UI-da `₼`**, "AZN" yox (cümlə içində "5 AZN-dən" kimi şəkilçili prozaya toxunulmur). Müraciət **"sən"**.
- **Üzən AI düyməsi** (`AskAiFloat`, `.honsell-ai-float`): "Birlikdə tapaq" tooltip-i sessiyada bir dəfə, yalnız
  xl+. `globals.css`: səbət toast-ı açıq olanda gizlənir, `body[data-sticky-buy="1"]` olanda yuxarı qalxır.
- **Oyun səhifəsi**: telefonda qapaq kiçik və başlığın yanındadır ki, qiymət kartı (`#game-buy-box`) ilk ekrana
  düşsün; kart ekrandan çıxanda [StickyBuyBar](app/oyunlar/[slug]/StickyBuyBar.tsx) (< lg, alt menyunun üstündə).
  "PS Store-da bax" linki YOXDUR (müştərini Sony-yə göndərirdi). Referal sətri kataloq kartında YOX, yalnız burada.
- **Ana səhifə sırası** (2026-12): banner → güvən zolağı ([HomeTrustBar](components/HomeTrustBar.tsx) — nazik, yalnız real
  rəqəmlər) → **Abunəliklər** (hədiyyə kartları, aşağıda "Hədiyyə kartları") → dəstlər → flash deal → Populyar oyunlar
  (`fetchPopularGameCards`, lib/popularity sırası) → **Film və seriallar** karuseli → rəylər (yığcam, `TestimonialsRail compact`,
  filtr/səhifələmə `/reyler`-dədir) → FAQ (birinci cavab həqiqətən satılan xidmətlərdən qurulur). "Niyə biz" kartları və
  `SectionFlowDivider` zolaqları qəsdən çıxarılıb.
- **Profil menyusu — 9 bənd** ([ProfileSidebar](components/ProfileSidebar.tsx)): Ümumi baxış, Sifarişlər, Abunəliklərim,
  Kömək, Balans, PSN hesablarım, Favorilər, Referallar, Hesab məlumatları (+ "Qutu açılışları" yalnız tarixçəsi olana).
  Telefonda tək sətirlik üfüqi lentdir (`<aside>`-dakı `min-w-0` VACİBDİR — yoxsa lent grid-i ≈1150px-ə uzadıb
  səhifəni yana sürüşdürür) və "Çıxış" orada da var. Birləşdirilmiş köhnə ünvanlar yönləndirilir:
  `/profile/subscriptions` → `/profile/abunelikler` (e-poçtlar), `/profile/hediyye-kart` → `/profile/wallet#hediyye-kart`
  (admin çatdırılma e-poçtu), `/profile/accounts` → `/profile/profiles`. Yeni profil səhifəsi →
  [ProfilePageHeader](components/profile/ProfilePageHeader.tsx) + açıq/qaranlıq sinifləri birlikdə yaz.
- **Abunəliklərim** (`/profile/abunelikler`, 2026-11 redizayn): sıra — **xülasə** (`SubscriptionSummary`: ən təcili
  abunəlik "Netflix 4 gün sonra bitir → Uzat" + saylar; "avtomatik uzanacaq" yalnız balans çatanda) → **BÜTÜN aktiv
  abunəliklər bir siyahıda** — saytdan alınanlar ([SiteSubscriptions](app/profile/abunelikler/SiteSubscriptions.tsx)
  `siteCardSlots` — server-də render olunmuş kart node-ları) + WhatsApp ilə alınanlar (CRM) `AbunelikClient mode="profile"`-da
  qarışıq: hazırlananlar → aktivlər (ən tez bitən yuxarıda) → bitmişlər. CRM-ə ötürülmüş sayt sifarişinin kartı
  (`metadata.crmSyncedAt`) CRM siyahısı yüklənəndə gizlənir — dublikat olmasın. Hər kartda **"Problem var?"** (2026-12-dən
  birbaşa WhatsApp DEYİL — kartın abunəliyi seçilmiş halda **Profil → Kömək**-ə aparır, aşağıya bax) və **"Necə daxil olum?"** (`crmLoginGuide` —
  növə görə 2–4 addım, CRM aktivləşmə mesajlarına uyğun) → bütün bitmişlər bir `<details>` blokunda → ən aşağıda **"Yeni abunəlik" — satdığımız BÜTÜN xidmətlər** ([ServiceCatalog](app/profile/abunelikler/ServiceCatalog.tsx):
  Netflix, Spotify, YouTube, Prime Video, HBO Max, PS Plus, EA Play). Saytda satılmayan xidmət (streaming üçün admin
  "Saytda satılır" — `isStreamingSlugOpen`) bağlı səhifəyə yox, hazır mətnli WhatsApp-a aparır. Yeni xidmət = `SERVICES`-ə sətir. Kart qabığı **`honsell-glow-card`** (globals.css — navbar-ın
  bənövşəyi çərçivə + kölgəsi, blur-suz; `bg-*`/`border-*` ilə üst-üstə yazma). Ortaq hissələr
  [subscriptionUi](components/profile/subscriptionUi.tsx): brend ikonu, sağda iri "N gün qalıb". Yeniləmə düyməsi **"Uzat"**
  adlanır ("Yenilə" siyahını təzələyən düymə ilə qarışırdı); xidmət haqqı düymənin altında bir sətirdir — silmə.
- **Abunəliklərim başlığında** "Kömək" və "Yeni abunəlik" (`#yeni-abunelik` — `ServiceCatalog`) qısayolları var (2026-12).
  Kartın üstündə **`CardIssueNotice`**: CRM slotu "problemli" işarələyibsə (`problem`) və ya karta aid açıq müraciət
  (`tickets[].refs`) varsa — "hesabda problem var, yeni kabinet veriləcək / üzərində işləyirik, № PRB-…".
- **Kartda "Rəy yaz"** (2026-12, [SubscriptionReview](components/abunelik/SubscriptionReview.tsx), qaydalar
  [lib/subscriptionReviewShared.ts](lib/subscriptionReviewShared.ts) + server [lib/subscriptionReview.ts](lib/subscriptionReview.ts),
  `POST/GET /api/abunelik/reviews`, test `npm run test:subreview`): müştəri aldığı xidmətə (CRM və sayt kartı; hazırlanan
  `PENDING` abunəliyə yox, bitmişə olar) ulduz + ən azı 20 simvol yazır → `Testimonial` (`userId` + `subscriptionRef` unikal —
  bir abunəliyə bir rəy, `isActive: false`) → `/admin/testimonials` ("Abunəliklərim" nişanı, təsdiq + "Honsell cavabı") →
  ana səhifə / `/reyler` ("təsdiqlənmiş alış"). Sahiblik serverdə: CRM ref-i yalnız `verifiedPhone`-un CRM siyahısında,
  `site:<id>` — öz Subscription / streaming-platforma alışı; başlıq/kateqoriya oradan, client-dən YOX. Təsdiqə qədər redaktə
  olunur, dərc olunandan sonra yox; eyni anda 5-dən çox gözləyən rəy olmur. Ad: hesab adı → CRM adı → "Honsell müştərisi"
  (e-poçt prefiksi YOX — telefon hesabında nömrədir). Cashback yoxdur (alışa bağlı cashback-li rəy Sifarişlər-dədir).
  Rəylər səhifədə bir dəfə yüklənir (`SubscriptionReviewsProvider`) — sayt və CRM kartları eyni konteksti oxuyur.
- **Profildə şəxsi məlumat**: referal sahibinə dəvət olunanın tam e-poçtu və xərci GÖSTƏRİLMİR (ad / `ab***@domen`
  + alış sayı). "Profil natamamdır" yalnız ad + telefona görədir — doğum tarixi/cinsiyyət heç yerdə işlənmir.
- Müştəri UI-da pul: `fmtManat` ("₼"); `fmtAzn` ("AZN") admin və e-poçt üçündür ([lib/format.ts](lib/format.ts)).

# Mağaza əhatəsi — YALNIZ PlayStation (2026-10)

Tək mənbə: [lib/storeScope.ts](lib/storeScope.ts) (client-safe, saf). Satılan:
PS oyunları (`Game.store = "PS"`), `PS_PLUS`, `EA_PLAY`, `TRY_BALANCE`,
`ACCOUNT_CREATION` (TR PSN hesabı), Spotify Premium (`PLATFORM` + `isSpotifyMusicBrand(metadata.musicBrand)`
— ⚠️ music admin brendi platforma kodundan yazır: lokal `SPOTIFY`, **prod `SPOTIFY_PREMIUM`**; `=== "SPOTIFY"`
yazma, yoxsa prod Spotify satışdan düşür (2026-11-də belə olmuşdu); sifariş CRM-ə gedir — `lib/crmSpotify.ts`), Netflix (`STREAMING` +
`metadata.service` ∈ `NETFLIX_SERVICE_CODES`, sifariş CRM-ə gedir — `lib/crmNetflix.ts`,
`/streaming/netflix` iki seçimlidir: öz hesabına plan (hesabı var/yoxdur, e-poçt + şifrə) və ya
bizim hesabda otaq (`NetflixCabinetPicker`: paket + 1/2 nəfər + müddət, hər nəfərə ayrıca otaq;
qiymət `metadata.seats` üzrə ayrıca paketdir); lokal test datası `npm run seed:netflix-mock`). Qalan kateqoriyaların
**səhifələri silinməyib** — sadəcə landing/naviqasiya/axtarışdan keçid yoxdur və satılmır.

**Bağlı səhifələr yönləndirilir (2026-11):** Google-dan gələn müştəri `/work`-da "Səbətə əlavə et" görürdü, səbət
isə sətri silirdi. [middleware.ts](middleware.ts) `CLOSED_PAGE_TARGETS` (307, müvəqqəti): `/music` → Spotify,
`/work`, `/is-platformalari`, `/pubg-uc`, `/point-blank` → `/`, `/hediyye-kartlari/honsell` → `/hediyye-kartlari`,
`/streaming` → `/streaming/netflix`. `/streaming/<xidmət>` DB-dən asılıdır — səhifənin özü `isStreamingSlugOpen`
([lib/streamingPlatforms.ts](lib/streamingPlatforms.ts)) ilə yoxlayıb Netflix-ə yönləndirir. Film kataloqu
(`/streaming/katalog`, `filmler`, `seriallar`) satış səhifəsi deyil, açıq qalır.
Bağlı yolları sitemap-ə ([app/sitemap-pages.xml/route.ts](app/sitemap-pages.xml/route.ts)) **əlavə etmə**.

**Tamamilə silinib (2026-10, kod yoxdur, cədvəllər `/// ARXİV` kimi qalır):** Epic
(kataloq, scraper, Epic hesabları, səbətdə Epic axını), Süni İntellekt kataloqu (`/ai`),
Website Xidməti (`/xidmetler`), Oyun paketləri (`GameBundle`, `/paket`), Streaming Banner
(`StreamingFeatured`). **2026-12:** Honsell İcması (`/icma`, `CommunityPost*`) və streaming İcmalları
(`StreamingReview*`, `/streaming/icmallar`, admin `/admin/community` + `/admin/streaming-reviews`), həmçinin
`/admin/whatsapp-reviews` və `/admin/subscriptions`. Köhnə URL-lər `next.config.mjs` `redirects()` ilə `/`-ə
(`/streaming/icmallar` → `/streaming/katalog`) gedir.
Köhnə AI / Epic hesab açma sifarişləri üçün admin tab-ı yalnız data olduqda görünür.

Süzgəc tətbiq olunan yerlər: header kateqoriyaları (`SiteHeaderServer` + `SiteHeader`),
footer, ana səhifə (abunəlik kartları, flash deal, bannerlər — banner
`linkUrl`-i `isOpenStorePath` ilə), `isServiceBundleSellable`,
navbar axtarışı, reels SERVICE CTA-sı, `/api/cart/refresh` (`missing` → səbətdən
silinir), `/api/cart/checkout` (kataloq sorğusunda süzülür → 409), birbaşa alış
endpoint-ləri (`/api/services/checkout`, `/api/games/[id]/purchase`).

⚠️ Yeni satış yolu / vitrin bloku əlavə edəndə `isSellableServiceType` /
`sellableGameWhere()` tətbiq et. Geri açmaq: `NEXT_PUBLIC_STORE_SCOPE=ALL` + `next build`.

# Streaming abunəlikləri — Şəxsi / Paylaşımlı hesab (2026-11)

Tək mənbə: [lib/streamingAccess.ts](lib/streamingAccess.ts) (client-safe). Admin: [/admin/streaming](app/admin/streaming/StreamingAdminClient.tsx)
— xidmət → **Şəxsi hesab** (`PERSONAL`, müştərinin öz hesabı, alışda e-poçt + şifrə) / **Paylaşımlı hesab**
(`SHARED`, bizim hesabda otaq, `StreamingStock`) → plan → qiymət cədvəli (müddət × nəfər).

- **Plan = ayrıca `StreamingPlatform` sətri**: `parentCode` (üst xidmət), `accessMode`, `tierName`, `features`,
  `devices`/`vpnRequired`. Kod/slug serverdə qurulur: `HBO_MAX_PAYLASIMLI_STANDART` / `hbo-max-paylasimli-standart`.
- **Admin API plan məlumatını paket metadata-sına köçürür** (`accessMode`, `groupCode`, `storeSellable`,
  `deliveryMode`) — checkout/səbət/satış əhatəsi DB-yə getmədən SİNXRON qərar verir. Paketi admin API-dən
  kənarda yaradırsan (seed), bu sahələri özün yaz.
- **Satış**: üst xidmətin "Saytda satılır" açarı (`StreamingPlatform.storeSellable`) → paketlərə `storeSellable: true`
  → `isSellableServiceProduct` / `sellableServiceWhere`. Netflix koda görə həmişə açıqdır, bayraqdan asılı deyil.
- **Qiymət cədvəli boş xana = satışdan çıxır** (`isActive=false`), paket SİLİNMİR (sifariş tarixçəsi).
- **Vitrin**: `/streaming/<xidmət>` — iki rejim varsa seçim ekranı, `?secim=sexsi|paylasimli` (+`&paket=`, `&mehsul=`).
  Plan slug-ı üst xidmətə yönləndirir. ⚠️ Yalnız **satılan paketi olan** plan sayılır və xidmətin öz (rejimsiz) paketləri
  "Standart" planı kimi həmişə qalır: 2026-12-də qiymətsiz "Reklamlı" planı yaranan kimi `/streaming/hbo-max` "aktiv plan
  yoxdur" yazırdı, ana səhifə isə həmin paketləri satırdı.
- **Hədiyyə kartları (2026-12, sahibin qərarı)**: ana səhifənin "Abunəliklər" bölməsində **HƏR AKTİV PAKET bir kartdır** — kartda
  öz müddəti ("3 ay") və **tam qiyməti**. ⛔ "Ayda X ₼-dan" / "aylıq başlanğıc qiymət" vitrində və alış səhifələrində YOXDUR.
  | Qat | Fayl |
  | --- | --- |
  | Saf qurucu (qruplar, sıra, link, səbət, stok) | [lib/homeGiftCards.ts](lib/homeGiftCards.ts) — `npm run test:homegiftcards` |
  | Kartın görünüşü (rəng + loqo, `skin`) | [GiftCard](components/GiftCard.tsx) |
  | Bölmə (xidmət çipləri, telefonda lent, sm+ tək şəbəkə) | [GiftCardShelf](components/GiftCardShelf.tsx) — ana səhifə, `/playstation`, `/streaming/netflix` |
  | Netflix / Spotify plan qaydaları + linklər | [lib/homeSubscriptionShowcase.ts](lib/homeSubscriptionShowcase.ts) — `npm run test:homeshowcase` |
  - Qrup sırası: PS Plus → EA Play → Netflix → digər streaming (admin sırası) → Spotify. Bir xidmətin 12-dən çox paketi varsa
    qalanı "Daha N paket" arxasındadır. Kart alış səhifəsini paket seçili açır (`?mehsul=<id>`); düymə birbaşa səbətə atır,
    e-poçt/şifrə və ya şərt təsdiqi istəyən paketdə (Netflix, Spotify, öz hesabına plan) isə səhifəyə aparır.
  - ⚠️ `metadata.hideFromLanding` artıq HEÇ YERDƏ işləmir (bazada qala bilər). Paketi ana səhifədən çıxarmaq = satışdan çıxarmaq.
    `/admin/subscription-packages`-də "Gizlə" düyməsi yoxdur, yalnız siyahı və silmə.
  - Kart şəkil FAYLI deyil, koddan çəkilir (container query `cqw`, blur/animasiya yoxdur); loqolar `public/brands/*.webp` (2–4 KB).
    Rənglər `style`-dadır — açıq tema `.text-white`-ı tündə çevirir. Yeni xidmət = `streamingSkin` + `GiftCard`-da bir `skin`.
  - ⚠️ Data `getHomePageData` keşindədir — `GiftCardItem` formasını dəyişəndə keş açarını (`home-page-data-vN`) artır.
  - Netflix satılanda şəbəkənin altında **"Aralarındakı fərq nədir?"** modalı ([HomePlanGuide](components/HomePlanGuide.tsx)): YouTube
    videosu `StreamingPlatform(NETFLIX).guideVideoUrl`-dandır (admin → Netflix → "Ad, təsvir, ünvan"), boşdursa yalnız
    `STREAMING_VARIANTS` müqayisəsi; iframe yalnız açılanda.
- **Alış səhifələri sadədir (2026-12)**: `/ps-plus`, `/ea-play` və paylaşımlı streaming (HBO Max, Prime, Gain…) TƏK ekrandır —
  [PackagePicker](components/PackagePicker.tsx) (paketlər [lib/pickerPackages.ts](lib/pickerPackages.ts)): kart → plan → nəfər → müddət
  (tam qiymət) → düymə. Tək variantı olan addım göstərilmir. Xəbər, bələdçi, "HD keyfiyyət" plitələri, cihaz siyahısı qəsdən
  çıxarılıb — geri qaytarma. URL client-də oxunur ki, `/ps-plus` və `/ea-play` statik qalsın. Öz hesabına planlar
  `StreamingPlanPicker`-dədir (e-poçt/şifrə modalı), Netflix otağı `NetflixCabinetPicker`-də (şərt modalı).
- **`/streaming/netflix` seçim addımı** ([NetflixLanding](components/NetflixLanding.tsx)): iki yol illüstrasiya ilə ("Kim izləyir?"
  ekranı / e-poçt → plan aktivdir), altında bütün paketlər hədiyyə kartı kimi və fərq modalı. Müqayisə cədvəli və addımlar
  çıxarılıb. Mətndəki faktlar `StreamingPlanPicker` şərtlərindən və `STREAMING_VARIANTS`-dandır — çatdırılma vaxtı kimi
  yoxlanmamış iddia yazma.
- **Netflix kilidlidir** (`isLockedStreamingGroup`): vitrini koddadır (`lib/streamingGroups.ts`), planları CRM
  xəritəsinə bağlıdır (`lib/crmNetflix.ts`) — admin plan əlavə/silə bilməz, yalnız qiymət/cihaz/stok.
  DB sütunları boş olsa da `resolvePlatformGroup` Netflix kodlarını tanıyır.
- **Paylaşımlı hesab sifarişi (Prime Video, HBO Max…) CRM-ə gedir** (2026-12, `isCrmSlotStreamingProduct` —
  `accessMode: "SHARED"`, Netflix deyil): ödənişdən sonra `pushNetflixOrdersToCrm` onu `mode: "SLOT"` + `planKey`
  (`metadata.service`) ilə göndərir, CRM provayderi /pricing → "Bağlantılar"dakı `slot:<platforma>` bağından
  tapır (stokla eyni), boş slotu təyin edib girişi WhatsApp-la göndərir və `/api/partner/netflix-orders/complete` ilə
  sifarişi SUCCESS edir. Boş yer yoxdursa sifariş CRM gözləmə siyahısında qalır (admin + müştəri WhatsApp alır).
  Plan CRM-də bağlanmayıbsa CRM rədd edir → `crmSyncError`, sifariş `/admin/orders`-da əl ilə təsdiqlənir.
  Əvvəl (2026-12-ə qədər) bu sifarişlər heç CRM-ə getmirdi və hesab avtomatik göndərilmirdi.
- ⚠️ **Şəxsi hesab sifarişləri (Netflix-dən başqa) CRM-ə getmir** — `/admin/orders`-da əl ilə təsdiqlənir;
  müştərinin e-poçtu və şifrəsi orada görünür.
- Test: `npm run test:netflix` (əhatə, rejim, kod/slug, bulletlər).

# Abunəlik qiymətləri CRM-dən (2026-11)

⛔ **Streaming / music paketlərinin satış qiyməti CRM `/pricing`-dədir** — store admin-də yazılmır. Tək mənbə:
[lib/crmSubscriptionPrice.ts](lib/crmSubscriptionPrice.ts) (saf, client-safe) + partner hissəsi
[lib/crmSubscriptionPackages.ts](lib/crmSubscriptionPackages.ts). Test: `npm run test:crmprice`.

| Yol | Nə edir |
| --- | --- |
| `GET /api/partner/subscription-packages` | CRM oxuyur: BÜTÜN `STREAMING` + music `PLATFORM` paketləri (WORK/AI yox, aktiv olmayanlar da) — `planKey`, `planLabel`, `months`, `seats`, `sellable`, `crm` |
| `POST /api/partner/subscription-prices` | CRM yazır: `{ items: [{ id, key, newAznCents, activeAznCents }], release? }` → bir tranzaksiya → `revalidateSubscriptionPrices` |
| `POST /api/partner/subscription-availability` | CRM satışı açır / bağlayır: `{ items: [{ id, action: on \| off \| pause \| resume }], openService? }` → `decideAvailability` (saf) → bir tranzaksiya → `revalidateSubscriptionPrices` |
| `POST /api/partner/subscription-plans` | CRM paket (plan) yaradır / redaktə edir (2026-12-27): `{ planKey? \| serviceCode? \| serviceName?, name, mode?, features?, legacyName?, cells?: [{ months, seats, on }], openService? }` → `{ planKey, serviceCode, created, legacyPlanKey }` |

- **`newAzn` = saytın qiyməti** — `priceAznCents`-ə yazılır; vitrin, səbət, checkout, dəst kartları onu oxuyur (onlara
  dəyişiklik lazım olmadı). **`activeAzn` = yalnız ipucu**: Netflix (otaq + öz hesab) və Spotify alış səhifəsində,
  saytınkından ucuzdursa, "Aktiv abunəçilər uzadanda: X ₼" (`crmRenewalHintCents`). Ana səhifə vitrinində YOX (keş
  forması dəyişmir). Profildən uzatmanın qiyməti onsuz da CRM-dən canlı gəlir (`quoteCrmRenewal`).
- **Qiymət store admin-də HEÇ VAXT yazılmır** (2026-11-30, sahibin qərarı — `isAdminPriceLocked`): bütün STREAMING +
  music PLATFORM paketləri kilidlidir, CRM qiyməti gəlib-gəlməməsindən asılı olmayaraq (əvvəl yalnız `metadata.crmPrice`
  olanlar kilidli idi və HBO Max/Prime kimi bağlanmamış planlar saytda əl ilə qiymətlənirdi). `/admin/streaming` cədvəli
  artıq "satışda / söndürülüb" açarlarıdır (`SAVE_PRICE_GRID` `cells[].on`), paket modalında və `/admin/music`-də qiymət
  sahələri bağlıdır; server də (`UPSERT_PRODUCT`, `SAVE_PRICE_GRID`, köhnə `/api/admin/platforms`) gələn qiyməti yox sayır
  (`lockedAdminPrice`). **Qiymətsiz paket aktiv ola bilməz**: yeni xana / qiymətsiz paket açılanda `priceAznCents = 0`,
  passiv + `metadata.crmActivateOnPrice` → CRM ilk qiyməti göndərəndə `/api/partner/subscription-prices` onu özü satışa
  çıxarır. Xanada nişanlar: "CRM" (CRM qiyməti), "CRM-də bağlanmayıb" (köhnə sayt qiyməti — CRM /pricing →
  Bağlantılar-da bağla), "CRM qiyməti gözlənilir". `metadata.crmPrice` = CRM-in son qiyməti (`{ key, newAznCents,
  activeAznCents, syncedAt }`); `release` onu silir, amma qiymət yenə admin-dən yazılmır (donur). WORK (LinkedIn) istisnadır.
- ⚠️ **Paket metadata-sını yazan HƏR admin yolu `crmPrice`-ı saxlamalıdır** — sıfırdan quranlar (`buildProductMetadata`,
  music `UPSERT_PRODUCT`, platforms `UPSERT`) `keepCrmPrice` ilə, qalanları (`applyDerived`, `SET_SERVICE_*`,
  referal) `...meta` yayaraq. Yeni yazma yolunda da — yoxsa kilid səssizcə itir və admin qiyməti satılır.
- **`isActive`-i həm store admin, həm CRM dəyişir** (2026-12-22): store admin cədvəldə xananı söndürür / açır; CRM
  `/pricing`-də qiymətin yanındakı açarla paketi (`on` / `off`) və ya planın hamısını (`pause` / `resume`) açıb-bağlayır
  (`/api/partner/subscription-availability`). `pause` yalnız satışda olan / CRM qiymətini gözləyən paketi bağlayır və
  `metadata.crmPaused` (`{ at, waiting }`) qoyur; `resume` YALNIZ bu bayraqlı paketləri açır — qəsdən bağlanmış müddət / köhnə
  dublikat paket açılmır. `on`/`off` tək paketdir və bayrağı silir. Qiymətsiz paket heç vaxt aktiv olmur (`lockedAdminPrice` —
  CRM qiymətini gözləyir). Dayandırılmış paket CRM qiyməti gələndə özü açılmır (`crmActivateOnPrice` silinir). Admin
  cədvəli / music admin "CRM-dən dayandırılıb" nişanı göstərir. Paket cavabında `availability: on | off | waiting | paused`.
  Qaydalar `lib/crmSubscriptionPrice.ts` (`decideAvailability`, `availabilityState`), test `npm run test:crmprice`.
- **Paketlər CRM-dən yaradılır** (2026-12-27, sahibin istəyi: "hər şeyi tək yerdən idarə edim") — CRM `/pricing` → «Yeni paket»:
  `upsertCrmPlan` ([lib/crmSubscriptionPlans.ts](lib/crmSubscriptionPlans.ts)) xidmət → plan → müddət × nəfər xanalarını admin
  paneli ilə EYNİ nüvədə qurur ([lib/streamingAdminCore.ts](lib/streamingAdminCore.ts) — `savePriceGrid` və s.; admin route da onu
  çağırır, məntiqi ikinci yerdə yazma). Xanalar qiymətsiz yaranır, CRM dərhal ardınca qiyməti göndərir. `cells` yalnız verilən
  xanalara toxunur. Netflix kilidlidir — rədd olunur.
  - Xidmətin plansız köhnə paketləri varsa ikinci plan yaradılanda onlara ad lazımdır (`legacyName`, yoxsa 409
    `LEGACY_NAME_REQUIRED`): paketlər həmin adlı plana KÖÇÜRÜLÜR — id, qiymət və satış vəziyyəti dəyişmir (`adoptLegacy`).
  - `openService: true` xidmətin "Saytda satılır" açarını da açır; açılışla bərabər seçilməyən köhnə aktiv paketlər birdən
    satışa çıxmasın deyə CRM-dən dayandırılmış sayılır.
  - `GET subscription-packages` cavabında `services[]` (kod, ad, satılırmı, kilidlidirmi, planlar + bulletlər, plansız paket sayı)
    CRM pəncərəsini qurur. CRM bu sahə yoxdursa paket yaratmağı söndürür — sayt CRM-dən ƏVVƏL deploy olunmalıdır.
- **Endirim (kampaniya)**: CRM qiymətlə birlikdə `regularAznCents` göndərir → `metadata.originalPriceAznCents`; paket
  səhifəsində üstündən xətlənir + "Endirim −N%" (`regularPriceCents` — yalnız satış qiymətindən bahadırsa). Bitmə vaxtını CRM
  idarə edir və adi qiyməti özü göndərir; sahə göndərilməyəndə (`undefined`) dəyər dəyişmir, `null` silir.
- Keş: `revalidateSubscriptionPrices` ([lib/revalidate.ts](lib/revalidate.ts)) — "home" + "service-bundles" tag-ları,
  `/streaming/*`, `/music/*` (Spotify ISR-dir). Yalnız material dəyişiklikdə (qiymət / CRM qiyməti / release) — eyni
  dəyərlə təkrar sinxron keşi pozmur. Music admin də indi "home" tag-ını təmizləyir (əvvəl yalnız path idi).
- Cavab / body formasını dəyişəndə CRM tərəfini də yenilə — CRM bu müqaviləyə görə yazılıb.

# Streaming stoku = CRM boş slotları (2026-11-30)

Sahibin qərarı: **HBO Max / Prime Video kimi ortaq-hesab planları CRM-dəki boş slot qədər satılır, Netflix stoksuz.**
Tək mənbə: [lib/streamingStockShared.ts](lib/streamingStockShared.ts) (saf, `npm run test:streamingstock`) +
[lib/crmStreamingStock.ts](lib/crmStreamingStock.ts) (server).

- CRM `GET /api/partner/streaming-stock` → `{ plans: { [planKey]: { group, free } } }` — `planKey` = paketin
  `metadata.service`, CRM-də `StorePriceBinding` ilə slot provayderinə (`slot:<platformName>` → qrup "HboMAX" /
  "Amazon Prime Video") bağlıdır; `free` = aktiv master hesablarda `EMPTY` slot. **Cavabda olmayan plan limitsizdir**:
  Netflix (sifariş CRM gözləmə siyahısına gedir), music, CRM-də bağlanmamış planlar.
- Satıla bilən = qrupun boş slotları − saytda ödənilib hələ təsdiqlənməmiş streaming sifarişləri (`SERVICE_PURCHASE`
  `PENDING`, son 7 gün, nəfər sayı ilə) — eyni provayderin planları slotları bölüşür. 2 nəfərlik paket 2 yer istəyir.
- Vitrin: alış səhifələri ISR-dir (`revalidate = 1800`) — stok SERVER-də render olunmur, client
  `useStreamingAvailability()` → `GET /api/streaming/stock` (60 san. proses keşi) oxuyur; `StreamingPlanPicker` "Stokda
  yoxdur" göstərir; `PackagePicker` (HBO Max kimi xidmətlər) düymədə, ana səhifə kartı da eyni (2 nəfərə yer çatmırsa
  "Yalnız N yer qalıb"). Yüklənənə qədər satışdadır sayılır.
- **Checkout** (`/api/cart/checkout`) CRM-i təzə oxuyur və çatmırsa 409 `OUT_OF_STOCK`. CRM əlçatmazdırsa BLOKLAMIR
  (3 san. timeout) — sifariş CRM gözləmə siyahısına düşür, boş yer açılanda təyin olunur.
- `/admin/streaming` paylaşımlı planda "Stok — CRM boş slotları: N yer". Köhnə əl stoku (`StreamingStock`, `StockPanel`)
  işlənmir — data qalıb, yalnız köhnə (plansız) xidmət bölməsində görünür.

# Minimum sifariş məbləği

[lib/cartLimits.ts](lib/cartLimits.ts) → `MIN_ORDER_AZN` (hazırda **20**). **Yalnız PlayStation
məhsullarına** tətbiq olunur (2026-11): səbətin **kupondan əvvəlki PS hissəsi** 0-dan böyük, amma
bundan azdırsa checkout **bütün** ödəniş üsullarında bloklanır (`code: "MIN_ORDER"`). Birbaşa
alış endpoint-ləri də eyni qaydanı yoxlayır.

- **Abunəliklər azaddır** — `MIN_ORDER_EXEMPT_TYPES` = `STREAMING` (Netflix, HBO Max) + `PLATFORM`
  (Spotify, YouTube). Tək Netflix/Spotify alına bilir, amma PS hissəsinə **sayılmır**:
  8 ₼ Netflix + 12 ₼ oyun → PS hissəsi 12 ₼ → bloklanır. Qalan hər tip (yeni tiplər də) sayılır.
- Client: `minOrderBaseCents(items)` (dəst üzvləri `serviceType` ilə ayrı sayılır); server:
  açılmış sətirlərin `kind`-i + hədiyyə sətirləri. İkisi eyni qaydadır — biri dəyişsə o biri də.
- Test: `npm run test:cartlimits`.
`EPOINT_MIN_CHARGE_AZN_CENTS` (5 AZN) ayrıdır — gateway limiti, round-up üçün.

UI (hamısı `minOrderProgress(minOrderBaseCents(items) / 100)` oxuyur): səbətdə minimumdan aşağı
olanda ödəniş düymələri yerinə "Daha X ₼-lik PS məhsulu seç" + izah sətri; səbətə
əlavə olunanda `CartAddedToast` (`MinOrderMeter` compact, layout-da, səbət
vəziyyətini izləyir — yeni sətir/artan say = əlavə; ayrıca çağırış lazım deyil). Səbətdə PS
məhsulu yoxdursa toast-da sayğac göstərilmir.
Header səbət düyməsi (`CartIndicator`) yalnız say göstərir — halqa/animasiya yoxdur.

# Xidmət haqqı — 3%, HƏR ödənişdə (2026-11)

[lib/cartServiceFee.ts](lib/cartServiceFee.ts) → `CART_SERVICE_FEE_PCT` / `cartServiceFeeCents()` / `withServiceFeeCents()`
(saf, client-safe). ⛔ **Müştəridən pul tutulan hər yol 3% əlavə edir** (sahibin qərarı) — yeni ödəniş yolu
yazanda da əlavə et (və sahibə bildirişi — aşağıda "Sahibə alış bildirişi"):

| Yol | Harada |
| --- | --- |
| Səbət (kart, Apple/Google Pay, taksit, cüzdan, referal) | [checkout/route.ts](app/api/cart/checkout/route.ts) |
| CRM abunəlik yeniləməsi (profil → Abunəliklərim, kart) | `renewalCharge` ([lib/abunelik/charge.ts](lib/abunelik/charge.ts)) — UI və server eyni funksiya |
| CRM abunəliyinin balansdan uzadılması — profildə "Balansdan ödə" və avtomatik uzatma | `walletRenewalCharge` ([lib/abunelik/autoRenewShared.ts](lib/abunelik/autoRenewShared.ts)) — 5 ₼ minimumu yoxdur |
| CRM abunəliyinin yadda saxlanmış kartdan avtomatik uzadılması | `renewalCharge` ([lib/abunelik/cardCharge.ts](lib/abunelik/cardCharge.ts)) — kart kimi, 5 ₼ minimumu ilə |
| PS Plus / EA Play cüzdandan avto-yeniləmə | [cron/subscriptions](app/api/cron/subscriptions/route.ts) (xatırlatma/“balans çatmır” da qiymət+haqq ilə) |
| Birbaşa alış (`/api/services/checkout`, `/api/games/[id]/purchase`) — UI çağırmır | route-ların özündə |
| Qutu açılışı (cüzdan) | `openLootBox` ([lib/lootBoxes.ts](lib/lootBoxes.ts)) |
| Balans + kart (çatmayan hissə) — səbət və Abunəliklərim | kart hissəsi haqqsız balans artırmadır, haqq balansdan ödənişdə tutulur (aşağıda "Balans + kart") |

**Yalnız cüzdan ARTIRMA haqqsızdır** — haqq pul xərclənəndə tutulur, iki dəfə tutulmasın. Cüzdan/referal ödənişi
haqqdan azad olsaydı müştəri cüzdanı artırıb yayınardı. Balansdan tutulan yollarda ayrıca `SERVICE_FEE` Transaction
(mənfi məbləğ) yazılır; kartda haqq ödəniş Transaction-unun məbləğindədir.

Səbət: haqq kupondan **sonrakı** səbət cəminin üstünə gəlir; taksitdə Epoint faizi baza+haqq üstünə.

- Server: `payableCents = discountedTotalCents + serviceFeeCents` ([checkout/route.ts](app/api/cart/checkout/route.ts)).
  Kartda `Transaction.amountAznCents`-ə və Epoint-ə gedir (`metadata.checkout.serviceFeeCents`);
  cüzdan/referalda balansdan tutulur + ayrıca `SERVICE_FEE` Transaction (mənfi məbləğ) yazılır.
- **Fulfillment, cashback, bonus, min sifariş, attribution** haqqsız `discountedTotalCents` ilədir.
- UI: [CartView](components/CartView.tsx) "Xidmət haqqı (3%)" sətri + Yekun; [InstallmentHint](components/InstallmentHint.tsx) aylığı haqq daxil göstərir.
  Haqq **əvvəlcədən** də göstərilir — [ServiceFeeNote](components/cart/ServiceFeeNote.tsx): oyun səhifəsinin qiymət kartı,
  PS Plus alış xülasəsi və `CartAddedToast` (əvvəl müştəri 23.04 ₼ görüb səbətdə birdən 23.73 ₼ ilə qarşılaşırdı).
- Sifariş sətri, CRM-ə gedən qiymət, `Subscription.priceAznCents`, komissiya və cashback hər yolda **haqqsız** qiymətlədir.

# Sahibə alış bildirişi — öz balansı, yoxsa Epoint (2027-01-01)

Saytda kimsə nəsə alan / uzadan kimi sahibə WhatsApp gedir: kim, nə, cəmi və **nə qədəri müştərinin öz balansından, nə qədəri
Epoint ilə** ödənilib. ⛔ **Müştəridən pul tutulan hər yol** ödənişdən sonra `notifyOwnerSale` (CRM abunəlik uzatmasında
`notifyOwnerRenewal(orderId)`, CRM-ə ötürüləndən SONRA) çağırmalıdır — [lib/ownerSale.ts](lib/ownerSale.ts). Bağlı yollar: səbət
(balans/referal [checkout/route.ts](app/api/cart/checkout/route.ts), kart [lib/epointCartCheckout.ts](lib/epointCartCheckout.ts)),
uzatma (kart, balans, balans + kart, avtomatik), PS Plus / EA Play avto-yeniləmə, qutu, birbaşa alış endpoint-ləri, advent.
Balans artırma alış deyil — bildiriş getmir; CRM uzatmayıb pul balansa qayıdıbsa da getmir.

- **Mesajı CRM göndərir** (`POST /api/partner/store-sales` — nömrə CRM /vendor → Ayarlar-dadır, WhatsApp limitləri oradadır).
  `lib/wasender.ts` ilə birbaşa göndərmə. Mətn CRM-dədir (`lib/store-sales/notice-text.ts`); sahələr
  [lib/ownerSaleShared.ts](lib/ownerSaleShared.ts) (saf, `npm run test:ownersale`) — biri dəyişsə o biri də. CRM ƏVVƏL deploy olunur.
- **Fonda işləyir, ödənişi gecikdirmir / sındırmır.** CRM cavabı mesaj gedəndən sonra verir; alınmasa ~1 saat ərzində təkrarlanır
  (CRM deploy-u). Eyni `key` ikinci mesaj yaratmır. Növbə yaddaşdadır — bu müddətdə sayt restart olsa bildiriş itə bilər
  (səbət sifarişinin e-poçtu onsuz da gedir).
- **"Balans + kart" alışı balans ödənişi kimi tamamlanır** — kart hissəsi son 24 saatın hələ sayılmamış split `DEPOSIT`-lərindən
  tapılır (`claimSplitDeposits` → `splitPurchaseParts`), deposit `metadata.usedFor` alır. Adi balans artırma isə "öz balansı"dır.
- Lokal dev-də yalnız `OWNER_SALE_NOTICE=1` ilə (default CRM CANLIDIR — sınaq alışı sahibə mesaj göndərməsin).

# Oyun qiyməti — pillələr + custom (2026-10)

Tək mənbə: [lib/gameMargin.ts](lib/gameMargin.ts) (saf, client-safe) → `gameTryCentsToAzn` /
`computeDisplayPrice` ([lib/pricing.ts](lib/pricing.ts)). Testlər: `npm run test:gamemargin`.

- **Pillələr mayaya görə** (`TRY × məzənnə`): `Settings.gameMarginTiers` Json, məs. ≤20 ₼ → 50%,
  ≤100 ₼ → 20%, daha baha → 10%. `null`/boş → köhnə tək faiz `profitMarginGamesPct`.
  Admin: `/admin/settings` → "Oyunlar — qiymətə görə pillələr" (canlı önizləmə ilə).
- **Döşəmə qaydası:** qiymət əvvəlki pillənin tavanından aşağı düşmür (maya 20.01 → 30 ₼, 24.01 yox).
  Funksiya MONOTONDUR — `aznToTryCents` (kataloq qiymət süzgəci) binar axtarışla buna güvənir.
  Sadə "pillə × maya" yazma: sərhəddə bahalı oyun ucuzdan ucuz satılır.
- **Oyuna xüsusi:** `Game.customPriceAznCents` (sabit, PS endirimi işləmir) > `Game.customMarginPct` >
  pillələr. Admin: `/admin/games` → "Qiymət" sütunu (+ "Custom" filtri), API `/api/admin/games/[id]/pricing`.
- ⚠️ `computeDisplayPrice` game tipində `customMarginPct`/`customPriceAznCents` **məcburidir** — yeni
  `select`/raw SQL yazanda hər ikisini çək, yoxsa kataloq və checkout fərqli qiymət göstərər (tsc tutur,
  amma raw SQL `as`-cast-ı tutmur).
- `discountPct` artıq **AZN-dən** hesablanır (`1 − final/original`), TRY-dan yox — pillələrdə tam və
  endirimli qiymət fərqli faizə düşə bilər.
- Custom qiymətli oyunlar SQL qiymət süzgəcində/sıralamasında avto qiymətlə yaxınlaşdırılır (kiçik
  qeyri-dəqiqlik, qəbul edilib).

# Səbət — minimal (2026-10)

Səbətdə YALNIZ: məhsul sətirləri, yekun (endirim varsa Məhsullar/Endirim sətirləri),
"Endirim kodun var?" linki (kupon qutusu bağlı gəlir), çatdırılma üçün lazım olan
seçimlər (PSN hesabı, kredensial "Redaktə"-ləri) və ödəniş düymələri. Bonuslar,
"Niyə Honsell?", cashback bloku və "Bunları da bəyənə bilərsən" qəsdən çıxarılıb —
yeni blok əlavə etmə; bonuslar serverdə (`lib/checkoutBonuses.ts`) yenə verilir.

**Məhsul şərtləri səbətdə göstərilmir.** İlk ödəniş cəhdində bir dəfəlik modal
([components/cart/ProductTermsConsent.tsx](components/cart/ProductTermsConsent.tsx))
bütün şərtləri (`listProductTerms`, mağaza əhatəsinə görə süzülmüş) göstərir, qəbul
`localStorage["honsell.productTermsAccepted.v1"]`-də saxlanır. Şərt mətni ciddi
dəyişəndə açar versiyasını artır. ⚠️ Qəbul cihaz səviyyəsindədir və server onu
yoxlamır (əvvəl də yoxlamırdı).

# Taksit (Epoint installment)

Səbətdə "Kartla ödə"-nin altında bağlı "Taksitlə ödə" düyməsi (kart + ay seçimi, hər
müddətin yanında "+N%" və aylıq), oyun və PS Plus səhifələrində "Taksitlə ayda X ₼-dan".

**Epoint komissiyası MÜŞTƏRİYƏ yansıdılır** ("dəqiq örtük"): `installmentChargeCents`
= `base / (1 − faiz)` — Epoint faizi tam məbləğdən tutur, ona görə 20% → müştəriyə
+25%, mağazaya düz `base` qalır. Sadə `base × (1 + faiz)` YAZMA (26%-də ~7% itki).
Faiz cədvəli [lib/installmentRates.ts](lib/installmentRates.ts) — kabinetdəki "Taksit
parametrləri"-nin surətidir, API faiz qaytarmır. **Kabinetdə faiz dəyişəndə bu faylı
yenilə.** Cədvəldə olmayan kart/ay müştəriyə göstərilmir (zərərinə satış olmasın).
Admin UI yoxdur — `.env`-dəki `DATABASE_URL` Supabase-ə baxırdı, miqrasiya edilmədi.

| Qat | Fayl |
| --- | --- |
| Komissiya cədvəli | [lib/installmentRates.ts](lib/installmentRates.ts) |
| Client-safe tip + riyaziyyat + parse | [lib/installmentsShared.ts](lib/installmentsShared.ts) + [scripts/installments.test.ts](scripts/installments.test.ts) — `npm run test:installments` |
| Epoint sorğuları | `fetchEpointInstallmentOptions`, `createEpointInstallment` ([lib/epoint.ts](lib/epoint.ts)) |
| Təklif + 10 dəq keş | [lib/installments.ts](lib/installments.ts) → `GET /api/cart/installments?amount=` |
| Ödəniş | `paymentMethod: "epoint-installment"` + `installmentCardId` + `installmentMonths` ([checkout/route.ts](app/api/cart/checkout/route.ts)) |
| UI | [InstallmentPicker](components/cart/InstallmentPicker.tsx), [InstallmentHint](components/InstallmentHint.tsx) |

**Açma (runtime env, rebuild lazım deyil):** `EPOINT_INSTALLMENT_ENABLED=1`,
`EPOINT_INSTALLMENT_MIN_AZN` (default 50). Söndürülübsə UI heç nə göstərmir.

⚠️ **Real cavab sənəddəki kimi massiv DEYİL** — `{"1": {name, installment_card_id: 1,
installment_months: [...]}, "trace_id": "…"}`. 2026-10-25: BirKart(1), TamKart(2),
BolKart(3) açıq; YapiKredi(4) ay siyahısı boşdur → göstərilmir.

⚠️ Checkout-da `payCents` (komissiya daxil) `Transaction.amountAznCents`-ə və Epoint-ə
gedir; `topUpCents` (min 5 AZN round-up → cüzdan) ondan **asılı deyil** — komissiya
cüzdana kredit kimi qayıtmamalıdır. Fulfillment/cashback `checkout.totalCents` ilədir;
komissiya `metadata.epoint.installment.feeCents`-dədir.

⚠️ Kart/ay seçimi serverdə Epoint təklifinə qarşı **yenidən yoxlanılır** (min məbləğ də).
Taksit endpoint-i `result_url` qəbul etmir — callback widget kimi kabinetdəki `/result`-a
gəlir, `order_id` = `Transaction.id`, fulfillment adi kart yolu ilədir.

⚠️ `/result` və `/reconcile` **məbləği dəqiq yoxlayır** (`AMOUNT_MISMATCH` → FAILED).
Gözlənilən = `payCents`. Epoint callback-də başqa məbləğ (məs. komissiyası çıxılmış)
göndərsə ödənilmiş sifariş FAILED görünər — ilk real taksit ödənişində yoxla.

# Media (R2) — öz proxy-miz `/cdn/<key>`

`cdn.honsell.store` domeni bitib, `honsell.site` isə **Namecheap DNS**-dədir
(Cloudflare yox) → R2 custom domain bağlana bilmir. Şəkil/video
[app/cdn/[...key]/route.ts](app/cdn/[...key]/route.ts) ilə S3 API-dən ötürülür
(`immutable` keş, Range/206, ETag/304).

**Əl ilə addım lazım deyil:**
- [lib/mediaUrl.ts](lib/mediaUrl.ts) `mediaPublicBase()` — env boşdursa və ya köhnə
  host-u göstərirsə yeni yükləmələr avtomatik `https://honsell.site/cdn`-ə yazılır.
- Köhnə DB linkləri `20261015000000_media_host_proxy` miqrasiyası ilə düzəlir
  (deploy.yml onsuz da `migrate deploy` işlədir; bütün mətn/massiv/json sütunları).
- `normalizeMediaUrl()` (`cdnImageUrl` → `ProductImage`) render vaxtı sığortadır.
- `npm run fix:mediahost` yalnız gələcəkdə host yenidən dəyişərsə lazımdır.

⚠️ `student-cards/` proxy-də **bloklanır** — private sənədlər yalnız signed URL ilə.
Yeni private prefiks əlavə etsən `PRIVATE_PREFIXES`-ə də yaz.

Uzunmüddətli: `honsell.site` zonasını Cloudflare-ə köçürüb `cdn.honsell.site`-ı R2
custom domain etmək (Node prosesi media ötürməkdən azad olur) → env + `fix:mediahost -- --to=`.

---

# Xidmət dəstləri (ServiceBundle — abunəlik dəstləri)

Bir neçə **xidməti** sərfəli qiymətə bir dəst kimi satır: "Netflix + HBO Max",
"Prime Video + Spotify", "Disney+ reklamlı + VPN". Müştəri dəsti **tək toxunuşla**
səbətə atır, səbətdə **atomik tək sətir** görür.

Bəzi üzvlər müştəri məlumatı tələb edir (Spotify Family → 5 email+şifrə, YouTube →
gmail+şifrə, Netflix VVIP → e-poçt) — bu, dəst sisteminin əsas çətinliyidir.

## Fayl xəritəsi

| Qat | Fayl |
| --- | --- |
| Client-safe tip + tələb məntiqi | [lib/serviceBundleShared.ts](lib/serviceBundleShared.ts) |
| Server (DB + qiymət) | [lib/serviceBundles.ts](lib/serviceBundles.ts) |
| Ana səhifə rail | [components/HomeServiceBundles.tsx](components/HomeServiceBundles.tsx) |
| Səbətdə üzv redaktəsi | [components/ServiceBundleMemberEditModal.tsx](components/ServiceBundleMemberEditModal.tsx) |
| Admin UI | [app/admin/service-bundles/ServiceBundlesAdminClient.tsx](app/admin/service-bundles/ServiceBundlesAdminClient.tsx) |
| Admin API | [app/api/admin/service-bundles/route.ts](app/api/admin/service-bundles/route.ts) |

## Data modeli ([prisma/schema.prisma](prisma/schema.prisma) ~765)

- **`ServiceBundle`** — `slug`, `title/subtitle/description`, `imageUrl` (boşdursa üzv
  şəkillərindən kollaj), `badgeText`, `isActive/isFeatured/sortOrder`, `startsAt/endsAt`.
- **`ServiceBundleItem`** — `@@id([bundleId, serviceProductId])`, `position`,
  `priceAznCents Int?` (`null` → xidmətin adi qiyməti).
- **Qiymət rejimi YALNIZ CUSTOM-dur** — `pricingMode`/`discountPct` sütunları YOXDUR.
  Üzvlərin sayı azdır və qiymətlər əl ilə tənzimlənir.

## Qiymət

`computeServiceBundlePricing` — list qiymət birbaşa `ServiceProduct.priceAznCents`-dir.
Xidmətlərdə `computeDisplayPrice`/flash deal **yoxdur** (oyunlardan fərq budur).
Override **yalnız aşağı sala bilər** (`Math.min(item.priceAznCents, list)`).

## "Dəst açılışı" — ƏN VACİB QAYDA

Checkout-da `SERVICE_BUNDLE` adlı **fulfillment budağı YOXDUR**. Səbətdəki dəst sətri
serverdə **sintetik payload-lara** açılır və mövcud per-type budaqlardan keçir:

```
Səbətdə:   [SERVICE_BUNDLE — 22.00₼]                    ← müştəri 1 sətir görür
Checkout:  [STREAMING netflix 12₼ bundleId=abc] [PLATFORM spotify 10₼ …]
```

Açılış `expandedPayloads` massivində baş verir ([checkout/route.ts](app/api/cart/checkout/route.ts)
~324) və **`services` sorğusundan ƏVVƏL** olmalıdır — üzv id-ləri həmin sorğuya düşməlidir.
Sonra `services.find(...)` sətrindən dərhal sonra hesablanan `unitListCents` bütün
budaqlarda `service.priceAznCents`-i əvəz edir.

Beləcə Spotify-ın `accountSlots` validasiyası, Netflix-in `deliveryMode` məntiqi,
`Subscription` yaradılması, komissiya və admin təsdiqi **dəyişmir**.

⚠️ **`games.length + services.length !== payloads.length` yoxlaması SİLİNİB.** O, say
müqayisəsi idi və paket/dəst id-si heç bir kataloq cədvəlində olmadığı üçün **səbətdə
paket olan hər checkout-u 409-a salırdı** (yəni oyun paketləri də satıla bilmirdi).
İndi `resolvedIds` çoxluğu üzərində yoxlama var — eyni məhsulun həm adi, həm hədiyyə
sətri olan səbəti də sındırmır (Prisma `id: { in: ids }` nəticəsini dedupe edir).

## Müştəri məlumatları (kredensiallar)

**`serviceInputRequirement(product)`** ([lib/serviceBundleShared.ts](lib/serviceBundleShared.ts))
— SAF funksiya, `NONE | EMAIL | EMAIL_PASSWORD | ACCOUNTS` qaytarır.
⚠️ Məntiqi checkout-dakı STREAMING/PLATFORM budaqları ilə **eyni** olmalıdır (yoxlama
sırası da: əvvəl `accountSlots`, sonra kredensial tələbi).

Toplama **səbətdə** olur (detal səhifəsi yoxdur): dəst sətrinin içində hər üzvün yanında
"Redaktə" düyməsi. Doldurulmayıbsa qırmızı nişan + checkout bloklanır.
`validateServiceBundleMemberDetails` **hər iki tərəfdə** (modal + səbət bloklaması)
işlədilir.

Məlumat `CartItem.serviceBundleItems[].details`-də saxlanılır və checkout-a
`serviceBundle: { [serviceProductId]: details }` kimi göndərilir.

## Tələlər / bilinməli məqamlar

- **Detal səhifəsi YOXDUR** — rail kartı birbaşa səbətə atır. `slug` sütunu var, gələcəkdə
  `/xidmet-paket/<slug>` əlavə edilə bilər.
- **Deaktiv xidmət → dəst tamamilə gizlənir** (`isServiceBundleSellable`).
- **`ACCOUNT_CREATION` / `EPIC_ACCOUNT_CREATION` / `HONSELL_GIFT_CARD` dəstə salına
  bilməz** (`SERVICE_BUNDLE_EXCLUDED_TYPES`) — hesab açılışı onsuz da başqa məhsulun ön
  şərtidir, endirimli hədiyyə kartı isə pul çap etməkdir. **Qalan bütün tiplər icazəlidir**,
  yəni yeni tip (məs. VPN) əlavə olunanda dəst sistemi onu avtomatik qəbul edir.
- **Kupon dəstə düşmür** — `checkout/route.ts`-dəki `scopeItems` (`serviceBundleId` olan
  sətirlər atılır) və `/api/cart/coupon` preview-i (`SERVICE_BUNDLE_PRODUCT_TYPE`).
  Biri unudulsa müştəri preview-də bir rəqəm görür, kassada `COUPON_INVALID` alır.
- **Dəst hədiyyə olunmur** — checkout `isGift` gələn dəst sətrini buraxır.
- **`/api/cart/refresh` tərkibi də qaytarır** (`serviceBundles` sahəsi) — admin dəsti
  dəyişəndə səbətdəki snapshot özünü yeniləyir, amma müştərinin doldurduğu `details`
  `serviceProductId` üzrə **köçürülür** (yoxsa hər refresh formu sıfırlayardı).
- **Səbətdə `add()` replace budağındadır** (`STREAMING`/`PLATFORM` kimi) — sətir müştəri
  məlumatı daşıyır, təkrar əlavə onu təzələməlidir. Qty həmişə 1.
- **PSN tələbi** — dəstdə `PS_PLUS`/`EA_PLAY`/`TRY_BALANCE` üzvü varsa `deliveryNeedsPsn`
  UI-də də tetiklənir ([CartView.tsx](components/CartView.tsx)).
- **İkiqat fulfillment yolu** — cüzdan ([checkout/route.ts](app/api/cart/checkout/route.ts))
  və kart ([lib/epointCartCheckout.ts](lib/epointCartCheckout.ts)) ayrıdır; damğa
  (`serviceBundleId`/`serviceBundleTitle`) **hər ikisinə** yazılır.
- **Komissiya endirimli məbləğdən** yazılır — açılmış sətrin `amountAznCents`-i dəst
  qiymətidir, admin təsdiqi vaxtı `awardStreamingReferralCommission` onu götürür.
- **Yeni tab lazım deyil** — açılmış sətirlər adi `SERVICE_PURCHASE` sətirləridir və
  `/admin/orders`-un mövcud səbətlərinə düşür; başlıqda `📦 <dəst adı> → <xidmət>` görünür.
- `revalidateServices()` və `revalidateStreaming()` **`"service-bundles"` tag-ını da**
  sıfırlayır — dəstin üstündən xətlənmiş list qiyməti xidmətin öz qiymətindən gəlir.

---

# Advent təqvimi (2026-12) — backend hazırdır, UI YOXDUR

Müştəri 3–24 qutuluq təqvim yığır (oyun / PS Plus / EA Play / TRY balans / Netflix / Spotify / pulsuz mesaj),
ödəyir (cüzdan və ya kart, +3% haqq), `/advent/<token>` linkini paylaşır. Alan linki açıb təqvimi öz hesabına
bağlayır və qutuları **SIRAYLA, istənilən vaxt** açır (tarix yoxdur; istəyə görə `startsAt`). Hər açılış alanın adına
adi PENDING sifariş yaradır — `ProductGift` claim-i ilə eyni forma (`paymentSource: "GIFT"`, `amountAznCents: 0`,
`giftSource: "ADVENT"`), admin `/admin/orders`-da "🎁 GIFT" kimi görür. Sahibin qərarları: sıralı açılış, qiymət
qoruması, bütün qutu tipləri, 3–24 qutu.

| Qat | Fayl |
| --- | --- |
| Saf qaydalar (client-safe) + test `npm run test:advent` | [lib/adventShared.ts](lib/adventShared.ts), [scripts/advent.test.ts](scripts/advent.test.ts) |
| Server: quote, cüzdan alışı, claim, açılış, resolve, görünüş, cron | [lib/advent.ts](lib/advent.ts) |
| Kart ödənişi (`flow: "advent-checkout"`, dispatcher-də qeydli) | [lib/adventCheckout.ts](lib/adventCheckout.ts) |
| Data | `AdventCalendar`, `AdventBox` ([prisma/schema.prisma](prisma/schema.prisma) sonu), miqrasiya `20261205120000_advent_calendar` |
| API | `POST /api/advent/quote`, `POST /api/advent/checkout`, `GET /api/advent/mine`, `GET /api/advent/<token>`, `POST …/claim`, `POST …/open`, `POST …/resolve`, `GET /api/cron/advent` |

## Qiymət qoruması — ƏN VACİB QAYDA
Oyunu qutu AÇILANDA alırıq, açılış vaxtı isə bilinmir → endirimli satıb endirim bitəndən sonra alsaq zərər.
`decideAdventGamePrice`: endirimsiz → kataloq qiyməti, son tarix yox; bitmə tarixi məlum və ≥48 saat → endirimli,
`priceLockUntil` = bitmə − 24 saat (admin əl ilə alır); tez bitir → **tam qiymət**; bitmə tarixi bilinmir (PS Store
çox vaxt vermir) → endirimli, son tarix = ödəniş + 48 saat. Flash deal TƏK başına qorunmur (bizim marjadır).
Son tarixdən sonra açılışda qiymət yenidən yoxlanılır (`decideFulfillment`): bahalaşıbsa `pendingAction:
PRICE_CHANGED` → alan `BALANCE` (ödənilən dəyər balansına) və ya `PAY_DIFFERENCE` (fərq + 3% balansdan) seçir.
Cron (SAATLIQ — crontab-a əlavə et) alan PSN hesabını bağlayıbsa son tarixdən 6 saat əvvəl sifarişi özü yaradır
(`SECURED` — UI-da qutu bağlı qalır, oyun isə hesabında görünə bilər; qəbul edilmiş güzəşt).

## Tələlər
- **Bağlı qutunun içi alana/qonağa HEÇ VAXT getmir** (`getAdventView`) — yalnız alıcı görür. UI yazanda client-də
  "gizlətmə" etmə, server onsuz da göndərmir; yeni sahə əlavə edəndə də bu qaydanı saxla.
- **Alıcı təqvimi bağlaya bilməz** (`BUYER_CANNOT_CLAIM`) — linki yoxlamaq üçün açıb səhvən "götürməsin".
- Açılışda çatmayan şey qutunu bloklamır: qutu AÇILIR, `pendingAction` = `PSN_ACCOUNT | DETAILS | PRICE_CHANGED`,
  `/resolve` ilə tamamlanır. Netflix/Spotify məlumatı səbət dəst üzvü qaydası ilədir (`parseAdventServiceDetails`).
- STREAMING yalnız Netflix, PLATFORM yalnız Spotify (`isAdventService`) — HBO/Prime stoku CRM slotlarıdır, açılışa
  qədər rezerv edə bilmirik. CRM-ə məbləğ `metadata.giftValueCents`-dən gedir (crmNetflix/crmSpotify fallback).
- Pul: alıcıdan cəm + 3%; 20 ₼ minimum yalnız PS hissəsinə; kupon/cashback/referal komissiyası YOXDUR (v1).
  Balansa keçid/qaytarma HAQQSIZ qutu qiyməti ilədir. Müddət (180 gün) bitəndə bağlı qutular alana, bağlanmayıbsa
  alıcıya qaytarılır (`runAdventMaintenance`). Ödənilməmiş kart təqvimi 24 saatda CANCELLED; gec uğurlu callback
  onu yenə ACTIVE edir.
- `/advent` (dizayn önbaxışı, ödəniş hələ qoşulmayıb) REAL kataloqla işləyir: oyunlar `/api/search`, paketlər
  `listAdventServiceOptions()` (server-də, `isAdventService` süzgəci), cəmlər `/api/advent/quote`. Nümunə/saxta məhsul YAZMA.
- Kart uğurlu/xəta yönləndirməsi `ADVENT_BUYER_PATH` (`/profile/advent?odenis=…&t=<token>`) — səhifə UI mərhələsində.

---

# Reels (şaquli video feed)

TikTok/YouTube Shorts tərzi feed: `/reels`. İstifadəçi izləyir, like/dislike edir,
şərh yazır və **tək toxunuşla** CTA hədəfini (oyun / hesab xidməti / xarici link)
səbətə atır. Admin panelindən VƏ Telegram botundan video əlavə olunur.

## Fayl xəritəsi

| Qat | Fayl |
| --- | --- |
| Data (TƏK mənbə) | [lib/reels.ts](lib/reels.ts) |
| Sürüm qruplaşdırma (saf) | [lib/gameEditions.ts](lib/gameEditions.ts) + [scripts/gameEditions.test.ts](scripts/gameEditions.test.ts) |
| Alış paneli (çip + qiymət) | [components/reels/ReelBuyPanel.tsx](components/reels/ReelBuyPanel.tsx) |
| Public səhifə (RSC) | [app/reels/page.tsx](app/reels/page.tsx) |
| Feed client | [components/reels/ReelsFeedClient.tsx](components/reels/ReelsFeedClient.tsx) |
| Bir slot (video+poster) | [components/reels/ReelSlot.tsx](components/reels/ReelSlot.tsx) |
| Mobil overlay rail | [components/reels/ReelActionRail.tsx](components/reels/ReelActionRail.tsx) |
| Desktop yan panel | [components/reels/ReelSideRail.tsx](components/reels/ReelSideRail.tsx) |
| Kateqoriya çipi + vərəq | [components/reels/ReelCategoryChip.tsx](components/reels/ReelCategoryChip.tsx) + [ReelCategoryGate.tsx](components/reels/ReelCategoryGate.tsx) |
| Şərh panosu | [components/reels/ReelCommentsSheet.tsx](components/reels/ReelCommentsSheet.tsx) |
| Per-user state context | [components/reels/ReelStateProvider.tsx](components/reels/ReelStateProvider.tsx) |
| Like/səbət ortaq hook | [components/reels/useReelInteractions.ts](components/reels/useReelInteractions.ts) |
| Client-safe tiplər | [components/reels/types.ts](components/reels/types.ts) |
| Desktop launcher (sağ kənar) | [components/reels/ReelsLauncher.tsx](components/reels/ReelsLauncher.tsx) |
| Admin UI | [app/admin/reels/ReelsAdminClient.tsx](app/admin/reels/ReelsAdminClient.tsx) |
| Public API | [app/api/reels/](app/api/reels/) — `route.ts`, `state/`, `[id]/{view,react,comments}` |
| Admin API | [app/api/admin/reels/](app/api/admin/reels/) — `route.ts`, `video-upload`, `video-import`, `image-upload`, `products`, `comments` |
| Telegram ingest | [app/api/telegram/webhook/route.ts](app/api/telegram/webhook/route.ts) |
| ffmpeg/yt-dlp ingest | [lib/videoIngest.ts](lib/videoIngest.ts) |
| Brauzerdə poster çıxarma | [lib/videoPoster.ts](lib/videoPoster.ts) |
| HEVC aşkarlaması | [lib/videoCodec.ts](lib/videoCodec.ts) (client) + [lib/videoFourcc.ts](lib/videoFourcc.ts) (ortaq saf funksiya) |

Naviqasiya girişləri: mobil bottom bar ([components/SiteHeader.tsx](components/SiteHeader.tsx)),
desktop sticky launcher ([app/layout.tsx](app/layout.tsx)), admin sidebar
([app/admin/layout.tsx](app/admin/layout.tsx)). `AskAiFloat` `/reels`-də gizlənir.

## Data modeli ([prisma/schema.prisma](prisma/schema.prisma) ~2196)

- **`Reel`** — `videoUrl`/`posterUrl` (R2), `width/height/durationMs`,
  `platformCode|Label|LogoUrl` (sərbəst string, enum DEYİL — `Game.store` kimi),
  CTA (`ctaType` = `GAME|SERVICE|URL`, `ctaTargetId`, `ctaHref`, `ctaLabel`),
  `viewCount`, `isPublished`, `sortOrder`.
- **`ReelReaction`** — `@@id([reelId, userId])`, `value` = `+1` | `-1`.
- **`ReelComment`** — `isHidden` (admin sonradan gizlədir; **moderasiya öncədən deyil**).

`ctaTargetId` semantikası: `GAME` → `Game.id` (`productId` yox! — cart birbaşa DB id ilə
işləyir), `SERVICE` → `ServiceProduct.id`.

`Reel.category` — **`GAME` | `STREAMING`**. Feed ayrımının yeganə mənbəyi (aşağıdakı
"Kateqoriya ayrımı" bölməsinə bax). `ctaType`-dan ÇIXARILMIR: toplu qaralamalar
`ctaType="URL"` ilə yaradılır, amma oyun videosu ola bilər.

`Reel.editionGameIds String[]` — `ctaType=GAME` olduqda feed-də göstərilən **sürümlər**
(aşağıdakı "Sürümlər və qiymət" bölməsinə bax). CTA tipi GAME deyilsə admin API-si onu
məcburi boşaldır.

## Sürümlər və qiymət (alış paneli)

Feed-də video altında sürüm çipləri + canlı qiymət + səbət düyməsi göstərilir
([ReelBuyPanel.tsx](components/reels/ReelBuyPanel.tsx)).

**Qiymət/endirim:** `computeDisplayPrice(game, settings)` → `{ finalAzn, originalAzn,
discountPct }`. **Bitmiş endirimləri özü ləğv edir** (`discountEndAt` keçibsə tam qiymət
qaytarır, [lib/pricing.ts:288](lib/pricing.ts#L288)) — client-də ayrıca "endirim bitib"
məntiqi YAZMA, tək həqiqət mənbəyi serverdir. `originalAzn`/`discountPct` yalnız aktiv
endirimdə dolu olur, əks halda `null`.

**Sürüm qruplaşdırması** — DB-də sürümləri bağlayan sütun YOXDUR, hər sürüm ayrıca `Game`
sətridir. Detal səhifəsindəki `buildFranchiseSeed` (ilk 1–2 söz) bura YARAMIR: "God of"
bütün seriyanı tutur. Əvəzinə iki mərhələ:

1. **Avto təklif** — [lib/gameEditions.ts](lib/gameEditions.ts) `baseGameTitle()` başlıqdan
   sürüm sonəkini kəsir. Kəsmə **açgöz deyil**: yalnız tanınan keyfiyyətləndiricilər
   (`EDITION_QUALIFIERS`) geriyə atılır, ilk tanınmayan sözdə dayanılır. Açgöz variant
   "God of War Dijital Deluxe Sürüm"-ü "God of"-a çevirərdi.
2. **Admin təsdiqi** — `/api/admin/reels/editions?gameId=` namizədləri qaytarır
   (SQL `startsWith` → *recall*, `isSameGameFamily` → *precision*), admin işarələyir,
   yekun `Reel.editionGameIds`-ə yazılır. Səhv qruplaşma müştəriyə çatmır.

Sürümlər feed-ə **ucuzdan bahaya** sıralı gəlir və kart `[0]`-ı göstərir — sıralama
kosmetika deyil, MƏHSUL QƏRARIDIR: müştəri ən ucuzu axtarmadan görməlidir.

### ⚠️ Kartda YALNIZ ƏN UCUZ SÜRÜM göstərilir

`ReelBuyPanel` bir vaxtlar sürüm çipləri sırası idi (2–4 çip, hər biri öz qiyməti ilə).
Feed-də sürətlə sürüşdürülən video altında bu, müştəridən **qərar tələb edirdi** və
kartı üç sətir uzadırdı. İndi kart `editions[0]`-ı götürür — sıralama onsuz da
ucuzdan bahayadır, yəni müştəri ən sərfəli variantı seçim etmədən görür.

Kart tərkibi: kaver + oyun adı + sürüm adı + qiymət (+ köhnə qiymət və `−N%`) +
platforma çipi + "Səbətə əlavə et".

⚠️ `Reel.editionGameIds` **hələ də lazımdır** — ən ucuzu tapmaq üçün siyahı olmalıdır,
sadəcə hamısı GÖSTƏRİLMİR. Tam sürüm siyahısı məhsul səhifəsindədir.

⚠️ Kart varkən videonun `title`-ı **gizlədilir** — oyun reels-ində `title` onsuz da
oyunun adı ilə dolur və kartın başlığı ilə eyni olur.

⚠️ Platforma yalnız **bir yerdə** yazılır (aşağıdakı çipdə), sürüm sətrində təkrarlanmır.

### Sürüm siyahısının təmizliyi

İki süzgəc **hər iki qatda** tətbiq olunur, çünki mənbəni düzəltmək köhnə sətirləri
düzəltmir:

1. **PC sətirləri atılır** — `store` "PS" olsa da `platform` "PC" ola bilir (idxal
   qalıqları) və feed-də PC çipi kimi görünürdü.
   `findEditionCandidates` (mənbə: admin siyahısı + Telegram avto-doldurma) **və**
   [lib/reels.ts](lib/reels.ts)-dəki `editions` qurulması (mövcud `editionGameIds`-də PC
   id-si artıq yazılıb qalıb).

   ⚠️ Süzgəc **JS-dədir, SQL-də yox** — `platform: { not: "PC" }` yazsan `NULL != 'PC'`
   → `NULL` olduğu üçün platforması boş sətirlər də süzülüb atılar (feed-də mövcud
   `store` süzgəci tələsinin eynisi).

2. **`dedupeEditions()`** ([lib/gameEditions.ts](lib/gameEditions.ts), SAF) — eyni
   `editionName|platform|finalAzn` təkrarını atır; **əlavə olaraq** platforması boş olan
   sətri, eyni ad+qiymətli və platforması DOLU sətir varsa atır ("etiketsiz dublikat").
   Real **PS4/PS5 fərqi qorunur** — hər ikisinin platforması dolu olduğu üçün ayrı qalır.

⚠️ Süzgəclərdən sonra siyahı boşalarsa əsas məhsul tək sürüm kimi saxlanılır — panel
tamamilə yox olmasın.

⚠️ Dəyişəndə **`npm run test:editions`** işlət (dedupe testləri də oradadır).

⚠️ Qruplaşdırma məntiqini dəyişəndə **`npm run test:editions`** işlət — real PS Store
başlıqları ilə kilidlənib (səhv qruplaşma = müştəriyə yanlış qiymət).

⚠️ Panel görünəndə hər iki rail-dəki köhnə səbət düyməsi gizlədilir (`hasBuyPanel()` ortaq
şərtdir) — yoxsa ekranda iki fərqli qiymət mənbəyi olur.

## Kateqoriya ayrımı (oyun ↔ film/serial)

Oyun alan auditoriya ilə film/serial izləyən auditoriya bir-birini **itələyir** —
qarışıq feed hər ikisini itirirdi. Ona görə istifadəçi `/reels`-ə **ilk girişdə**
seçim edir: 🎮 Oyun / 🎬 Film & Serial / Hamısı.

- Seçim **yalnız cihazda** saxlanılır — `localStorage["honsell:reels-feed"]`
  ([components/reels/reelCategory.ts](components/reels/reelCategory.ts)). Hesaba
  yazılmır, çünki səhifə statik qalmalıdır.
- `ALL` **saxlanılan dəyər DEYİL** — yalnız süzgəcsiz baxışdır. Admin API-si onu
  qəbul etmir, yoxsa reel heç bir feed-ə düşməzdi.
- Yazma yolları: Telegram `rk|<reelId>|G⎮S` düyməsi (elə ayrımın özüdür) və admin
  formundakı select. Yeni reel üçün admin default-u `GAME`, toplu qaralamalar
  `STREAMING` (yayımlanmır, admin onsuz da düzəldir).

**Server seçimi bilmir** (statik səhifə), ona görə [app/reels/page.tsx](app/reels/page.tsx)
**hər iki** kateqoriyanın ilk səhifəsini ötürür — seçim nə olursa olsun əlavə sorğu
getmir. `ALL` azlıqda qalan seçimdir, onun ilk səhifəsi client-də mount-da çəkilir.

⚠️ **Seçim həll olunana qədər feed RENDER OLUNMUR** (qara ekran). SSR-də hansısa
kateqoriyanı göstərsək, qayıdan istifadəçi bir an **yanlış feed-i** görür: SSR HTML
hidrasiyadan ƏVVƏL paint olunur, ona görə `useLayoutEffect` bunu xilas etmir.

⚠️ Platforma çipi süzgəci **serverdə** tətbiq olunur (`/api/reels?platform=`) — client-də
süzsək offset kursoru süzülmüş dəstlə uyğunsuzlaşır və səhifələmə element atlayır.

⚠️ **MİQRASİYA BUILD-DƏN ƏVVƏL İŞLƏMƏLİDİR.** `/reels` statik prerender olunur, yəni
`next build` zamanı DB-yə sorğu gedir. Sxem dəyişikliyi tətbiq olunmayıbsa **build-in
özü sınır** (`Export encountered errors on following paths: /reels/page`), sadəcə runtime
yox. Düzgün sıra: `git pull` → `prisma migrate deploy` → `next build`.

Bu artıq **avtomatlaşdırılıb** — [.github/workflows/deploy.yml](.github/workflows/deploy.yml)
`./deploy.sh`-dan əvvəl `prisma migrate deploy` işlədir (`deploy.sh` serverdədir və
miqrasiya işlətmir). İki incəlik: `prisma/` qovluğu konteynerə **mount olunur**, çünki
image-dəki nüsxə build vaxtı `COPY` olunub və yeni miqrasiyalar orada yoxdur; `script_stop:
true` isə miqrasiya sınanda 9 dəqiqəlik build-ə keçməyi dayandırır.

## Yalnız PlayStation

Reels-də **Epic oyunları göstərilmir** — hər üç yerdə `store: "PS"` süzgəci var:
Telegram oyun axtarışı, admin məhsul seçicisi (`/api/admin/reels/products`) və sürüm
namizədləri (`findEditionCandidates`, orada `store: base.store` ilə).

⚠️ `platform: { not: "PC" }` YAZMA — SQL-də `NULL != 'PC'` → `NULL` olduğu üçün
platform-u boş olan sətirlər də süzülüb atılır. `store` NOT NULL və defaultu `"PS"`-dir,
ona görə düzgün süzgəc odur.

## Başlıq

Telegram-dan gələn videonun başlığı **yalnız caption-dan** götürülür. Əvvəllər mənbə adı
("TikTok video") qoyulurdu — feed-də mənasız görünürdü. Caption yoxdursa başlıq **boş**
qalır və oyun seçiləndə oyunun adı ilə dolur; feed boş `<h2>` render etmir, admin
siyahısında "(başlıqsız)" göstərilir.

Kod düzəldi, amma **köhnə sətirlər qaldı** — onlar üçün bir dəfəlik təmizləyici var:
`npm run clean:reeltitles` ([scripts/cleanReelTitles.ts](scripts/cleanReelTitles.ts),
`--dry-run` dəstəkləyir, idempotentdir). Başlıq `""` olur, `null` yox — sütun nullable
deyil.

## Təkrar-önləmə (eyni video təkrar görünməsin)

İki ayrı səbəb var idi və hər ikisi həll olunub:

1. **Giriş nöqtəsi hamı üçün eyni idi** — `sortOrder → createdAt` sıralaması sabitdir
   və feed həmişə offset 0-dan başlayırdı. İndi sıra ziyarətə məxsus `seed` ilə
   qarışdırılır ([lib/reelRanking.ts](lib/reelRanking.ts)).
2. **İzlənmə yadda qalmırdı** — per-user qeyd YOX idi, yalnız qlobal `viewCount`.
   İndi cihaz dəftəri var ([reelSeen.ts](components/reels/reelSeen.ts),
   `localStorage["honsell:reels-seen"]`, ~500 id ring buffer).

**Sıralama formulu:** `recencyBucket(createdAt) * 1000 + seededHash(id, seed) % 1000`
— yaş 7 günlük səbətlərə bölünür, hər səbətin İÇİ qarışdırılır. Yəni bu həftəkilər
(qarışıq) əvvəldə, sonra keçən həftə. Tam təsadüfi sıralama yeni kampaniya videosunu
kataloqda itirərdi; sırf "ən yenilər" isə köhnə yaxşı videoları bir daha göstərməzdi.

⚠️ Dəyişəndə **`npm run test:reelranking`** işlət (determinizm + səbət intizamı).

**Endpoint:** `POST /api/reels/feed` (`force-dynamic`, keşlənmir). GET deyil, çünki
gövdədə 500-ə qədər `excludeIds` gedir. Keşlənən `GET /api/reels` **silinməyib** —
statik səhifə və deep link onu işlədir.

⚠️ **`excludeIds` səhifələmə boyu DONDURULUR** (`excludeRef`). Scroll edərkən yeni
tamamlanan videoları süzgəcə əlavə etsək server hovuzu kiçilir, offset-lər sürüşür və
istifadəçi element atlayır/təkrar görür. Yeni siyahı yalnız yeni feed sessiyasında
(kateqoriya/platforma dəyişimi, restart) tətbiq olunur.

⚠️ **"Görülmüş" = video SONUNA ÇATIB**, `loop` səbəbindən `ended` hadisəsi HEÇ VAXT
işə düşmür — `onTimeUpdate` ilə `currentTime >= duration - 0.3` yoxlanılır
([ReelSlot.tsx](components/reels/ReelSlot.tsx)). Bu, ciddi meyardır: sürətlə ötürülən
video bağlanmır. Təkrarlar hiss olunmağa davam edərsə həddi 50%-ə endirmək bir sətirlik
dəyişiklikdir.

⚠️ Mövcud `viewedThisSession` + `POST /api/reels/[id]/view` AYRI məqsəd daşıyır (qlobal
analitika sayğacı) — təkrar-önləmə ilə qarışdırma.

**Tükənmə:** hovuz boşalanda `exhausted: true` gəlir və `ReelExhaustedScreen`
göstərilir ("Əvvəldən başla" → dəftər təmizlənir + yeni seed). Bu, `EmptyState` ilə
QARIŞDIRILMAMALIDIR — o, "kataloqda heç video yoxdur" halıdır. Fərq dəftərin boş olub
olmamasından bilinir.

## "Saxla" (düyməsi HAZIRDA GİZLİDİR — mexanizm qalır)

⚠️ **Rail-də saxla düyməsi YOXDUR** (ekran büdcəsi qərarı, yuxarıdakı bölməyə bax).
Aşağıdakı mexanizmin hamısı işlək qalır və `SAVED` feed-i onu oxuyur; sadəcə **yazan
düymə yoxdur**, yəni yeni `ReelBookmark` yaranmır. Geri qaytarmaq = rail-ə düymə əlavə
etmək (`useReelInteractions().toggleSave` hazırdır).

Bir düymə, **iki fərqli hədəf** — reel kateqoriyasına görə:

| Kateqoriya | Hara yazılır | Niyə |
| --- | --- | --- |
| `GAME` | mövcud **`Favorite`** cədvəli (`/api/favorites`) | Orada endirim bildirişləri var və saxlanan şey konkret OYUN-dur |
| `STREAMING` | yeni **`ReelBookmark`** (`POST /api/reels/[id]/bookmark`) | Film/serial heç bir məhsula bağlı deyil — yalnız videonun özü var |

⚠️ Oyun favoritə düşəndə **panelde SEÇİLİ sürüm** yazılır, `ctaTargetId` yox —
istifadəçi Ultimate sürümə baxıb saxlayırsa favoritlərdə Standart görməməlidir.
Seçim `ReelStateProvider.selectedEditions`-dədir, çünki sürüm çipləri `ReelBuyPanel`-də
(ReelSlot içində), "Saxla" düyməsi isə həm orada, həm də **desktop yan raildə**
(ReelSlot-dan KƏNARDA) olur — hər ikisi eyni seçimi görməlidir.

Per-user "saxlanıldı" vəziyyəti: film/serial üçün `/api/reels/state` (batch, `saved`
sahəsi), oyun üçün `useFavorites().has()`.

**"Saxladıqlarım" feed-i** (`category=SAVED`) hər iki mənbəni birləşdirir: bookmark
edilmiş reels + favorit oyuna aid reels (`ctaTargetId` VƏ `editionGameIds hasSome`
üzrə — istifadəçi hansı sürümü saxlayıbsa reel yenə çıxsın). Düymə gizli olduğu üçün
praktikada **yalnız favorit oyun** qolu dolur.

⚠️ `SAVED`-də NƏ görülmüş süzgəci, NƏ də qarışdırma tətbiq olunur — saxlanılan siyahı
proqnozlaşdırılan olmalıdır. Həmçinin `localStorage`-a **yazılmır**: müvəqqəti baxışdır,
yoxsa növbəti giriş boş siyahı ilə açılardı.

## Deep link — `/reels?r=<id>`

⚠️ `page.tsx`-də `searchParams` işlətmək route-u **dinamik edir** və bütün keşləmə
arxitekturasını sındırır. Parametr **client-də** `useSearchParams()` + məcburi
`<Suspense>` sərhədi ilə oxunur, reel `GET /api/reels/[id]`-dən çəkilib feed-in başına
qoyulur. Saxlanmış seçim **dəyişdirilmir** — bu, bir dəfəlik baxışdır.

Linki hər iki rail-dəki **Paylaş** düyməsi yaradır (`useReelInteractions().share()`):
mobil-də `navigator.share` native vərəqi açır, masaüstündə link buferə kopyalanır və
düymə qısa müddət "Kopyalandı" göstərir (`navigator.clipboard` HTTPS tələb edir).

## Keşləmə arxitekturası (ƏN VACİB QAYDA)

Feed səhifəsi **statik/edge-keşlənən** qalmalıdır → `app/reels/page.tsx` içində
`cookies()` / `getCurrentUser()` **HEÇ VAXT** çağırma (homepage ilə eyni prinsip).

- İlk səhifə: `getFirstReelsPageCached(category)` → `unstable_cache`, tag **`"reels"`**,
  `revalidate: 300`. Funksiya **arqumenti avtomatik keş açarına düşür**, ona görə hər
  kateqoriya öz girişini alır; tag hamısında eynidir ki, `revalidateReels()` bir çağırışla
  hamısını sıfırlasın.
- Sonrakı səhifələr: `GET /api/reels?cursor=N` (offset kursoru, `REELS_PAGE_SIZE = 8`,
  `take: limit+1` ilə `hasMore` təyini).
- Per-user vəziyyət (bəyəndim/dislike) feed cavabında **yoxdur** — `POST /api/reels/state`
  (`force-dynamic`) batch endpoint-indən client-də paint-dən sonra gəlir.
- Admin hər CRUD-dan sonra `revalidateReels()` ([lib/revalidate.ts](lib/revalidate.ts)) —
  `revalidateTag("reels")` + `revalidatePath("/reels")`. Telegram callback da çağırır.

## Client oynatma mexanikası

- CSS `snap-y snap-mandatory` + `scrollSnapStop: always`; slot hündürlüyü
  `h-[100dvh] sm:h-[92dvh]`.
- **Tək** `IntersectionObserver` (root = scroller, threshold `0.6`) → `activeIndex`.
- Role state machine: `active` (oynayır) / `preload` (±1, `<video>` mount olunur, pauzada) /
  `dormant` (yalnız poster `<img>`, video DOM-da yoxdur).
- Poster `<img>` anında paint olunur, `onPlaying`-də `opacity-0` ilə itir.
- Autoplay blokda (`NotAllowedError`) → `needsTap`, mərkəz Play ikonu.
- Səs qlobaldır (`globalMuted`), `M` klavişi toggle; `↑/↓` naviqasiya.

### Səs davranışı ([reelSound.ts](components/reels/reelSound.ts))

⚠️ **Cihazın səs DÜYMƏLƏRİ brauzerə ötürülmür.** Mobil platformalarda bu hadisə
səhifəyə ümumiyyətlə çatmır; masaüstündə yalnız bəzi brauzerlər `AudioVolumeUp`
klavişini verir (macOS-da OS onu udur). Yəni "telefonun səsini artıranda feed-in səsi
açılsın" birbaşa AŞKARLANA BİLMİR — bunu vəd edən kod yazma. Əvəzində üç mexanizm var:

1. **Seçim yadda saxlanılır** (`localStorage["honsell:reels-sound"]`) — bir dəfə səs
   açılırsa növbəti girişlərdə də açılmağa cəhd olunur. Ən çox təsir edən budur.
2. **Səsli avtoplay cəhdi** — brauzer `NotAllowedError` verirsə video **səssiz
   oynadılır** (dayandırılmır) və UI səssizə qayıdır. Saxlanmış seçim POZULMUR:
   Chrome-un media engagement göstəricisi artdıqca sonrakı girişdə keçə bilər.
   Bunun üçün `ReelSlot` `onSoundBlocked` prop-u ilə valideynə xəbər verir —
   valideyn yalnız state-i dəyişir, `storeSoundPreference` ÇAĞIRMIR.
3. **İlk toxunuş səsi açır** — səssiz ikən videoya toxunmaq pauza yox, səs açır
   (TikTok davranışı). Səs açıldıqdan sonra toxunuş adi pauza/oynat olur.
   Üst sağda "Səs üçün toxun" nişanı bunu bildirir.
- Sonsuz scroll: `activeIndex >= items.length - 3` olanda `loadMore()`.
- `viewedThisSession` Set — izlənmə ≥2s (və ya `durationMs*0.5`) sonra **bir dəfə**
  `POST /api/reels/[id]/view` (`keepalive`). Server tərəfdə dedup **yoxdur**, sadə increment.

## Layout: mobil vs desktop

Action düymələri İKİ yerdə render olunur, hər ikisi eyni `useReelInteractions` hook-unu
işlədir:
- **Mobil** (`xl:hidden`): `ReelActionRail` — video ÜZƏRİNDƏ overlay, `ReelSlot` içində.
- **Desktop** (`hidden xl:flex`): `ReelSideRail` — videonun KƏNARINDA, `ReelsFeedClient`-də,
  yalnız aktiv reel üçün.

⚠️ `ReelSideRail` mütləq `key={activeItem.id}` ilə render olunmalıdır — `useReelInteractions`
like sayının baseline-ını per-instance `useRef`-də saxlayır; remount olmasa köhnə baseline
qalır və saylar sürüşür.

## Ekran büdcəsi (ƏN VACİB UX QAYDASI)

Feed bir dəfə 12 interaktiv elementə çatmışdı və hamısı ağ **"Səbətə at"** düyməsi ilə
yarışırdı. İndi **6**-dır. Yeni düymə əlavə edəndə bunu POZMA — nə isə əlavə edirsənsə,
nəyi çıxardığını da de.

| Yer | Nə var |
| --- | --- |
| Sol üst | home |
| Üst mərkəz | kateqoriya çipi (`Oyunlar ▾`) + "Saxladıqlarım" düyməsi |
| Sağ üst | səs |
| Sağ rail | bəyən, rəy yaz, paylaş — ikon + etiket + **say yalnız `> 0` olanda** |
| Alt | məhsul kartı (kaver + ad + qiymət + səbət) |

**Rail-dən qəsdən çıxarılanlar:** dislike (sıralama ona baxmır — `lib/reelRanking.ts`
yalnız `createdAt`+seed işlədir; ticarət feed-ində mənfi siqnal yersizdir), baxış sayı
(kiçik rəqəm məhsulun boş olduğunu elan edir → ZƏRƏR verir), "Saxla", səs.

⚠️ **API-lər silinməyib.** `react(-1)`, `toggleSave`, `POST /api/reels/[id]/bookmark`,
`ReelReaction`/`ReelBookmark` cədvəlləri və `/api/reels/state`-in `saved` sahəsi qalır —
sadəcə onları çağıran düymə yoxdur. Geri qaytarmaq bir düymədir və mövcud data itmir.

⚠️ **"Saxla"-nın silinməsinin nəticəsi:** `ReelBookmark`-a yazan YEGANƏ yol o düymə idi.
Yəni **film/serial artıq saxlanıla bilmir**; `SAVED` feed-i praktikada yalnız favorit
oyunlara aid reels ilə dolur (favorit məhsul səhifəsindən əlavə olunur). Film tərəfini
geri istəyirsənsə rail-ə düyməni qaytarmaq kifayətdir.

⚠️ İki rail **eyni düymə dəstini** göstərməlidir — fərqli olsalar istifadəçi cihaz
dəyişəndə funksiya itirdiyini sanır.

## Kateqoriya çipi + seçim vərəqi

Üstdə 4 tab-lıq sətir yox, **tək çip** var: `🎮 Oyun ▾` (film rejimində aktiv platforma
da yazılır: `🎬 Film & Serial · Netflix ▾`). Kateqoriya gündəlik dəyişilən şey deyil —
bir dəfə seçilir və `localStorage`-da qalır, ona görə daimi sətir yer israfı idi.

[ReelCategoryGate.tsx](components/reels/ReelCategoryGate.tsx) **İKİ rolda** işlədilir və
fərq `onClose` prop-undan bilinir:

| Rol | `onClose` | Davranış |
| --- | --- | --- |
| İlk giriş qapısı | **verilmir** | bağlana bilmir — seçim məcburidir |
| Çipdən açılan vərəq | verilir | X + fon toxunuşu ilə bağlanır, hazırkı seçim ✓ ilə işarəli |

⚠️ **"Saxladıqlarım" vərəqdə YOXDUR** — çipin yanında öz düyməsi var (toggle: SAVED-də
ikən basmaq əvvəlki feed-ə qaytarır, `previousCategoryRef`). Səbəb: saxlanmış siyahıya
baxmaq tez-tez edilən hərəkətdir, kateqoriya isə bir dəfə seçilir — ikisi eyni menyuda
olmamalıdır.

⚠️ İlk girişdə vərəq bağlana bilməməlidir: seçim həll olunana qədər feed ümumiyyətlə
render olunmur (SSR-də hansısa kateqoriyanı göstərsək qayıdan istifadəçi bir an yanlış
feed-i görür — SSR HTML hidrasiyadan ƏVVƏL paint olunur).

⚠️ "Saxladıqlarım" **ilk girişdə göstərilmir** — istifadəçinin hələ heç nəyi yoxdur,
boş feed ilə qarşılaşardı.

Platforma süzgəci də vərəqin içindədir (əvvəl üst sətirdə idi) — süzgəc süzgəcin yanında
olsun deyə. Gizli qalmasın deyə **aktiv platforma çipin yazısına düşür**.

## Media boru xətti

Videolar R2-də (`reels/…mp4`, poster `reels/posters/…jpg`), Next image optimizer-dən
keçmir — birbaşa `<img src>` / `<video src>`.

Üç ingest yolu:
1. **Admin fayl yükləmə** — `uploadAdminVideo` → presigned R2 PUT (progress XHR ilə).
   Poster brauzerdə `<video>+<canvas>` ilə çıxarılır (`captureVideoPoster`), ölçü+müddət
   də oradan gəlir. HEVC faylı yükləmədən əvvəl bloklanır.
2. **URL idxalı** — `POST /api/admin/reels/video-import` serverdə fetch edib R2-yə yazır
   (maks 200MB). Poster `captureVideoPosterFromUrl` ilə; CORS taint olarsa `null` qaytarır.
3. **Telegram botu** — aşağıdakı ayrıca bölməyə bax.

## Telegram ingest axını

Video faylı və ya TikTok/Instagram/YouTube linki göndərilir; `yt-dlp` endirir, `ffmpeg`
H.264 + `+faststart`-a çevirir + poster çıxarır, reel **qaralama** (`isPublished:false`)
yaradılır. Sonra:

```
video → "Bu nədir?"  ┌─ 🎬 Film/Serial → platforma düymələri → yayım
                     ├─ 🎮 Oyun → "Oyunun adını yaz" → mətn → oyun düymələri
                     │            → sürümlər AVTO doldurulur → yayım
                     │            └─ 🕹️ "Oyunsuz yayımla" ────┐
                     └─ 🕹️ Ümumi (məhsulsuz) ─────────────────┴→ CTA-sız yayım
```

## "Ümumi oyun məzmunu" (məhsulsuz reel)

Hər video konkret oyunun reklamı deyil — setup turu, konsol müqayisəsi, məzəli an,
kanal anonsu. Əvvəllər yeganə yol oyun seçmək idi: admin ya **səhv oyun bağlayırdı**,
ya da qaralama asılı qalırdı (`tgStage` mətn gözləyən halda).

İndi çıxış **iki yerdə** var və hər ikisi eyni callback-ə (`rk|<reelId>|X`) gedir:
növ sualında ayrıca düymə, və oyun axtarışının hər nəticəsində (siyahı gələndə də,
`0 nəticə` olanda da) "🕹️ Oyunsuz yayımla" sətri.

**Necə saxlanılır:** `category: "GAME"` + `ctaType: "URL"` + `ctaHref: null` = **CTA
yoxdur**. Ayrıca bayraq LAZIM DEYİL — feed bunu onsuz da düzgün oxuyur: `lib/reels.ts`
məhsulu boş qoyur, `hasBuyPanel` false olur, rail-dəki səbət düyməsi `product || href`
şərti ilə gizlənir. Kart olmadığı üçün videonun başlığı **görünür** (kart varkən gizlənir).

⚠️ Bu budaqda `tgStage` mütləq sıfırlanır — istifadəçi əvvəl "🎮 Oyun" basıb, sonra
fikrini dəyişib bu düyməyə basa bilər; qaralama mətn gözləyən qalsa növbəti yazdığı söz
yenidən oyun axtarışı kimi oxunardı.

Admin paneldən də eyni şey alınır: CTA tipi `URL`, link xanası **boş** (admin API-si
`ctaHref`-i məcbur etmir).

Callback formatları (limit **64 bayt**, cuid = 25 simvol):

| Prefiks | Format | Uzunluq |
| --- | --- | --- |
| `rk` | `rk\|<reelId>\|G⎮S⎮X` — növ seçimi (`X` = məhsulsuz) | 30 |
| `rp` | `rp\|<reelId>\|<platformCode>` — platforma | ~35 |
| `rg` | `rg\|<reelId>\|<gameId>` — oyun seçimi | 54 |

**Söhbət state-i:** düymə cavabları `reelId`-ni callback_data-da daşıyır, amma **mətn**
cavabı (oyun adı) heç nə daşımır — ona görə `Reel.tgChatId` + `Reel.tgStage`
(`GAME_NAME`) sütunları var. Yeni video gələndə həmin chat-ın köhnə gözləyən qaralaması
sərbəst buraxılır (`clearPendingStage`), yoxsa növbəti mətnin hansı reel-ə aid olduğu
qeyri-müəyyən olur. Yayımdan sonra `tgStage = null`.

**Mesaj emalı sırası vacibdir:** video/link həmişə YENİ qaralama başladır, sadə mətn isə
yalnız gözləyən qaralama varsa oyun axtarışı kimi oxunur.

⚠️ Telegram-da checkbox yoxdur, ona görə oyun seçiləndə **sürümlər admin təsdiqi olmadan**
`findEditionCandidates()`-dən doldurulur. Təsdiq mesajı neçə sürüm əlavə olunduğunu və ən
ucuz qiyməti yazır ki, admin paneldən yoxlaya bilsin.

### ⚠️ Ağır iş HEÇ VAXT cavab yolunda olmamalıdır

Telegram webhook cavabını ~60 saniyə gözləyir; gecikmə olarsa **eyni update-i təkrar
göndərir**. Əvvəllər endirmə+çevirmə (yt-dlp 150s + ffmpeg 180s) 200 qaytarılmazdan
əvvəl işləyirdi → eyni video **8 dəfə** emal olunurdu, hər dəfə yeni "Video endirilir..."
mesajı gəlirdi və paralel ffmpeg-lər 4GB serverdə bir-birini boğub
`ffmpeg vaxt aşımına uğradı` verirdi. Bu, ffmpeg problemi kimi görünür — deyil.

İndi üç müdafiə var:
1. `runIngest()` **fon rejimində** işləyir, webhook 200-ü dərhal qaytarır
   (`next start` uzunömürlü Node prosesidir, cavabdan sonra iş davam edir).
2. `seenUpdateIds` — təkrar gələn `update_id` atılır.
3. `ingestingChats` — eyni chat-da paralel ingest bloklanır.

⚠️ **Yeni ağır əməliyyat əlavə edəndə onu mütləq `runIngest` kimi cavabdan sonra işlət.**

### Remux > transcode

TikTok/Instagram/YouTube endirmələri demək olar həmişə **onsuz da H.264+AAC**-dır.
`processFile()` əvvəlcə `probeCodecs()` ilə yoxlayır: uyğundursa yalnız konteyneri
remux edir (`-c copy -movflags +faststart`) — dəqiqələr əvəzinə saniyələr. Yenidən
kodlaşdırma yalnız codec uyğun olmayanda və ya en > 1920 olanda işə düşür.

### `allowed_updates` tələsi (bu problem İKİ DƏFƏ təkrarlanıb)

Webhook `["message","channel_post"]` ilə qeyd olunubsa Telegram **inline düymə basmalarını
ümumiyyətlə göndərmir** — server tamamilə səssiz qalır, düymə sonsuz "saat" ikonunda
ilişir, log-da heç bir xəta görünmür. Bu, kod xətası kimi görünür, amma deyil.

Yoxlama: `curl "https://api.telegram.org/bot<TOKEN>/getWebhookInfo"` → `allowed_updates`
içində `callback_query` olmalıdır.

İndi `ensureCallbacksAllowed()` ([lib/telegram.ts](lib/telegram.ts)) bunu **özü bərpa edir**:
proses ömründə bir dəfə `getWebhookInfo` çağırır və `callback_query` yoxdursa `setWebhook`-u
təkrarlayır. Serverdə işlədiyi üçün **serverin öz secret-ini** işlədir.

⚠️ **Lokal `.env`-dən `setWebhook` ÇAĞIRMA.** Oradakı `TELEGRAM_ALLOWED_IDS` plasseholderdir
(`123456789,987654321`) — yəni fayl prod Telegram konfiqurasiyası deyil (yalnız token
realdır). Səhv `secret_token` webhook-u tamamilə sındırar.

**Toplu yükləmə** (admin "Toplu yüklə"): hər fayl → avto poster + fayl adından başlıq →
`isPublished:false` qaralama. Admin sonra CTA/platforma verib yayımlayır.

## Tələlər / bilinməli məqamlar

- **HEVC/H.265 bloklanır** — Chrome/Firefox oynatmır. `detectFourccFromBytes` mp4
  baytlarında `stsd` fourcc axtarır (`avc1` OK, `hvc1/hev1/dvh1/dvhe` rədd). Client
  yükləmədən əvvəl, Telegram isə ffmpeg yoxdursa yoxlayır.
- **Server binary-ləri** — `ffmpeg`, `ffprobe`, `yt-dlp` Docker image-də olmalıdır
  (`FFMPEG_PATH` / `FFPROBE_PATH` / `YTDLP_PATH` ilə override). Yoxdursa link ingest
  işləmir; `checkIngestBinaries()` graceful fallback verir.
- **Instagram cookie-ləri** — yt-dlp login-siz Instagram/Facebook media qaytarmır;
  `YTDLP_COOKIES_FILE` (Netscape cookies.txt) və ya `YTDLP_COOKIES_FROM_BROWSER` lazımdır.
  Cookie yalnız `AUTH_HOSTS`-a (instagram/facebook/fb.watch) tətbiq olunur.
- **Telegram env-ləri** — `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`,
  `TELEGRAM_ALLOWED_IDS` (vergüllə). Allowlist boşdursa **heç kim** reel əlavə edə bilmir.
  Telegram `getFile` limiti ~20MB.
- **Tip dublikatı qəsdəndir** — `ReelFeedItem` həm [lib/reels.ts](lib/reels.ts) (server),
  həm [components/reels/types.ts](components/reels/types.ts) (client) içindədir. Client
  komponent `lib/reels.ts`-i import etsə `lib/prisma` bundle-a düşür və `next build`
  sınır (tsc keçsə də). **İkisini birlikdə yenilə.**
- `posterUrl` sxemdə `String` (nullable deyil) — poster yoxdursa boş sətir `""` yazılır,
  feed video first-frame-ə düşür.
- Like sayları `Math.max(0, …)` ilə qorunur, çünki feed keşi 5 dəqiqəyə qədər köhnə ola bilər.
- **Reels qiymətləri 5 dəqiqəyə qədər köhnə ola bilər** — skreyp/məzənnə dəyişikliyi
  `"reels"` tag-ını sıfırlamır, yalnız `revalidate: 300` işləyir. Səbətə/checkout-a düşən
  qiymət onsuz da yenidən hesablanır, ona görə bu göstərim gecikməsidir, qiymət səhvi yox.
- Şərh sayı client-də `commentDeltas` ilə düzəldilir (keşlənmiş sayın üstünə delta).

---

# Qiymət güdmə (GamePriceWatch — admin əl ilə qeyd edir)

Oyunla maraqlanan, amma **qiyməti baha görüb almayan** müştəri üçün: admin
`/admin/price-watch`-də nömrə + oyun qeyd edir, oyun **endirimə düşən kimi**
avtomatik WhatsApp mesajı gedir.

`Favorite`-dan fərqi QƏSDƏNDİR: favorit **qeydiyyatlı istifadəçi** tələb edir
(`userId` + e-poçt), güdülən müştərilərin isə əksəriyyəti WhatsApp/Instagram-dan
yazır və hesabı yoxdur. Ona görə `GamePriceWatch`-də **`userId` sütunu YOXDUR** —
telefon nömrəsi tək identifikatordur.

## Fayl xəritəsi

| Qat | Fayl |
| --- | --- |
| Client-safe tip + status məntiqi | [lib/priceWatchShared.ts](lib/priceWatchShared.ts) |
| Server (DB + göndəriş) | [lib/priceWatch.ts](lib/priceWatch.ts) |
| WhatsApp mətni | `sendPriceWatchWhatsApp` ([lib/orderNotifications.ts](lib/orderNotifications.ts)) |
| Tetikləyici | [app/api/scrape-ps-store/route.ts](app/api/scrape-ps-store/route.ts) Phase 4 |
| Admin UI | [app/admin/price-watch/PriceWatchAdminClient.tsx](app/admin/price-watch/PriceWatchAdminClient.tsx) |
| Admin API | [app/api/admin/price-watch/route.ts](app/api/admin/price-watch/route.ts) |

## Data modeli ([prisma/schema.prisma](prisma/schema.prisma) ~1850)

- **`GamePriceWatch`** — `phone` (E.164), `name?`, `gameId`, `note?`,
  `basePriceAznCents?` (qeyd anındaki qiymət möhürü), `isActive`,
  `lastNotifiedAt?`, `notifyCount`. `@@unique([phone, gameId])`.
- **`GamePriceWatchNotification`** — dedup, `@@unique([watchId, discountStartedAt])`.

## Trigger

**Yalnız endirimsiz → endirimli keçidi.** Ayrıca cron YOXDUR — qiymət yalnız
scrape-də dəyişir, ona görə mövcud favorit bildirişləri ilə **eyni yerdən**
(Phase 4, `newlyDiscounted` dövrü) tetiklənir.

Dalğa açarı `discountWaveKey()` = `discountEndAt ?? now` — `FavoriteNotification`
ilə eyni prinsip. Oyun tam qiymətə qayıdıb yenidən endirimə düşsə açar dəyişir və
müştəri **yeni mesaj alır**; eyni dalğada təkrar scrape unique constraint-ə düşür.

## Tələlər / bilinməli məqamlar

- ⚠️ **Güdmə bloku `favRows.length === 0` yoxlamasından ƏVVƏL olmalıdır.** Phase
  4-dəki dövr favorit sətri olmayan oyunu `continue` ilə atır; güdmə blokunu ondan
  sonra qoysan güdülən oyunların əksəriyyətində (favoriti olmayanlar) mesaj **heç
  vaxt getmir**. Səhv səssizdir — log-da heç nə görünmür.
- ⚠️ **Dedup sətri mesajdan ƏVVƏL yaradılır, uğursuzluqda geri alınır.** Tərsi
  (əvvəl göndər, sonra yaz) olsa yazma sınanda müştəri hər scrape-də təkrar mesaj
  alar — spam riski uğursuz göndərişdən betərdir.
- ⚠️ **`basePriceAznCents` yalnız YARADILANDA yazılır.** Admin eyni cütü təkrar
  əlavə edəndə API upsert kimi davranır, amma baza qiymətinə **toxunmur** — yoxsa
  müştərinin ilk soruşduğu (baha) qiymət itər və mesajdaki "əvvəl 62 ₼ idi"
  müqayisəsi mənasız olar.
- ⚠️ **`isOnSale` üçün `discountPct` işlədilir, `discountTryCents != null` YOX.**
  `computeDisplayPrice` bitmiş endirimi özü ləğv edir
  ([lib/pricing.ts:288](lib/pricing.ts#L288)), ona görə xam sütuna baxsan bitmiş
  endirim admin panelində "aktiv" görünər.
- **"İndi göndər"** düyməsi yalnız endirim AKTİV olanda görünür (qeyd endirim
  başladıqdan sonra yazılıbsa keçid anı qaçıb). Dedup sətrini `upsert` edir —
  admin qərarı dedup-dan üstündür, amma sonrakı scrape təkrar göndərmir.
- **Mesaj mətni favorit mesajından AYRIDIR** — bu müştəri saytda favorit
  qoymamışdır, ona "favoritinizdəki oyun" yazsan nədən danışdığımızı anlamaz.
  Əvəzinə "soruşduğunuz oyun".
- Oyun kataloqdan silinsə qeyd də gedir (`onDelete: Cascade`); oyun **deaktiv**
  olsa qeyd qalır və admin panelində "Oyun deaktiv" xəbərdarlığı görünür.
- `WASENDER_API_KEY` yoxdursa qeydlər saxlanılır, **mesaj getmir** — admin
  panelində bu, banner kimi göstərilir.

---

# Rəy linki ödəniş təsdiqi mesajında (CRM + sayt)

Müştəri ödəniş təsdiqi mesajını alanda rəy linki **eyni mesajın sonunda** gəlir, ayrıca
mesaj göndərilmir. İki ayrı mexanizm var. Onlar qəsdən birləşdirilməyib:

| Mənbə | Link | Harada |
| --- | --- | --- |
| CRM təsdiqləri (abunə uzatma, kabinet təyini, music satışı) | `/rey/<token>` (`WhatsappReviewInvite`) | `offerReviewLink` ([lib/whatsappReviewInvites.ts](lib/whatsappReviewInvites.ts)) → `POST /api/partner/review-links` |
| Sayt sifarişi təsdiqi (oyun, xidmət, Honsell gift card) | `/review/<token>` (`ReviewInvite`, sifarişə bağlı) | `issueReviewInvite` URL qaytarır → `sendOrderApprovedWhatsApp({ reviewUrl })` |

- **Sayt sifarişində yeni dəvət YARADILMIR.** Hər sifarişin onsuz da e-poçtla gedən
  `/review/` dəvəti var. WhatsApp eyni linki daşıyır, yoxsa müştəri eyni sifarişə iki
  dəfə rəy yaza bilərdi.
- **CRM limiti mağazadadır:** telefon üzrə `SUBMITTED` dəvət varsa link heç vaxt
  verilmir, yoxdursa son dəvətdən 30 gün keçməlidir (`REVIEW_LINK_COOLDOWN_DAYS`). Nömrənin sahibi (`verifiedPhone`)
  Profil → Abunəliklərim-dən rəy yazıbsa da (`Testimonial.subscriptionRef`) link getmir.
  CRM-in bank modalından (`/api/partner/review-invites`) göndərilən dəvət də sayılır, çünki eyni cədvəldir.
  Mağaza adminindəki `/admin/whatsapp-reviews` (əl ilə dəvət + "Abunəliyi bitənlər") 2026-12-də silinib;
  rəyə **"Honsell cavabı"** indi `/admin/testimonials`-dadır — HƏR rəy üçün (`POST /api/admin/testimonials/[id]/reply`,
  şəkil `/api/admin/testimonials/reply-image`). Köhnə `/niye/<token>` linkləri işləyir, cavablara baxan admin yoxdur.
- **Məhsulsuz dəvət:** CRM məhsulu (Netflix slotu) mağaza kataloqunda yoxdur, ona görə
  dəvət `productTitle` + `platform` ilə yaranır, `products` boşdur, **satış qeydi
  yaranmır**. `/rey` verify-ı boş siyahıda heç nə yaratmır.
- `sendWhatsapp: false`: mağaza mesaj göndərmir, CRM öz mesajına əlavə edir.
- `externalRef` olan retry limitə düşmür və mövcud linki qaytarır. Bank sətri olan
  təsdiqdə açar `crm:cardTransaction:<id>`-dir, ona görə CRM-in `/bank/payments` ⭐
  statusu (köhnə əl modalı ilə eyni açar) avtomatik dolur.

# CRM → sayt hesabı sorğusu (müştəri sinxronu)

`GET /api/partner/customers?phone=<p>[&phone=<p2>]` ([route.ts](app/api/partner/customers/route.ts),
`requirePartnerKey`) — CRM müştəri səhifəsi telefona uyğun sayt hesablarını (balanslar, seqment,
sifariş sayı/xərc, son 15 alış) canlı oxuyur. Uyğunlaşma `User.phone`-un **son 9 rəqəmi** ilə,
raw SQL-də (`regexp_replace` — telefon sərbəst formatda saxlanılır, `phoneCandidates` boşluqlu
formatı tutmur). Yalnız oxumadır; cavab formasını dəyişəndə CRM-in `HonsellStoreAccount`
tipini ([psCustomer/lib/honsell-store.ts](../psCustomer/lib/honsell-store.ts)) də yenilə.

# Giriş və qeydiyyat — WhatsApp nömrəsi (2026-11)

⛔ **Giriş = WhatsApp nömrəsi + şifrə və ya şifrəsiz WhatsApp kodu. Qeydiyyatda e-poçt YOXDUR. WhatsApp nömrəsi məcburidir**
(sahibin qərarı). "E-poçtla daxil ol" yalnız köhnə hesablar üçün ehtiyat linkdir (LoginForm altında).

| Qat | Fayl |
| --- | --- |
| WhatsApp kodu (`PhoneOtp`, məqsədlər ABUNELIK/SIGNUP/RESET/VERIFY/LOGIN) | [lib/abunelik/otp.ts](lib/abunelik/otp.ts) — `issueOtp`, `consumeOtp`, `hasRecentOtp` |
| Hesab seçimi (saf) | [lib/phoneAuthShared.ts](lib/phoneAuthShared.ts) + `npm run test:phoneauth` |
| Nömrəyə görə hesablar, yarat/mənimsə | [lib/phoneAccount.ts](lib/phoneAccount.ts) — `findPhoneCandidates`, `createOrClaimPhoneAccount`, `promoteCrmAccount` |
| Placeholder e-poçt | [lib/crmAccountEmail.ts](lib/crmAccountEmail.ts) — `sitePlaceholderEmail` (`<rəqəmlər>@tel.honsell.invalid`), `isPlaceholderEmail` (`*.invalid`) |
| API | `/api/auth/login` (`phone` və ya `email`), `/api/auth/register` (kod) + `/register/verify` (hesab), `/api/auth/forgot-password` + `/reset-password` (`channel: "whatsapp"`), `/api/auth/phone/{send,verify}`, `/api/auth/phone-login/{send,verify}` (şifrəsiz kodla giriş) |
| UI | [LoginForm](components/auth/LoginForm.tsx) (`variant` card/page — /login da onu işlədir), [RegisterForm](components/auth/RegisterForm.tsx), [ForgotPasswordForm](components/auth/ForgotPasswordForm.tsx), [/nomre-tesdiqi](app/nomre-tesdiqi/page.tsx) |

- **Nömrə sübutu YALNIZ `PhoneOtp` kodudur** (WhatsApp-a gedir, nömrəyə bağlıdır). `User.otpCode` (köhnə e-poçt qeydiyyatı,
  e-poçtla bərpa) sübut DEYİL — `verifiedPhone`-u onunla yazma. Köhnə `/api/auth/verify-otp`, `/resend-otp` yalnız
  yarımçıq köhnə e-poçt qeydiyyatları üçün qalıb, yeni forma onları çağırmır.
- **Login nömrə ilə:** namizədlər = `verifiedPhone === e164` + `verifiedPhone`-u BOŞ köhnə hesabların `phone`-u (sərbəst
  format, JS-də normallaşdırılıb dəqiq E.164 müqayisə). Seçim **şifrəyə** görədir — profilə başqasının nömrəsini yazmaq
  onun hesabına giriş vermir. CRM telefon hesabının şifrəsi yoxdur (`pending:`) → `noPassword` cavabı, "Şifrəni unutdum".
  Login-də rate limit var (IP 30, identifikator 10 / 15 dəq).
- **Şifrəsiz kodla giriş** (LoginForm → "Şifrəsiz — WhatsApp kodu ilə daxil ol"; şifrəsi olmayan CRM hesabına nömrə+şifrə
  yazanda da ipucu düyməsi oraya aparır): `/api/auth/phone-login/send` kodu (LOGIN) yalnız nömrəyə uyğun MÖVCUD hesab
  varsa göndərir (`pickCodeLoginAccount` = bərpa seçimi, admin istisna — admin yalnız şifrə ilə), cavab həmişə eynidir;
  yeni hesab YARATMIR (qeydiyyat ayrıdır). `/verify` `verifiedPhone` yazır və daxil edir, şifrəyə toxunmur.
- **Qeydiyyat iki mərhələdir və hesab yalnız kod doğru olanda yaranır** — 2-ci mərhələ formanı yenidən göndərir
  (`lib/registration.ts → readRegistration` hər ikisində). Yarımçıq "təsdiqlənməmiş" hesab yaranmır.
  Nömrə tamamlanmış real hesabdadırsa 409 (`phoneOwner`). Nömrəyə CRM telefon hesabı varsa o hesab müştəriyə
  **verilir** (balans/abunəlik itmir, ikinci hesab yaranmır) və e-poçtu `tel.` domeninə keçir.
- **CRM hesabına şifrə təyin olunanda** (qeydiyyat və ya WhatsApp bərpası) e-poçt `@crm.` → `@tel.honsell.invalid` olur
  (`promoteCrmAccount`) — yoxsa `retireUnusedCrmAccounts` onu "istifadə olunmamış CRM hesabı" sayıb bloklaya bilərdi.
  `tel.` hesabları kampaniya auditoriyasına (WhatsApp) düşür, CRM-lər düşmür; e-poçt `*.invalid`-ə heç vaxt getmir.
- **WhatsApp bərpası** kodu yazılan nömrəyə göndərir, hesabı `pickResetAccount` seçir (sübut olunmuş bağ > bağsız köhnə;
  iki real → "ambiguous"), uğurda `verifiedPhone` yazır və **dərhal daxil edir** (`loggedIn: true`).
- **Məcburi nömrə (gate):** `verifiedPhone` yoxdursa (admin istisna) — login cavabı `needsPhoneVerification` →
  `/nomre-tesdiqi?next=`; `app/profile/layout.tsx` yönləndirir; `/api/cart/checkout` 403 `PHONE_UNVERIFIED` (CartView
  yönləndirir). Təsdiqdə nömrə başqa tamamlanmış hesabın **sübut olunmuş** nömrəsidirsə bağlanmır ("bir nömrə = bir hesab").
- ⛔ **Müştəridən nömrə HƏMİŞƏ ölkə kodu ilə istənilir** (2026-12): yalnız `PhoneField` / `CountryCodePicker` ([PhoneCountryField](components/auth/PhoneCountryField.tsx)) + `composePhone` (default +994). Çılpaq `<input type="tel">` yazma. İşlədən yerlər: login, qeydiyyat, şifrə bərpası, `/abunelik` + Abunəliklərim, `/nomre-tesdiqi`, səbətdə "dosta hədiyyə kodu".
- Profil ayarlarında nömrə **kilidlidir** (`/api/profile/me` `phone` qəbul etmir) — dəyişmək `/nomre-tesdiqi?deyis=1`.
- "Yenidən göndər" captcha-sız işləyir yalnız bu IP-dən son 15 dəqiqədə həmin nömrəyə kod getmişsə (`hasRecentOtp`) —
  Turnstile tokeni birdəfəlikdir. Lokal test: `ABUNELIK_OTP_DEV_ECHO=1` (kod log-a: `[otp:SIGNUP] +994… → 123456`).
- `next` yönləndirmələri `safeNextPath` ilə (yalnız saytdaxili yol).

# Profil → Abunəliklərim — CRM abunəlikləri + saytdan yeniləmə (2026-11)

⛔ **Müştəri CRM-ə heç bir formada girmir** — hər şeyi honsell.site-a daxil olub **profildə** görür:
`/profile/abunelikler` — CRM-dəki bütün abunəliklər (Netflix kabineti, Spotify/YouTube Family, Netflix/Spotify
Individual, PS Plus; aktiv + son 45 gün bitmiş), giriş məlumatları və **CRM `/pricing` qiyməti + 3% xidmət haqqı**
ilə yeniləmə — **balansdan** (2026-12) və ya Epoint kartla (2026-11-ə qədər haqqsız idi; plitələrdə CRM qiyməti,
düymələrdə tutulan məbləğ). `/abunelik` artıq YALNIZ giriş səhifəsidir (nömrə + WhatsApp kodu → profil), data göstərmir;
daxil olmuş istifadəçini profilə yönləndirir. Giriş səhifəsində "WhatsApp nömrəsi ilə daxil ol" düyməsi var.

| Qat | Fayl |
| --- | --- |
| İmzalı sayt sessiyası | [lib/sessionToken.ts](lib/sessionToken.ts) (saf) + `setSessionCookie` / `getCurrentUser` ([lib/auth.ts](lib/auth.ts)) |
| Telefonla giriş / nömrə bağlama | [lib/abunelik/login.ts](lib/abunelik/login.ts) → `loginByPhone` |
| Sübut olunmuş nömrə | [lib/abunelik/session.ts](lib/abunelik/session.ts) → `resolveVerifiedPhone` (`User.verifiedPhone`) |
| Telefon (saf) / link tokeni / OTP | [lib/abunelik/](lib/abunelik/) — `phoneFormat.ts`, `token.ts`, `otp.ts`, `charge.ts` |
| UI | [components/abunelik/AbunelikClient.tsx](components/abunelik/AbunelikClient.tsx) (`mode="profile" \| "login"`) |
| CRM klienti + CRM-ə ötürmə | [lib/crmRenewals.ts](lib/crmRenewals.ts) |
| Ödəniş tamamlanması | [lib/crmRenewalCheckout.ts](lib/crmRenewalCheckout.ts) + [lib/epointCheckoutDispatch.ts](lib/epointCheckoutDispatch.ts) |
| API | `app/api/abunelik/{otp/send,otp/verify,subscriptions,renew,auto-renew,cards,renewal-intent}` |
| Yadda saxlanmış kart + kartdan avtomatik uzatma | [lib/savedCards/](lib/savedCards/) (`shared.ts` saf qaydalar + razılıq mətnləri, `server.ts`), [lib/abunelik/cardCharge.ts](lib/abunelik/cardCharge.ts), bildirişlər [autoRenewNotify.ts](lib/abunelik/autoRenewNotify.ts), UI [SavedCards.tsx](components/abunelik/SavedCards.tsx), şərtlər [/avtomatik-odenis-sertleri](app/avtomatik-odenis-sertleri/page.tsx) |
| Balansdan avtomatik uzatma | [lib/abunelik/autoRenew.ts](lib/abunelik/autoRenew.ts) (cron) + [autoRenewShared.ts](lib/abunelik/autoRenewShared.ts) (saf qaydalar) |
| CRM → nəticə | `POST /api/partner/crm-renewals/complete` |
| Admin | `/admin/crm-renewals` (CRM-ə yenidən göndər, Tamamlandı/Uğursuz, Cüzdana qaytar) |
| Test | `npm run test:crmrenewal`; lokal Epoint callback: `scripts/epointSimulateResult.ts` |

- **Sayt sessiyası İMZALIDIR** (`honsell_session = <User.id>.<HMAC>`, açar `SESSION_SECRET`, yoxdursa `DATABASE_URL`-dən
  törədilir). Əvvəl xam `User.id` idi və id-lər açıq API-lərdə görünür (icma postları) — istənilən hesabın (admin
  daxil) adından daxil olmaq olardı. Cookie-ni YALNIZ `setSessionCookie` ilə yaz; xam `cookies().get(...)` ilə oxuma.
- **CRM datası YALNIZ `User.verifiedPhone` ilə çəkilir** (WhatsApp ilə SÜBUT olunmuş nömrə, `phoneVerifiedAt`
  90 gün etibarlı — `VERIFIED_PHONE_TTL_DAYS`). `User.phone` ilə YOX — o, profildən kodsuz dəyişir. Sübut yalnız:
  CRM-in birbaşa giriş linki, `/api/abunelik/otp/*` (WhatsApp kodu, `PhoneOtp`). ⚠️ Qeydiyyat/şifrə kodu
  (`User.otpCode`, `/api/auth/verify-otp`) sübut DEYİL — şifrə bərpası onu e-poçta da göndərə bilir.
  Sübut yoxdursa/köhnədirsə profil kodla təsdiq istəyir (`attach: true` → nömrə öz hesabına bağlanır).
- **Telefonla girişdə hesab `verifiedPhone`-a görə seçilir** (dəqiq E.164), `User.phone`-a görə YOX: kimsə öz
  hesabına başqasının nömrəsini yazıb onun girişini və CRM şifrələrini öz hesabına yönəldə bilərdi. Bağlı hesab
  yoxdursa telefon hesabı açılır; real + telefon hesabı → real. Daxil olmuş istifadəçinin bağlı nömrəsi fərqlidirsə
  sessiya nömrənin öz hesabına keçir (paylaşılan cihaz). Bir neçə real hesab → `/abunelik?giris=coxlu` (şifrə ilə).
- **Kod** yalnız: daxil olmuş istifadəçiyə (profil təsdiqi), nömrəyə bağlı hesab varsa və ya CRM-də abunəlik varsa
  — cavab isə həmişə eynidir (enumeration). Limitlər: 45 san cooldown, nömrəyə gündə 5, IP-dən saatda 3 fərqli nömrə
  + Turnstile. Köhnə ayrıca `honsell_abunelik` telefon cookie-si artıq yazılmır (çıxışda silinir).
- **CRM telefon hesabları** ([lib/crmAccounts.ts](lib/crmAccounts.ts), [lib/crmAccountEmail.ts](lib/crmAccountEmail.ts)):
  CRM hər müştəri üçün `POST /api/partner/crm-accounts` (toplu, ≤200) çağırır, `abunelik-link` də nömrənin hesabını
  təmin edir. Nömrəyə (son 9 rəqəm, `User.phone`) uyğun HƏR HANSI hesab varsa yenisi yaranmır (telefonla girişdə isə
  bağlı hesab yoxdursa yaranır — `createBoundPhoneAccount`). Yeni hesab: ad CRM-dən, `verifiedPhone` = nömrə
  (bağ; `phoneVerifiedAt` boş — data yalnız sahibi daxil olanda), `email = <rəqəmlər>@crm.honsell.invalid`
  (çatdırılmayan placeholder — CRM-də şəxsi e-poçt yoxdur, `User.email` məcburidir), `pending:` şifrə,
  `emailVerified: true`; giriş yalnız telefonla.
  - `lib/resend.ts` placeholder ünvanlara heç nə göndərmir (`resend.emails.send` filtri) — yeni e-poçt yolu da
    eyni klientdən keçməlidir. Kampaniya auditoriyası onları filtrlə seçmir (əllə əlavə etmək olar).
  - Qeydiyyat: telefon yoxlaması placeholder hesabı saymır. Real hesab nömrəni profildə WhatsApp kodu ilə özünə
    bağlayanda həmin nömrənin İSTİFADƏ OLUNMAMIŞ telefon hesabı (əməliyyat/balans yoxdur) bloklanır, nömrəsi və
    bağı silinir (`retireUnusedCrmAccounts`). İstifadə olunmuş telefon hesabı qalır — real hesab üstün tutulur.
  - Placeholder e-poçtu HEÇ VAXT qeydiyyatdan əvvəl dəyişmə (müştərinin hesabını ələ keçirmə yolu olar).
- **Ortaq hesab (SLOT) şifrəsi** kartda həmişə var + `passwordInfo` (CRM): "Şifrə son dəfə dəyişib" və son 3 ayın
  dəyişiklikləri səbəbi ilə (`PasswordHistory`, AbunelikClient). Səbəb mətni CRM-dən hazır gəlir — burada tərcümə etmə.
- **Ödəniş tarixçəsi** kartda (CRM `payments`, son 12): başlıqda "Son ödəniş: tarix · məbləğ", "Giriş məlumatları"nın
  yanında açılan "Ödənişlər (N)" siyahısı (`PaymentHistory`). CRM saytdan edilən yeniləməni haqqsız saxlayır —
  `/api/abunelik/subscriptions` onu `CrmRenewalOrder.chargedAznCents` (kartdan tutulan, 3% daxil) ilə əvəz edir və
  "Saytdan" nişanı qoyur (`applySiteCharges`, [lib/abunelik/paymentHistory.ts](lib/abunelik/paymentHistory.ts)).
  Uyğunlaşma `ref` + dəqiq an ilədir (CRM-ə `paidAt = createdAt` gedir) — `pushCrmRenewalToCrm`-da `paidAt`-ı dəyişmə.
- **Ödəniş** = `Transaction` (`CHECKOUT_PAYMENT`, `metadata.flow = "crm-renewal"`). `/result` və reconcile
  `finalizeEpointCheckoutPayment` dispatcher-indən keçir — yeni axın əlavə edəndə yalnız orada qeyd et.
  Qiymət serverdə CRM-dən alınır (`quoteCrmRenewal`); klientin məbləği (haqqsız CRM qiyməti) yalnız `PRICE_CHANGED`
  yoxlaması üçündür. Kartdan `renewalCharge` = qiymət + 3% (`metadata.renewal.serviceFeeCents`); CRM-ə və
  `CrmRenewalOrder.amountAznCents`-ə haqqsız qiymət, `chargedAznCents`-ə kartdan tutulan gedir. Qiymət+haqq 5 ₼-dan
  azdırsa kartdan 5 ₼, fərq cüzdana (`CRM_RENEWAL_MIN_ROUNDUP`). Referal/cashback yoxdur.
- **Vəziyyət** `CrmRenewalOrder`-dədir (`PENDING → SUCCESS | FAILED`). Kabinet/Family CRM cavabında dərhal
  `SUCCESS`; Individual-lar və PS CRM-in `crm-renewals/complete` callback-i ilə. CRM-ə çatmayan sifariş
  `crmSyncError` daşıyır və "Hamısını CRM-ə yenidən göndər" (`crm-retry`) onu da götürür (idempotent).
- `FAILED` = CRM uzatmadı (məs. slot arada boşaldılıb) → müştəriyə geri ödəniş: "Cüzdana qaytar" CRM qiyməti +
  xidmət haqqını (xidmət verilmədi; haqq ödənişin metadata-sından, köhnələrdə 0; round-up onsuz da cüzdandadır) bir
  dəfə yazır; kart geri ödənişi Epoint kabinetindən. Qaytarma tək yerdədir: `refundCrmRenewalToWallet`
  ([lib/crmRenewalRefund.ts](lib/crmRenewalRefund.ts)).
- **Bağlanan hesabların geri ödənişi → balans** (2026-12-22, sahibin qərarı: pul HƏMİŞƏ sayt balansına): CRM
  "Geri ödənişlər"-də işçi «Balansa qaytar» basanda `POST /api/partner/refund-credits` (`action: credit | reverse`,
  [lib/crmRefundCredit.ts](lib/crmRefundCredit.ts), saf yoxlama `crmRefundCreditRules.ts`, test `npm run test:crmrefund`).
  `CrmRefundCredit.externalRef` (`crm-refund:<CRM abunəlik id>`) üzrə bir dəfə — advisory lock + unikal açar, təkrar sorğu
  ikinci dəfə yazmır; nömrənin hesabı yoxdursa `ensureCrmAccounts` yaradır. Yazma = `walletBalance` + `Transaction` DEPOSIT
  (`metadata.kind: CRM_ACCOUNT_REFUND`). Geri alma yalnız balans çatırsa (şərtli `updateMany`) — müştəri xərcləyibsə 409
  `INSUFFICIENT`, mənfi balans YOX; sonra yenidən yazmaq olar (REVERSED → CREDITED). Müştəri görür: kartda
  [CrmRefundNotice](components/abunelik/CrmRefundNotice.tsx) (CRM `item.refund`: `pending` təxmini / `credited`), kartı
  olmayan (hesab deaktiv) geri ödənişlər Abunəliklərim-in yuxarısında (`refunds` — `/api/abunelik/subscriptions`), Balans
  səhifəsində "Geri ödənişlər" siyahısı. Tarix `fmtAzDate` ilə — `toLocaleDateString("az-AZ")` brauzerdə "M12 22" verir.
- **"Balansdan ödə"** (2026-12): "Uzat" bölməsində iki düymə — balans çatırsa əsas yol balansdır (bank səhifəsi yoxdur,
  5 ₼ minimumu yoxdur), çatmırsa düymə söndürülür + "daha X ₼ lazımdır — balansı artır". Pul bank səhifəsiz dərhal
  tutulduğu üçün **təsdiq addımı** var ("Balansından X ₼ tutulacaq… Təsdiqlə və ödə"). `POST /api/abunelik/renew`
  `payWith: "wallet"` → avtomatik uzatma ilə EYNİ nüvə `chargeWalletForCrmRenewal` ([lib/abunelik/walletRenewal.ts](lib/abunelik/walletRenewal.ts)):
  bir tranzaksiyada `User` sətri `FOR UPDATE` kilidlənir (iki paralel klik / klik + cron növbəyə düşür) → açıq PENDING
  sifariş varsa `OPEN_RENEWAL` → (yalnız cron) son 24 saatda SUCCESS varsa `RECENT_RENEWAL` (cron-un CRM datası
  köhnə ola bilər — müştəri arada özü ödəyibsə ikinci dəfə tutulmasın) → atomik balans tutma → `Transaction` CRM_RENEWAL (metadata `trigger: manual|auto`) +
  `CrmRenewalOrder` WALLET → cavab yolunda `pushCrmRenewalToCrm` (kabinet/Family → dərhal "uzadıldı", Individual/PS →
  "emal olunur", kartdakı kimi izlənir). CRM uzatmasa pul balansa özü qayıdır (`autoRefundWalletOrder`). Ödənişdən
  sonra header balansı `refreshSession()` ([SessionProvider](components/SessionProvider.tsx)) ilə təzələnir.
- **Balans + kart — kartla YALNIZ çatmayan hissə** (2026-12-23, sahibin istəyi; saf hesab [lib/splitPayment.ts](lib/splitPayment.ts)
  `splitTopUp`, test `npm run test:splitpay`, server [lib/splitTopUp.ts](lib/splitTopUp.ts)): balansda pul var, amma çatmırsa
  kart düyməsi "X ₼ kartla ödə + balansdan Y ₼" olur. Kartla çatmayan hissə müştərinin balansına YÜKLƏNİR (adi `DEPOSIT`,
  haqqsız, `metadata.channel: "split"` + `purpose`), sonra ödəniş adi balans yolu ilə tamamlanır (qiymət + 3%) — CRM-ə
  `paymentSource: WALLET` gedir (bank sətri yox, pul yüklənəndə gəlib), qarışıq uçot yoxdur. Kartın 5 ₼ minimumu: çatmayan hissə
  azdırsa 5 ₼ tutulur, artığı balansda qalır (UI yazır). **Abunəlik uzatması** (`/api/abunelik/renew` `payWith: "split"`, qayıdış
  `?odenis=ugurlu&d=<deposit>`) SERVERDƏ tamamlanır: `/result` / admin reconcile deposit SUCCESS-dən sonra `kickDepositPurpose` →
  `runDepositPurpose` (deposit sətri `FOR UPDATE` + `purposeState` — bir dəfə; ödəniş başlayandan sonra başqa yolla uzadılıbsa,
  qiymət dəyişibsə, `OPEN_RENEWAL` / balans çatmırsa uzatmır → pul balansda qalır). Brauzer `GET /api/wallet/topup-status?id=`
  sorğulayır (o da yarımçıq qalmış məqsədi başladır — restart). **Səbət** (`POST /api/cart/split-topup` → `/cart?balans=<id>`)
  brauzerdə tamamlanır: `CartView` deposit SUCCESS olan kimi `checkout("wallet")`-u özü çağırır (səbət localStorage-dadır;
  `checkoutRef` — `checkout` erkən return-lərdən sonra təyin olunur). Alınmasa pul balansda qalır, müştəri balansdan ödəyir.
  Taksit və Apple/Google Pay qismən ödəniş vermir (tam kart yolu kimi qalır).
- **Balansdan avtomatik uzatma** (2026-11, PS Plus-dakı kimi): kartda "Balansdan avtomatik uzat" açarı + müddət →
  `POST /api/abunelik/auto-renew` (yalnız sübut olunmuş nömrənin, CRM-də uzatma seçimi olan abunəliyi; pul tutmur) →
  `CrmAutoRenew` (`userId + ref` unikal). Gündəlik `/api/cron/subscriptions` 4-cü addımı `runCrmAutoRenewals`
  ([lib/abunelik/autoRenew.ts](lib/abunelik/autoRenew.ts)): bitməyə **4 gün** qalmış (CRM-in ilk xatırlatmasından —
  3 gün — əvvəl; balans çatmırsa hər gün, bitəndən sonra da 3 gün) CRM-dən quote → balansdan qiymət + 3% (atomik
  `walletBalance >= məbləğ` şərti ilə) → `Transaction` `CRM_RENEWAL` (metadata `flow: "crm-renewal"`, `gateway: "wallet"`)
  + `CrmRenewalOrder` `paymentSource: "WALLET"` → kartla eyni `pushCrmRenewalToCrm`. CRM-ə `paymentSource` sifarişdən
  gedir (WALLET → CRM bank sətri yazmır: pul balansa yüklənəndə gəlib). Eyni dövr iki dəfə tutulmur (`renewedForEnd`
  claim-i + açıq PENDING sifariş yoxlaması). Hesab bloklanıbsa / nömrə artıq bu hesaba bağlı deyilsə / CRM abunəliyi
  göstərmirsə avtomatik uzatma söndürülür. WALLET sifarişi `FAILED` olanda pul balansa **özü** qayıdır
  (`autoRefundWalletOrder` — sinxron CRM cavabı və `crm-renewals/complete`). Family/NI/PS-in CRM ödəniş tarixçəsi bank
  sətrindən gəlir — balans ödənişi orada yoxdursa `applySiteCharges` "Balansdan" nişanı ilə əlavə edir.
  Açar dəyişəndə (və cron söndürəndə) CRM-ə `pushStoreAutoRenewFlag` gedir — CRM o abunəliyə bitiş sualı göndərmir.
- **Kartdan avtomatik uzatma** (2026-11-30; Epoint-də `recurring-pay` aktivdir). ⛔ **Açarlar env-də DEYİL, admin
  paneldədir** (sahibin qərarı): Admin → CRM yeniləmələri → "Kartla avtomatik uzatma" (`Settings.savedCardsEnabled`,
  default söndürülü; `Settings.savedCardsRecurring` — `recurring-pay` / `execute-pay`), API `/api/admin/saved-cards`,
  oxuma `getSavedCardsConfig()` (30 san. keş). Söndürülübsə UI-da heç nə görünmür, API 404/409, cron kartdan tutmur;
  söndürəndə / açanda kartla açıq avtomatik uzatmalar silinmir, CRM-ə flag göndərilir (söndürülüb → CRM adi
  xəbərdarlıq göndərsin). `CrmAutoRenew.fundingSource` WALLET | CARD. ⛔ **Hüquqi qoruyucular — pozma:** (1) kartı saxlamağa (`SavedCard.consent*`) və HƏR abunəlik üçün
  avtomatik tutmağa (`CrmAutoRenew.consent*` + `approvedChargeCents`) AYRI, əvvəlcədən işarəsiz razılıq; server mətn
  versiyasını və ekranda görünən məbləği yoxlayır; (2) tutmadan əvvəl WhatsApp xəbərdarlığı (bitməyə 7 gün, `noticeForEnd`)
  — xəbərdarlıq getməyibsə və ya 20 saat keçməyibsə TUTULMUR (`cardChargeStep`); (3) CRM qiyməti razılıq məbləğindən
  bahadırsa TUTULMUR (`PRICE_UP`, müştəri yenidən təsdiqləyir); razılıq konkret müddətədir — başqa müddətə keçilmir;
  (4) qəbz + uğursuzluq bildirişi (`alertKey` — dövrdə bir dəfə); (5) qəti rədd (`classifyCardDecline` HARD: kart bitib,
  bloklanıb, 180 "kart sahibi dayandırıb") → kart `DECLINED`, avtomatik uzatmalar söndürülür, təkrar YOX; keçici → gündə
  bir dəfə güzəşt sonuna qədər. Mətni / qaydanı dəyişəndə `*_CONSENT_VERSION` artır və şərtlər səhifəsini yenilə.
  - Kart nömrəsi bizə HEÇ VAXT gəlmir: `POST /api/abunelik/cards` → Epoint `card-registration` (recurring
    "unscheduled", `order_id` = SavedCard.id) → bank səhifəsi → nəticə `/result`-a (Transaction tapılmasa
    `applyCardRegistrationResult`) və ya qayıdışda `get-status-card` (`listUserCards`). Brauzerə `epointCardId` getmir.
  - Tutma kart yeniləməsi ilə EYNİ yoldur: `Transaction` CHECKOUT_PAYMENT (metadata `gateway: "epoint-card"`) PENDING →
    `recurring-pay` (admin rejimi `execute-pay` seçibsə o) → `finalizeEpointCheckoutPayment` → `CrmRenewalOrder`
    paymentSource EPOINT (CRM bank sətri yazır). Callback eyni `order_id` ilə gəlsə dispatcher idempotentdir.
  - **Nəticəsi bilinməyən cavab** (şəbəkə / 5xx) → ödəniş PENDING, `lastPaymentId` dövrü kilidləyir — növbəti cron
    `get-status` ilə həll edir; 48 saatda nəticə yoxdursa FAILED, dövr AÇILMIR (ikiqat tutma olmasın), müştəriyə link.
  - Kart silinəndə / rədd ediləndə (`retireCard`) həmin kartla açıq avtomatik uzatmalar söndürülür + CRM-ə flag false.
  - Lokal: `EPOINT_MOCK=1` — qeydiyyat dərhal aktiv, tutma uğurlu (Epoint-ə getmir). Test: `npm run test:crmrenewal`.
- **Poçtu qoşulmayan Netflix hesabı** (2026-12): CRM hər Netflix otağı üçün `netflixCodes: "auto" | "manual"` göndərir
  (CRM `lib/netflix-codes/delivery.ts`: poçt birbaşa bağlı və ya yığıcı Gmail-ə yönləndirmə işləyir + yığıcı son 15 dəq.
  oxunub + kod worker-i açıq). `"manual"` → kartda və Kömək-in "kod istəyir" həllində `NetflixCodesBox` YOX,
  [NetflixCodeManualNotice](components/abunelik/NetflixCodeManualNotice.tsx): "kod sənin e-poçtuna yox, hesabın poçtuna
  gedir, poçt qoşulmayıb — adminə yaz" + hazır mesaj (`netflixCodeRequestMessage`: otaq, hesab, cihaz). Müştəri boş
  yerə "kod mail-ə gələcək" deyə gözləməsin. Sahə yoxdursa (köhnə CRM) — "auto" kimi (köhnə davranış).
- **Netflix kodu** (Netflix otağı kartında, [NetflixCodesBox](components/abunelik/NetflixCodesBox.tsx)): Netflix-in master
  hesabın poçtuna göndərdiyi kodlar (son 15 dəq.) — `GET /api/abunelik/netflix-codes` → CRM `GET /api/partner/netflix-codes`
  (`verifiedPhone` ilə, yalnız aktiv otaq). Blok açılanda 3 dəq. hər 5 san. sorğulanır. Ortaq hesabda otaqların hamısı eyni
  kodları görür (profil + cihaz yazılır). Link HEÇ VAXT gəlmir — o, Netflix hesabına giriş edilmiş səhifə açır.
- **Kabinet adı** (Netflix otağı, [NetflixProfileName](components/abunelik/NetflixProfileName.tsx), 2026-12): CRM kodu və TV
  (hane) təsdiqini müştəriyə Netflix profil adı ilə bağlayır — müştəri adı Netflix-də dəyişibsə tanınmır. Kartda həmişə
  "adı dəyişmisənsə mütləq burada da düzəlt" + forma → `POST /api/abunelik/profile-name` → CRM `POST
  /api/partner/profile-name` (otaq adını yazır; icazəli simvollar və "başqa otağın adı" yoxlaması CRM-dədir, xəta mətni
  oradan hazır gəlir). CRM `profileName.unknown` göndərirsə (hesabda tanınmayan ad görünüb) xəbərdarlıq güclənir, forma
  həmin adla dolur və 🔔-da `profile_name` bildirişi çıxır — ortaq hesabın BÜTÜN müştərilərinə, kimin olduğunu bilmirik.
- **TV təsdiqi avtomatik olan hesab** (CRM `profileName.tvAuto`, [NetflixTvAutoGuide](components/abunelik/NetflixTvAutoGuide.tsx), 2026-12):
  kartda "TV «Netflix Evi» deyir? Bizə yazmadan özün aç" addımları — CRM-in WhatsApp mesajı (`netflix_household_auto`) ilə eyni.
  Yalnız bu hesablarda "Netflix Evini yenilə" basmaq olar; qalanında Kömək məqaləsi "BASMA" deyir (`netflix-tv-ev-kodu`
  qaralaması yenilənib, amma DB-də artıq yaranmış məqalə dəyişmir — admin `/admin/help-articles`-də düzəltməlidir).
- **"Bitişdə nə edək?"** (Netflix kabineti / Family kartında, `RenewalPlanControl`): Davam edəcəm / Xəbərdarlıq
  istəyirəm / Davam etməyəcəm → `POST /api/abunelik/renewal-intent` → CRM `POST /api/partner/renewal-intent`. CRM-in
  WhatsApp sualı ("1 / 2 / 3", CRM `lib/renewal-question/`) ilə EYNİ nəticə — Kanban niyyəti; "davam edəcəm" deyənə üç
  xəbərdarlıq yox, bitmə günü yalnız ödəniş linki gedir. Seçim yalnız CRM `renewalPlan` göndərəndə görünür (SLOT/FAMILY,
  bitməmiş) və avtomatik uzatma açıq olanda gizlənir. Saytdan seçəndə WhatsApp mesajı getmir.
- **Netflix otaqları saytda uzadılmır** (2026-12-22, CRM açarı — /pricing → Netflix cədvəlinin altı, default
  bağlı; satış yalnız fərdidir): CRM ortaq Netflix otağını `blockedReason: "SALES_CLOSED"` + boş `options` ilə göndərir →
  kartda "Uzat" / ödəniş / avtomatik uzatma yoxdur, `BLOCKED_NOTE.SALES_CLOSED` + `/streaming/netflix` linki görünür,
  `renewalPlan` gəlmir. Avtomatik uzatma (balans / kart) onu `BLOCKED` sayır — pul tutulmur; quote 409 `NOT_RENEWABLE`.
- **WhatsApp birbaşa giriş linki:** CRM yazan hər müştəri üçün 7 gündə bir `POST /api/partner/abunelik-link` ilə link istəyir →
  `/abunelik/giris?t=<token>` (24 saat, `createLinkToken`, `k: "link"`). Route müştərini `loginByPhone` ilə nömrəyə
  bağlı sayt hesabına daxil edir və tokensiz `/profile/abunelikler`-ə yönləndirir (abunəliyi olmayan müştəri — CRM
  `landing: "home"` → `&to=home` → ana səhifə; `to` imzasızdır, yalnız `LANDING_PATHS` siyahısı; CRM ödəniş
  xatırlatması `{odenisLinki}` → `renewRef` → `&uzat=<ref>` → `/profile/abunelikler?uzat=` — həmin abunəliyin kartı
  vurğulanır, `parseRenewRef` [lib/abunelik/renewRef.ts](lib/abunelik/renewRef.ts)). WhatsApp/Facebook önizləmə botları
  giriş etmir (user-agent). Vaxtı keçmiş → `/abunelik?link=kohne`. Ödəniş qayıdışı: `/profile/abunelikler?odenis=…`.
- Funksiya **default açıqdır**; `ABUNELIK_ENABLED=0` söndürür (səhifə "Tezliklə", API 404, CRM linki 409 DISABLED).
  Əvvəl `=1` tələb edirdi, prod-da təyin olunmadığı üçün profil "Tezliklə" göstərir, CRM linkləri getmirdi.
  Link/OTP açarı `ABUNELIK_COOKIE_SECRET`, yoxdursa `DATABASE_URL`-dən törədilir. Lokal: `ABUNELIK_OTP_DEV_ECHO=1`
  (kod log-a), `EPOINT_MOCK=1` (Epoint-ə getmir) — hər ikisi production-da işləmir.

# Profil → Kömək — problem həlli videoları (2026-12)

Məqsəd: müştəri problemi telefonda / TV-də görəndə **bizə yazmadan** saytda həll etsin. `/profile/komek`
([page](app/profile/komek/page.tsx) + [HelpCenterClient](components/help/HelpCenterClient.tsx)):
**abunəlik** (öz abunəlikləri: sayt + CRM; və ya xidmət) → **cihaz** (telefon / TV / kompüter / planşet / PlayStation) →
**"ekranda nə görürsən?"** (ekran görüntüsü + yazı ilə siyahı, kateqoriya qrupları) → **video + addımlar + qısayol** →
**"Problem həll olundu?"** → olmadısa hazır mətnli WhatsApp (`helpSupportMessage`: abunəlik, hesab, cihaz, problem,
"addımları etdim" — şifrə YOX). Üstdə axtarış ("household", "kod istəyir" — diakritika sayılmır) və **Müraciətlərin**.

| Qat | Fayl |
| --- | --- |
| Saf qaydalar (uyğunluq, cihazlar, qruplar, axtarış, YouTube id, URL vəziyyəti, mesaj) | [lib/help/shared.ts](lib/help/shared.ts) — `npm run test:help` |
| Oxuma (keş tag `help-articles`, 10 dəq.) | [lib/help/server.ts](lib/help/server.ts) |
| Hazır qaralamalar (PASSİV yaranır) | [lib/help/defaults.ts](lib/help/defaults.ts) |
| Data | `HelpArticle` (+ `HelpArticleFeedback` — istifadəçi başına "həll oldu/olmadı") |
| Admin | `/admin/help-articles` (Məzmun → Məlumat səhifələri) — API `/api/admin/help-articles` (+ `image-upload`, `video-upload`) |
| Rəy / baxış | `POST /api/help/feedback` |
| Müraciətlər UI | [components/help/supportTickets.tsx](components/help/supportTickets.tsx) |

- **Vəziyyət URL-dədir**: `?ref=&xidmet=&cihaz=&problem=` (`cihaz=hamisi` — "bilmirəm"). Geri düyməsi işləyir; operator
  müştəriyə konkret həllin linkini göndərə bilər (`/profile/komek?problem=<slug>` — admin siyahısında görünür).
  Kartlardan: CRM `?ref=slot:…&xidmet=netflix`, sayt kartı `?ref=site:<id>` (sayt abunəliklərini səhifə özü yükləyir).
- **Uyğunluq**: məqalənin `devices` / `kinds` boşdursa hamısına aiddir; `service = general` (ödəniş, sayt) hər xidmətin
  siyahısının sonunda çıxır. Cihaz addımı yalnız 2+ cihaz varsa göstərilir (`deviceOptions`).
- **Qısayollar** (`action`): `NETFLIX_CODE` — həllin içində `NetflixCodesBox` (seçilmiş otaq, yoxsa bütün aktiv Netflix
  otaqları, `label` ilə); `CREDENTIALS` → `/profile/abunelikler?bax=<ref>` (kart vurğulanır, giriş məlumatları açıq
  gəlir — `parseCardRef`); `RENEW` → `?uzat=<ref>`. `needsSupport` — "bizə yaz" addımların altında dərhal görünür.
- **Video**: admin MP4/WEBM yükləyir (R2 `help/`, 200 MB, `/cdn/` ilə Range/206) və ya YouTube linki yapışdırır. Yükləmədə
  HEVC bloklanır (`detectVideoCodec` — Chrome/Android oynatmır; iPhone-da "Ən uyğun" format) və 1-ci saniyədən poster
  çıxarılır. YouTube iframe yalnız basanda yüklənir (youtube-nocookie).
- **Hazır qaralamalar** öz proseslərimizdən yazılıb (Netflix TV "Netflix Evi" kodu → "Netflix Evini yenilə"-yə BASMA,
  şifrə dəyişib → kartdakı şifrə + səbəb, PIN, Family dəvəti, PS lisenziyaları bərpa, ödəniş keçdi uzanmadı). Admin
  "Hazır qaralamaları əlavə et" ilə PASSİV yaradır (slug-a görə, mövcudlara toxunmur) — video + ekran görüntüsü əlavə
  edib aktiv edir. `screenText` qaralamada yalnız açar sözlərdir — real ekran yazısı ilə əvəz et.
- **Statistika**: admin siyahısında baxış, 👍/👎 və həll faizi (<50% qırmızı) — pis videonu dəyiş.
- **Müraciətlər** (CRM `GET /api/partner/support-tickets?phone=` → `fetchCrmSupportTickets`, `/api/abunelik/subscriptions`
  cavabında `tickets`; CRM köhnədirsə / xəta → boş siyahı, səhifə sınmır): müştərinin biletləri (kod `PRB-…`, növ,
  mərhələ Qəbul olunub / Üzərində işləyirik / Gözləmədə / Həll olundu, təxmini vaxt; həll olunanlar 14 gün) və otağı
  olan hesabdakı AKTİV hesab problemləri (`scope: "ACCOUNT"`, `refs`). Daxili qeyd, kart məlumatı, işçi adı GƏLMİR.
  CRM slot `problem` işarəsi (`hasProblem`) də Kömək-də və kartda göstərilir — mətn CRM `streaming_slot_problem` ilə eynidir.

# Bildirişlər — header 🔔 (2026-11-30)

Daxil olmuş istifadəçiyə header-də zəng ([NotificationBell](components/notifications/NotificationBell.tsx)): **Netflix kodları**
(canlı, kopyalanır, geri sayım), abunəlik **bitir** (≤3 gün) / **bitdi** (son 7 gün), ortaq hesabın **şifrəsi dəyişdi**
(səbəb ilə), saytdan **yeniləmə uzadıldı / uzadılmadı**, saytdan alınan abunəliyin (PS Plus…) bitməsi.

- **Ayrıca bildiriş cədvəli YOXDUR** — siyahı hər sorğuda mövcud datadan qurulur: [lib/notifications/shared.ts](lib/notifications/shared.ts)
  (saf, `npm run test:notifications`) + [server.ts](lib/notifications/server.ts) (CRM `customer-subscriptions` 3 dəq.,
  `netflix-codes` 10 san. proses keşi; CRM xətası paneli sındırmır). Oxunmamış = `at > User.notificationsReadAt`; panel
  açılanda `POST /api/notifications/read`. Id-lər sabitdir (`exp:<ref>:<endDate>`, `nfx:<id>`…) — yeni bildiriş növü
  əlavə edəndə də sabit id + sabit `at` ver, yoxsa hər sorğuda "yeni" görünər.
- CRM datası yalnız `verifiedPhone` (təzə) ilə — təsdiq yoxdursa tək "Nömrəni təsdiqlə" bildirişi (oxunmamışa sayılmır).
- Sorğu yalnız görünən tabda: panel açıqkən 5 san., aktiv Netflix otağı olana 15 san., qalanına 60 san. Yeni Netflix
  kodu gələndə brauzer icazə veribsə sistem bildirişi (`Notification` API — tab açıq olmalıdır; Web Push qurulmayıb).
- Link müştəriyə getmir, yalnız kod (CRM qaydası). Bildiriş linkləri `/profile/abunelikler?uzat=<ref>` — kart vurğulanır.

# PS Store skreypi — concept ↔ SKU (ƏN VACİB TƏLƏ)

PS Store iki fərqli obyekt qaytarır və skreyperin **hər iki mənbəyi** var:

| Mənbə | Nə qaytarır | id forması |
| --- | --- | --- |
| Kateqoriya hub-ları (`/category/<uuid>/<n>`) | **concept** (oyunun özü) | sırf rəqəm — `230079` |
| Axtarış (`/search/<q>`) | **SKU** (satıla bilən sürüm) | `EP9000-PPSA15508_00-…` |

Uzun müddət hər ikisi eyni `Game` cədvəlinə eyni cür yazılırdı. Dörd nəticə:

1. **`/tr-tr/product/<rəqəm>` 302 ilə ana səhifəyə atır** — concept yalnız
   `/tr-tr/concept/<id>`-dədir. Ölü link həm məhsul səhifəsində, həm də admin
   sifariş panelində (fulfiller-in açdığı link) görünürdü.
2. **`platform` NULL qalır** — `resolvePlatform` CUSA/PPSA koduna baxır.
   Vitrində PS4/PS5 çipi olmayan kart = concept sətridir (ayırd edici əlamət).
3. **Eyni oyun iki kart** — concept sətri + seed-dən gələn SKU sətri.
4. **Ad concept-in, qiymət default SKU-nun.** `Concept:230079` adı
   "The Last of Us™ Part II", `defaultProduct`-u isə Part II **Remastered** →
   vitrində mövcud olmayan "Part II −40%" məhsulu görünürdü. Eyni hal:
   concept "Call of Duty®" ⇒ SKU "Call of Duty®: Modern Warfare® 4".

## Həll

`Phase 2.4` ([app/api/scrape-ps-store/route.ts](app/api/scrape-ps-store/route.ts))
upsert-dən **əvvəl** hər concept-i öz SKU-suna çevirir. Qiymət/media concept qrid
sətrindən onsuz da doğrudur (concept-in qiyməti = default SKU-nun qiyməti) —
yalnız `productId`, **ad**, `platform` və `productUrl` dəyişir.

| Qat | Fayl |
| --- | --- |
| Saf parser + link qurucu | [lib/psStoreConcept.ts](lib/psStoreConcept.ts) + [scripts/psStoreConcept.test.ts](scripts/psStoreConcept.test.ts) |
| Skreyp fazası | `Phase 2.4` — [app/api/scrape-ps-store/route.ts](app/api/scrape-ps-store/route.ts) |
| Köhnə sətirlərin təmizlənməsi | [scripts/resolveConceptGames.ts](scripts/resolveConceptGames.ts) — `npm run fix:concepts` |
| Keş cədvəli | `PsStoreConcept` ([prisma/schema.prisma](prisma/schema.prisma)) |

⚠️ **`PsStoreConcept.productTitle` mütləqdir.** Yalnız `productId` keşlənsə
ikinci run-da SKU keşdən gələr, ad isə yenidən concept qridindən götürülərdi —
yəni keşin özü hətanı geri gətirərdi.

⚠️ **Faza discount-end fazasından ƏVVƏL olmalıdır** — o faza `/product/<id>`
açır və concept id-si ilə həmişə 302 alırdı (endirim bitmə tarixi heç vaxt
yazılmırdı). Eyni səbəbdən Phase 3.6 stale-refresh də concept sətirlərini
həmişə `refreshFailures`-a yazıb boş sorğu yandırırdı.

⚠️ **Çevirmə uğursuz olsa sətir OLDUĞU KİMİ qalır** — kataloqdan oyun düşməsin.
`productUrl` isə o halda da `/concept/` ilə qurulur (`psStoreProductUrl`).

⚠️ **Köhnə sətirləri SİLMƏ.** `Favorite`, `GamePriceWatch`, `LootBoxItem`,
`GameBundleItem`, `CollectionGame`, `GameReview` cascade ilə uçar,
`Transaction.gameId` isə köhnə sifarişlərdə NULL-a düşər. `fix:concepts`
dublikatı `isActive: false` edir və favorit/qiymət-izləmə sətirlərini əsl SKU
sətrinə **köçürür**; SKU kataloqda yoxdursa concept sətrinin özünü yeniləyir
(`Game.id` dəyişmir → bütün əlaqələr yerində qalır).

⚠️ Dəyişəndə **`npm run test:concept`** işlət. `npm run fix:concepts -- --dry-run`
heç nə yazmır, yalnız hesabat verir.

## Kataloq örtüyü — hub səhifə limiti

`maxPages` default-u **25**-dir və admin paneli parametr göndərmir. Səhifə
ölçüsü artıq 24 deyil, **250** (`CATEGORY_PAGE_SIZE`), yəni hub başına 6250
sətir taranır. Real hub ölçüləri: PS5 6793, PS4 9524, AllDeals 4623,
ReadySetPlay 4436, yeni oyunlar 147, PS5 Pro 281 — PS4 istisna hamısı tam
gəlir (PS4 üçün `?pages=40`).

⚠️ Səhifələmə **`pageInfo.isLast` ilə** dayanır, "bu səhifədə yeni sətir yoxdur"
ilə YOX — hub-lar üst-üstə düşür (iki endirim hub-ının ilk səhifələri eynidir)
və köhnə `pageAdded === 0` şərti hub-ı erkən kəsirdi.

API `?pages=` və `?seeds=` qəbul edir — dar bir scrape kataloqu bozmur, çünki
toxunulmayan sətirlər deaktiv edilmir.

# PS Store listinq mənbəyi — HTML DEYİL, GraphQL

**2026-08:** mağaza listinq səhifələrini (`/tr-tr/category/<uuid>/<n>`,
`/tr-tr/search/<q>`) tam client-side yükləməyə keçdi. HTML hələ gəlir,
`__NEXT_DATA__` hələ var, amma içində yalnız naviqasiya olur
(`pageProps.batarangs = {}`). Skreyper 200 OK alırdı, parse keçirdi və
**0 məhsul** çıxırdı → admin paneldəki
*"No products extracted. The PS Store markup may have changed."*

⚠️ Bu, User-Agent/başlıq məsələsi DEYİL — brauzerin tam başlıq dəsti ilə də
cavab boşdur. HTML-ə qayıtmağa çalışma.

⚠️ **Yalnız listinq qatı dəyişdi.** `/tr-tr/product/<sku>` hələ də batarang-ları,
`/tr-tr/concept/<id>` hələ də apolloState-i SSR edir — yəni
[lib/psStoreOffer.ts](lib/psStoreOffer.ts) (endirim bitmə tarixi),
[lib/psStoreConcept.ts](lib/psStoreConcept.ts) və
[lib/psStoreMetadata.ts](lib/psStoreMetadata.ts) toxunulmadı.

| Qat | Fayl |
| --- | --- |
| API client + sətir çıxarışı | [lib/psStoreListing.ts](lib/psStoreListing.ts) |
| Testlər (real fixture) | [scripts/psStoreListing.test.ts](scripts/psStoreListing.test.ts) — `npm run test:listing` |

Endpoint `https://web.np.playstation.com/api/graphql/v1/op`, GET, **cookie/auth
tələb etmir**. `x-psn-store-locale-override: tr-TR` başlığı bölgəni təyin edir.
Ölçülmüş limitlər: kateqoriya `size` 1000-ə qədər (biz 250 işlədirik), axtarış
**50**-də dayanır (100 → validation error).

## ⚠️ Persisted query hash (ƏN VACİB TƏLƏ)

Endpoint yalnız whitelist-dəki sorğuları qəbul edir — sorğu mətnini göndərmək
olmur (`{"message":"Query not whitelisted"}`), yalnız
`extensions.persistedQuery.sha256Hash`. Mağaza sorğuya bir sahə əlavə etsə hash
dəyişir və **bizim bütün listinq sorğuları 400 verir**.

Hash-i bundle-dan hesablamağa **çalışma** — apollo-nun `sortAST` + `print` +
`__typename` transformasiyasının bütün variantları sınandı, heç biri tutmadı.
İşləyən yol brauzerin öz sorğusunu tutmaqdır:

```
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
  --user-data-dir=/tmp/psprof --log-net-log=/tmp/net.json \
  --net-log-capture-mode=IncludeSensitive --virtual-time-budget=20000 \
  --dump-dom "https://store.playstation.com/tr-tr/category/<uuid>/1" >/dev/null
grep -o 'operationName=[A-Za-z]*[^"]*sha256Hash[^"]*' /tmp/net.json
```

`categoryGridRetrieve` və `getSearchResults` sətirlərindəki hash götürülür.
Deploy gözləməmək üçün hər ikisi env ilə override oluna bilir:
`PS_STORE_GQL_CATEGORY_HASH`, `PS_STORE_GQL_SEARCH_HASH`.

Sıfır məhsul halında xəta mətni **iki yerə ayrılır** — API sorğuları uğursuz
olubsa mesaj birbaşa hash-i göstərir, yoxsa köhnə "markup" mətni yanıldırdı.

# Oyun axtarışı (navbar modalı + kataloq)

Navbar modalı və `/oyunlar` kataloqu **eyni** axtarış mühərrikini işlədir.
Əvvəl hər ikisi `title ILIKE '%q%'` idi və real kataloqda (8.5K aktiv PS sətri)
aşağıdakıların HAMISI **0 nəticə** verirdi:

```
"gta 5"               → Grand Theft Auto V        (abbreviatura + rum rəqəmi)
"spiderman"           → Marvel's Spider-Man       (defis/apostrof)
"god of war ragnarok" → God of War Ragnarök       (diakritik)
"fifa"                → EA SPORTS FC 26           (seriya adı dəyişib)
```

## Fayl xəritəsi

| Qat | Fayl |
| --- | --- |
| Sorğu normallaşdırması (saf) | [lib/gameSearchTerms.ts](lib/gameSearchTerms.ts) + [scripts/gameSearch.test.ts](scripts/gameSearch.test.ts) |
| SQL fraqmentləri | [lib/gameSearchSql.ts](lib/gameSearchSql.ts) |
| Navbar API | [app/api/search/route.ts](app/api/search/route.ts) |
| Navbar UI | [components/NavSearch.tsx](components/NavSearch.tsx) |
| Kataloq API (fuzzy budaq) | [app/api/games/route.ts](app/api/games/route.ts) |

## Necə işləyir

Sorğu `slugifyText` ilə normallaşdırılır, sonra **söz qruplarına** bölünür; hər
qrupun içi OR (variantlar), qruplar arası AND-dir. Variantlar: abbreviatura
açılışı (`gta` → `grand theft auto`, `fifa` → `ea sports fc`), rum⇄ərəb rəqəmi
(`5` ⇄ `v`), hərf/rəqəm ayrılması (`gta5` → `gta` + `5`).

Başlıq SQL-də **eyni qaydada** normallaşdırılır (LATERAL-da bir dəfə):
`gn.n` = boşluqla əhatələnmiş normal forma, `gs.s` = boşluqsuz forma.
`gs.s` defis/apostrof fərqlərini udur (`spiderman` → `marvelsspiderman2`).

- **Stopword-lar** (`ps5`, `oyun`, `ucuz`…) atılır — "spiderman 2 ps5" əvvəl
  boş nəticə verirdi. ⚠️ Süzgəc hərf/rəqəm ayrılmasından **ƏVVƏL** işləməlidir,
  yoxsa `ps5` → `ps` + `5` qalır və `5` başlıqda tələb olunur.
- **4+ sözlü sorğuda bir söz buraxılır** (`required = n - 1`), 3 və azında
  hamısı tələb olunur — "of"/"war" kimi sözlər tək başına kataloqu qaytarardı.
- Typo toleransı `similarity(title, phrase) >= 0.15` (pg_trgm) ilə OR olunur.

**Sıralama sırası vacibdir:** tam söz uyğunluğu → ifadə uyğunluğu → uyğun söz
sayı → similarity. Tam söz birinci olmasa `cod` sorğusu **"Code Blue"**-nu
Call of Duty-dən yuxarı qaldırır (prefiks uyğunluğu aldadıcıdır).

⚠️ Dəyişəndə **`npm run test:gamesearch`** işlət — SQL-in JS referansı
(`titleMatchesTerms`) həmin fayldadır və **birlikdə yenilənməlidir**, yoxsa
test yaşıl qalıb istifadəçi boş nəticə görər.

⚠️ Normallaşdırma ifadəsi **indekslənmir** (`regexp_replace` sətir-sətir).
Kataloq sorğusu onsuz da `similarity()` səbəbindən seq scan idi, ona görə
əlavə yük kiçikdir — amma yeni çağırış yeri əlavə edəndə bunu nəzərə al.

## Modal davranışı

- Oyunlar **12-lik səhifələrlə** gəlir; "Daha çox oyun göstər" eyni sorğunu
  `&offset=` ilə təkrarlayır (`take: PAGE+1` → COUNT sorğusu yoxdur).
  `offset > 0` olanda servis/streaming budaqları **ümumiyyətlə sorğulanmır**.
- Sıralamada tam oyunlar DLC/valyutadan öndədir (`productType = 'GAME'`) —
  "fifa 26" yazan istifadəçi əvvəlcə oyunu görməlidir, "FC Points 500"-ü yox.
- "Kataloqda filtrlərlə axtar" keçidi `/oyunlar?q=`-ə aparır. `GameBrowser`
  `initialQuery` alır və **sessionStorage restore-u atlanır** — köhnə filtrlər
  yeni sorğunu boşaltmasın.

# Film/serial kataloqu — çoxdilli adlar və IMDb reytinqi

Streaming kataloqundakı (`StreamingTitle`) başlıqlar **türkcə, rusca, ingiliscə və
orijinal dildə** adlarını daşıyır və **həqiqi IMDb xalı** ilə göstərilir. Mənbə
IMDb-nin rəsmi datasetləridir (`datasets.imdbws.com`) — pulsuz, açar tələb etmir,
sorğu limiti yoxdur.

## Fayl xəritəsi

| Qat | Fayl |
| --- | --- |
| TSV parse + ad seçimi (saf) | [lib/imdbDatasets.ts](lib/imdbDatasets.ts) + [scripts/imdbDatasets.test.ts](scripts/imdbDatasets.test.ts) |
| İdxal runner-i | [scripts/importImdbData.ts](scripts/importImdbData.ts) — `npm run import:imdb` |
| Kataloq loader-i + keş | [lib/streamingCatalog.ts](lib/streamingCatalog.ts) (`loadCatalogEntries`), aşağıda "Kataloq — server tərəfli səhifələmə" |
| Kart + reytinq seçimi | [components/ScrapedTitleCard.tsx](components/ScrapedTitleCard.tsx) |
| Kataloq filtri/sıralaması | [app/streaming/(scraped)/ScrapedCatalogClient.tsx](app/streaming/(scraped)/ScrapedCatalogClient.tsx) |

## Data modeli

- **`StreamingTitleName`** — `@@id([titleId, lang, name])`, `isOriginal`, `source`
  (`IMDB_AKAS` | `TMDB` | `MANUAL`). Ayrıca cədvəldir, `titleTr/titleRu` sütunları
  DEYİL: yeni dil əlavə etmək miqrasiya tələb etməsin və bir dildə birdən çox
  variant saxlana bilsin.
- **`StreamingTitle.imdbRating` / `imdbVotes`** — `title.ratings.tsv.gz`-dən.

⚠️ **`imdbRating` ilə `tmdbRating` eyni şey DEYİL.** İkincisi TMDB istifadəçilərinin
səsidir; rəqəmlər yaxın olsa da fərqli metrikdir. Vitrin IMDb-ni üstün tutur,
yoxdursa TMDB-yə düşür (`displayRating()`) — **cəmlənmir/ortalanmır**, çünki
qarışdırılmış rəqəm heç bir mənbəni təmsil etmir və istifadəçi IMDb-də yoxlayanda
başqa rəqəm görər.

## Ad seçimi (`pickNames`) — ən səhvə meyilli hissə

Bir başlığın `title.akas.tsv.gz`-də **40-a qədər** sətri olur. Hər hədəf dil üçün
`scoreAka()` ən yaxşısını seçir:

| Siqnal | Bal |
| --- | --- |
| `types` = `imdbDisplay` | **+100** |
| `language` xanası dolu | +30 |
| `types` ∈ {working, alternative, festival, video, dvd, tv} | −200 |
| `attributes` dolu ("short title" və s.) | −60 |

⚠️ **`imdbDisplay` açıq `language` xanasından AĞIR olmalıdır.** Əvvəlcə tərsi idi və
LOTR-də ingiliscə ad kimi *"The Fellowship of the Ring"* (region=XWW, "short title")
seçilirdi — tam ad isə region=US sətrində, `language` boş halda dururdu. Yəni dil
xanasının doldurulması keyfiyyət göstəricisi deyil.

⚠️ **Hədəf olmayan dil region-a görə XİLAS EDİLMİR.** `language=de` + `region=US`
sətri "en" sayılmır — almanca ad ingiliscə kimi göstərilərdi. Region→dil map-i
(`REGION_TO_LANG`) qəsdən dardır: `CA` (Kanada) iki dilli olduğu üçün YOXDUR.

⚠️ Bərabər balda IMDb-nin öz `ordering` sırası həll edir — **determinizm** üçün,
yoxsa hər idxalda DB-dəki ad dəyişər.

⚠️ Orijinal sətrin dili çox vaxt boşdur. Sıra: sətrin öz `language` → region map →
`StreamingTitle.originalLanguage` (TMDB) → ISO 639-2 **`"und"`**. Uydurma kod yazma.

⚠️ **Orijinal dil kodunun YEGANƏ mənbəyi TMDB-dir** — IMDb datasetlərində belə sütun
yoxdur. `tmdbEnrich.ts` onu `/find` cavabından götürüb `ScrapedTitle.originalLanguage`
ilə daşıyır, `persist.ts` isə boş olan sətirlərə backfill edir. Bu zəncir qırılsa ad
DB-yə düzgün yazılır, amma **hamısı `und` etiketi ilə** — ilk dry-run-da məhz belə
olmuşdu (1778 başlığın 1778-i `und`), çünki scrape yolu həmin sahəni götürmürdü.

⚠️ Məntiqi dəyişəndə **`npm run test:imdb`** işlət.

## Real örtük (2026-08, 1826 IMDb ID-li başlıq)

| Data | Örtük |
| --- | --- |
| IMDb reytinqi | 1755 (96%) |
| Orijinal ad | 1778 (97%) |
| İngiliscə ad | 1651 (90%) |
| Rusca ad | 783 (43%) |
| **Türkcə ad** | **474 (26%)** |

⚠️ **Türkcə örtük aşağıdır və bu, kodun qüsuru deyil** — IMDb `title.akas` Prime-ın
Avropa kataloqundakı əksər başlıq üçün türkcə ad daşımır. Artırmaq lazımdırsa yol
TMDB `/translations`-dır (icma tərcümələri IMDb-dən zəngindir); o, başlıq başına bir
HTTP sorğu tələb edir, ona görə yalnız `tr`/`ru` adı ÇATIŞMAYAN başlıqlar üçün
işlədilməlidir. Bu hələ qurulmayıb.

## İdxal

```
npm run import:imdb                # reytinq + adlar
npm run import:imdb -- --dry-run   # DB-yə yazmadan statistika
npm run import:imdb -- --skip-akas # yalnız reytinqlər (~7MB, 10 saniyə)
```

⚠️ **Fayllar TAM oxunmur.** `title.akas.tsv.gz` açılmış halda ~2GB-dır; `readFile`
ilə oxumaq 4GB serverdə prosesi öldürər. Skript gunzip + readline ilə sətir-sətir
axıdır və yaddaşda **yalnız bizim IMDb ID-lərimizə** aid sətirləri saxlayır.

⚠️ Hər sətri parse etmə — əvvəlcə `line.indexOf("\t")` ilə ilk xananı yoxla.
Sətirlərin %99.9-u bizə aid deyil.

`IMDB_DATASET_DIR` təyin olunsa fayllar ora endirilir və təkrar işə salmada şəbəkəyə
çıxılmır. Yarımçıq endirmə `.part` adı ilə yazılır — kəsilmiş fayl "keş" kimi qalmasın.

İdxal köhnə `source="IMDB_AKAS"` sətirlərini silib yenidən yazır; **`MANUAL`/`TMDB`
mənbəli adlara toxunmur** (admin əl düzəlişi idxalla silinməməlidir).

`/streaming/katalog` `force-dynamic`-dir (2026-12) — build vaxtı DB-yə getmir; yeni sütunu sorğulayan
miqrasiya tətbiq olunmayıbsa səhifə runtime-da sınır. `deploy.yml` onsuz da `prisma migrate deploy`-u
build-dən əvvəl işlədir.

## Vitrin

- **Axtarış** `searchText` üzərində işləyir — `buildSearchText()` bütün dil
  variantlarını kiçik hərfli tək sətirdə birləşdirir, server indeksi bir `includes()` ilə yoxlayır.
  `searchText` brauzerə GETMİR (kart tipində yoxdur).
- **Toolbar dizaynı (2026-12)** [ScrapedCatalogClient](app/streaming/(scraped)/ScrapedCatalogClient.tsx) oyun kataloqu
  (`GameBrowser`) dilindədir: axtarış + sıralama + "Filtrlər" bir sətirdə (telefonda ikon), altında növ və
  "Türkcə dublaj/altyazı" sürətli çipləri, panel = platforma + dil çipləri, aktiv filtrlər silinə bilən çip.
  Açıq/tünd tema `dark:` ilə — sabit `#hex` tünd fon YAZMA (açıq temada oxunmaz blok olurdu).
  ⚠️ Toolbar `relative z-20`-dir — yoxsa sıralama menyusu kartların (nişanları z-index-li) ARXASINDA açılır.
  ⚠️ Default sıralama `popularity-desc`-dir və filtr SAYILMIR (köhnə kod `year-desc` ilə müqayisə edirdi →
  heç nə seçilməmiş "Filtrlər 1" + "Sıfırla" görünürdü). Platforma filtri kataloqda 2+ platforma olanda görünür.
  Çip sayı = "bunu seçsən neçə nəticə" (öz qrupundan başqa bütün filtrlər nəzərə alınır).
- **Scroll donması (2026-12, ölçülüb):** kartda ~9 `backdrop-blur-md` var idi (platforma/növ nişanı, ⓘ, 6 dil
  nişanı) → 60 kartda **542 blur qatı** + 60 `drop-shadow` filtri. Hamısı çıxarılıb (nişanların öz fonu var,
  kartın altı 94% qara qradientdir). Başlıq kölgəsi `text-shadow`-dur. Posterlər `srcset` ilə
  ([lib/streamingPoster.ts](lib/streamingPoster.ts)): telefonda `w342` (`sizes` qəsdən "114px" — DPR 3-də də),
  lg+ `w500`; ⚠️ `w780`-i srcset-ə ƏLAVƏ ETMƏ (retina onu seçir, 60 kartda 1.5 → 5.5 MB oldu). Telefonda şəkil
  yükü 3.5 → 1.9 MB. Şəbəkə `li`-ləri `content-visibility: auto` (ekrandan uzaq kart çəkilmir). Telefon kartında
  dil nişanları 91px-ə sığmalıdır (`LanguageSlots` sm: min-w 1.6rem, ara 3px) — yoxsa sütun kimi düzülür.
- **Sıralama** xam reytinqlə DEYİL, `ratingRankScore()` çəkili balı ilə (IMDb
  Top-250 formulu). Xam reytinq işlətsək 8 səsli "10.0" başlıqlar siyahının başını
  tutur — kataloqda belələri çoxdur.

# Kataloq — server tərəfli səhifələmə (2026-12)

Netflix ilə kataloq ~10 000 başlıqdır — əvvəl `/streaming/katalog` HAMISINI brauzerə göndərirdi (4.7 MB HTML,
`take: 8000` ~2000-ni kəsirdi). İndi axtarış/filtr/sıralama/çip sayları SERVERDƏDİR, brauzer 60-lıq səhifə alır.

| Qat | Fayl |
| --- | --- |
| Tiplər + URL parametrləri (client-safe) | [lib/streamingCatalogShared.ts](lib/streamingCatalogShared.ts) |
| Mühərrik (saf: bit maskaları, əvvəlcədən sıralanmış sıralar) | [lib/streamingCatalogIndex.ts](lib/streamingCatalogIndex.ts) |
| Proses yaddaşı keşi + `invalidateStreamingCatalog()` (prisma-sız) | [lib/streamingCatalogCache.ts](lib/streamingCatalogCache.ts) |
| DB yükləyicisi + `getStreamingCatalogPage` | [lib/streamingCatalog.ts](lib/streamingCatalog.ts) |
| API | `GET /api/streaming/catalog?q=&kind=&platform=NETFLIX,PRIME&lang=tr-dub&sort=&offset=` |
| Reytinq (saf, server də işlədir) | [lib/streamingRating.ts](lib/streamingRating.ts) |
| Test (köhnə client alqoritmi ilə 400 təsadüfi müqayisə) | `npm run test:catalog` |

- **Bütün kataloq proses yaddaşındadır** (`globalThis`, ~10k başlıq ~1 s-də yüklənir, sorğu ~20 ms). 10 dəq TTL,
  köhnəsi dərhal qaytarılır, yenisi fonda (stale-while-revalidate). `runStreamingScrape` və `revalidateStreaming()`
  (admin başlıq dəyişikliyi, HBO proyeksiyası) `invalidateStreamingCatalog()` çağırır. Ayrı prosesdəki skript
  (`scrape:prime`, `import:imdb`) indeksi sıfırlaya bilmir — sayt 10 dəqiqəyə özü yeniləyir.
- **URL = API parametrləri** (`parseCatalogParams` / `catalogSearchParams`, default-lar yazılmır). Client filtr
  dəyişəndə `history.replaceState` edir — kataloqa aid olmayan parametrlər (`utm_*`) QALIR (`CATALOG_URL_KEYS`).
  Paylaşılan link server-də eyni nəticə ilə render olunur. Axtarış 250 ms gecikmə ilə gedir.
- ⚠️ Server kodu "use client" faylından **funksiya** import edə bilməz (client reference gəlir) — `displayRating` /
  `ratingRankScore` buna görə `lib/streamingRating.ts`-ə köçüb, `ScrapedTitleCard` yenidən export edir.
- ⚠️ Mühərrikdə sorğu vaxtı sıralama YOXDUR — 5 sıralama indekslənəndə bir dəfə hesablanır (11k başlıqda
  `localeCompare` yüz millisaniyələr çəkərdi). Yeni sıralama = `CATALOG_SORTS` + `orders`-ə sətir.
- Ölçü (lokal, 10 026 başlıq): səhifə HTML 4.75 MB → ~0.4 MB (dev), filtr sorğusu ~27 KB; telefonda (CPU 4×)
  uzun tapşırıq 5 → 1, bloklanma 430 → 260 ms.

# Prime Video + Netflix AZ kataloqu — avtomatik gündəlik sinxron (2026-12)

Mənbə JustWatch (AZ, package `prv` / `nfx`, yalnız `FLATRATE`) → TMDB → `ContentAvailability(platform=PRIME|NETFLIX,
country=AZ)` → `/streaming/katalog`. Brauzer/giriş tələb etmir, prod serverdə özü işləyir.

```
GET /api/cron/streaming          # gündəlik (crontab), ~80 s: Prime + Netflix, yalnız yeni başlıqlar TMDB-yə
GET /api/cron/streaming?full=1   # həftəlik, ~10 dəq: bütün TMDB reytinq/populyarlıq təzələnir
npm run scrape:prime [-- --full] # eyni iş lokal (DATABASE_URL hara baxırsa ora yazır!)
npm run test:justwatch
```

Serverin crontab-ı (digər cron-lar kimi, `Authorization: Bearer $CRON_SECRET`):
```
30 3 * * * curl -fsS -m 30 -H "Authorization: Bearer $CRON_SECRET" https://honsell.site/api/cron/streaming
30 4 * * 0 curl -fsS -m 30 -H "Authorization: Bearer $CRON_SECRET" "https://honsell.site/api/cron/streaming?full=1"
```
Route **dərhal 202** qaytarır, iş fonda gedir (nginx/Cloudflare uzun sorğunu kəsir). Nəticə `ScrapeRun`-a
yazılır (admin → Streaming → Scrape) və konsola `[cron/streaming] …` sətri düşür. Son 30 dəqiqədə
`RUNNING` run varsa 409 qaytarır.

| Ölçü (2026-12, AZ) | Köhnə | İndi |
| --- | --- | --- |
| Başlıq | 1960 (215 itirdi) | **2175** (1224 film + 951 serial) |
| İlk/tam run | ~13+ dəq (TMDB ardıcıl) | ~100 s (TMDB 8 paralel) |
| Gündəlik run | — (cron yox idi) | **~12 s** (23 JustWatch + ~170 TMDB sorğu) |
| Netflix | 0 (uNoGS çağırılmırdı) | **7912** (4524 film + 3392 serial-ın) — Prime + Netflix gündəlik **~80 s** |

⚠️ **JustWatch `popularTitles` ~2000 nəticədə kəsilir.** `totalCount` düzgün rəqəmi deyir, amma
`hasNextPage` 2000-dən sonra `false` olur — film+serial bir sorğuda çəkiləndə ən az populyar 215
başlıq SAKİTCƏ itirdi. İndi [justwatch.ts](lib/scrapers/justwatch.ts) `collectJustWatchCatalog()`
film/serialı ayrı kovada çəkir, kova yenə kəsilsə il aralığını ikiyə bölür (bölünməmiş sorğunun
nəticəsi də qalır — ili olmayan başlıqlar yalnız orada görünür). Kataloq böyüsə də özü uyğunlaşır.

⚠️ **Tavana çatan son səhifədə JustWatch `totalCount: 0` qaytarır.** Kod səhifələr arasında ƏN BÖYÜK
`totalCount`-u saxlayır — əvvəl sonuncunu götürürdü və Netflix-də il bölgüsü heç işə düşmürdü (7916-nın 3800-ü).
İl kovası ilk səhifədə 1800-dən böyük görünsə səhifələnmədən dərhal bölünür (Netflix 287 → 137 sorğu).

**Netflix (2026-12, cron-dadır):** [netflixJustWatch.ts](lib/scrapers/netflixJustWatch.ts) — eyni JustWatch boru
xətti (package `nfx`). İlk run (~8k yeni başlıq TMDB-yə) gündəlik rejimdə də ~6–7 dəq çəkir, sonra ~80 s.
Köhnə uNoGS ([netflix.ts](lib/scrapers/netflix.ts), RapidAPI) saxlanılıb, çağırılmır. Admin "Scrape" düyməsi və
`POST /api/scrape` (default `NETFLIX, PRIME`) da bu yolu işlədir.

**HBO Max JustWatch-da AZ üçün YOXDUR** (AZ package siyahısında yoxdur, `max`/`hbm` = 0) — HBO yalnız Mac
kollektoru ilə gəlir (aşağıda "HBO Max kollektoru").

```
npm run scrape:prime -- --netflix   # yalnız Netflix
npm run scrape:prime -- --all       # Prime + Netflix
```

⚠️ **Silmə qoruması** ([persist.ts](lib/scrapers/persist.ts)): səhifə xətası (`ScraperResult.incomplete`)
və ya əvvəlki aktiv sayın yarısından az nəticə gələndə "yoxa çıxanlar" `isAvailable=false` EDİLMİR —
yoxsa JustWatch-ın bir gecəlik xətası saytdakı kataloqu yarıya endirərdi. Xəbərdarlıq run xülasəsinə düşür.

⚠️ TMDB `missing` rejimi DB-də `posterUrl` + `tmdbRating` + `originalLanguage` dolu olanları ötürür.
TMDB-də datası olmayan ~170 başlıq hər gün yenidən sorğulanır — bu gözləniləndir (~8 s).

⚠️ JustWatch-ın AZ datası Prime-ın öz AZ storefront-u ilə **avtomatik müqayisə olunmur** (HBO kimi
player validasiyası yoxdur). Dil siyahısı JustWatch-dandır.

**Ana səhifə karuseli** ([HomeFilmsShowcase](components/HomeFilmsShowcase.tsx) + oxlar [HomeFilmsRail](components/HomeFilmsRail.tsx),
seçim [lib/homeFilms.ts](lib/homeFilms.ts), data [lib/homeFilmsData.ts](lib/homeFilmsData.ts), test `npm run test:homefilms`):
TMDB populyarlığına görə 18 başlıq (Netflix / Prime / HBO — Gain yox; film/serial növbə ilə, reytinq ≥ 6 və kifayət qədər səs), Filmlər/Seriallar çipləri
`/streaming/katalog?kind=…`-a, kart detal səhifəsinə, sonuncu kart kataloqa aparır. Satış bloku DEYİL. Server komponentidir
(client JS yalnız oxlar), posterlər kiçik ölçüdə (`smallPosterUrl`: TMDB `w342`, JustWatch `s332` webp) və `loading="lazy"`.
Panel hər iki temada tünddür — rənglər `style`-dadır (açıq tema `.text-white`/`.bg-black`-i yenidən rəngləyir).
Ayrıca 30 dəq keşdədir (`home-films-v1`) — `home-page-data-vN` açarına toxunmur. 6-dan az kart → bölmə gizlənir.

⚠️ Yeni başlıqların IMDb reytinqi/çoxdilli adları cron-a daxil deyil — `npm run import:imdb` ayrıca
işlədilir; o vaxta qədər kart TMDB reytinqini göstərir (`displayRating()`).

# HBO Max kollektoru (AZ kataloqu + real dublyaj/altyazı)

HBO Max-ın Azərbaycan kataloqu (seriallar + filmlər) və hər epizodun **AZ player-də görünən**
dilləri. Metadata trekləri qlobaldır və AZ-da görünənlərdən çoxdur — vitrin YALNIZ player-də
təsdiqlənmiş region treklərini göstərir.

**Harada işləyir:** yalnız Mac-də (AZ IP + HBO-ya giriş edilmiş `.hbomax-profile/` + lokal
kollektor DB `HBOMAX_DATABASE_URL`, docker `honsell-hbomax-dev` :55433). Prod serverdə brauzer
YOXDUR — prod datanı HTTPS ilə alır.

```
npm run dev:hbomax                       # lokal DB + admin → Streaming → HBO Max Kollektor (düymələr)
npm run hbomax:catalog-sync [-- --missing | --limit N | --show <id>]
npm run hbomax:validate-pending          # AZ player, gündəlik 300 limit
npm run hbomax:project                   # lokal vitrinə
npm run hbomax:publish [-- --all]        # → prod (POST /api/hbomax/import, HBOMAX_IMPORT_TOKEN)
```

| Qat | Fayl |
| --- | --- |
| Kollektor (kəşf, detal, növbə, aqreqasiya, proyeksiya) | [lib/scrapers/hbomaxCollector/](lib/scrapers/hbomaxCollector/) |
| Prod idxalı (server) | [lib/hbomaxImport.ts](lib/hbomaxImport.ts) + [app/api/hbomax/import/route.ts](app/api/hbomax/import/route.ts) |
| Mac → prod göndəriş | [lib/scrapers/hbomaxCollector/publish/publishToProd.ts](lib/scrapers/hbomaxCollector/publish/publishToProd.ts) |
| Admin düymələri (yalnız `dev:hbomax`) | [lib/hbomaxAdminRunner.ts](lib/hbomaxAdminRunner.ts) + [app/admin/streaming/hbomax/](app/admin/streaming/hbomax/) |
| Vitrin (kart, ⓘ modal, detal) | [lib/streamingLanguageStates.ts](lib/streamingLanguageStates.ts), [components/streaming/](components/streaming/), [lib/streamingTitleDetail.ts](lib/streamingTitleDetail.ts) |

⚠️ **Kollektor `.env`-dəki `DATABASE_URL`-ə heç vaxt yazmır** — `db/collectorDb.ts` ilk import
olunmalıdır və lokal olmayan host `HBOMAX_ALLOW_REMOTE_DB=1` tələb edir.

⚠️ **Film = 1 sezon × 1 epizod** (`showType` MOVIE/STANDALONE, `ProviderTitle.kind = MOVIE`) —
növbə/validasiya/aqreqasiya seriallarla eynidir; UI filmdə sezon/epizod bölmələrini gizlədir.

⚠️ **HBOMAX platformasını yalnız bu proyeksiya idarə edir** — JustWatch HBO scraper-i
orchestrator-dan çıxarılıb (`persist.ts` öz siyahısında olmayan HBOMAX sətirlərini deaktiv edərdi).

⚠️ **Brauzer bağlananda run DAYANIR** (`isBrowserClosed`) — əks halda qalan başlıqlar/epizodlar
"uğursuz" yazılırdı (cəhd sayları yanırdı). Yarımçıq kataloq run-u `--missing` ilə davam edir.

⚠️ Prod-da vitrinin coverage/modal hissəsi `HBOMAX_STOREFRONT_COVERAGE=1` tələb edir (miqrasiyadan
SONRA). Token yoxdursa `/api/hbomax/import` 404 qaytarır.

⚠️ Testlər: `npm run test:hbomax-queue`, `test:hbomax-lang`, `test:hbomax-db` (lokal test DB).

# Oyun-içi kredit qiymət importu (PUBG UC)

`/pubg-uc` variantları (`ServiceProduct.type = "PUBG_UC"`) rəqib saytların qiymət
siyahısından doldurulur. Admin `/admin/pubg-uc` → **"Qiymət importu"** düyməsi.

## Fayl xəritəsi

| Qat | Fayl |
| --- | --- |
| Oyunfor parser (saf) | [lib/oyunforParser.ts](lib/oyunforParser.ts) + [scripts/oyunforParser.test.ts](scripts/oyunforParser.test.ts) |
| Bynogame parser (saf) | [lib/bynogameParser.ts](lib/bynogameParser.ts) |
| API (preview + tətbiq) | [app/api/admin/in-game-credit/route.ts](app/api/admin/in-game-credit/route.ts) |
| Admin UI | [components/admin/InGameCreditAdminClient.tsx](components/admin/InGameCreditAdminClient.tsx) |

## İki mənbə, tək format

`collectImportItems()` hər ikisini `NormalizedImportItem`-ə çevirir, ona görə
`PREVIEW_IMPORT` və `APPLY_IMPORT` mənbədən asılı deyil:

- **OYUNFOR** — admin yalnız **kateqoriya linkini** verir, HTML-i server çəkir
  (`fetchOyunforHtml`). Host allowlist `parseOyunforUrl`-dədir (SSRF).
- **BYNOGAME** — admin səhifəni Ctrl+A/Ctrl+C edib mətni yapışdırır.

Qiymət: `AZN = TRY × Settings.tryToAznRate × (1 + xeyir%/100)`.

⚠️ Parser məntiqini dəyişəndə **`npm run test:oyunfor`** işlət — fixture-lar real
səhifə markup-undan götürülüb, səhv parse = müştəriyə yanlış qiymətlə satış.

## Tələlər

- **Oyunfor-un JSON-LD-si YANILDIR.** Stokda olmayan variantlarda `availability`
  həmişə `InStock` yazır və `offers.price` **endirimsiz** qiyməti verir (16200 UC:
  JSON-LD 9540.00, DOM-dakı real qiymət 8872.20). Ona görə `parseOyunforHtml`
  bütün `<script>` bloklarını atır və yalnız `.productBox` DOM-unu oxuyur.
  Stokda olmayan blokda `addToCart`/`data-price` yoxdur — qiymət `.notranslate`-dən
  götürülür.
- **`inStock` bizim stokumuz DEYİL** — mənbənin təchizat siqnalıdır. Import bu
  sahəyə görə `isActive`-ə **toxunmur** (bizim öz `ServiceCode` e-pin stokumuz var);
  yalnız preview-də göstərilir.
- **Yeni yaradılan variant `isActive: false`** olur — şəkil yüklənənə qədər vitrində
  görünmür. Mövcud variantların şəkli/təsviri import zamanı qorunur.
- `APPLY_IMPORT` köhnə `IMPORT_FROM_TEXT` adını da qəbul edir (açıq admin tabı).
- Variantlar `metadata.amount` + `metadata.deliveryMethod` cütü ilə uyğunlaşdırılır,
  başlıqla yox — başlıq formatını dəyişsən import dublikat yaratmır.
