import Link from "next/link";
import { ArrowDown, ArrowRight, Check, KeyRound, Lock, Mail, Smile } from "lucide-react";
import { NETFLIX_ACCOUNT_STORE_PATH, type ShowcaseBrand } from "@/lib/homeSubscriptionShowcase";
import { showcaseGiftCards, type GiftCardProduct } from "@/lib/homeGiftCards";
import { NETFLIX_STORE_PATH } from "@/lib/storeScope";
import GiftCardShelf from "./GiftCardShelf";
import HomePlanGuide from "./HomePlanGuide";

/**
 * `/streaming/netflix` (seçim addımı, `?secim=` yoxdur): iki yol şəkillə ([ProfilesArt] — Netflix-in "Kim
 * izləyir?" ekranı, [OwnAccountArt] — plan öz hesabına), altında bütün aktiv paketlər hədiyyə kartı kimi
 * (ana səhifə ilə eyni kart və linklər) və fərq modalı. Müqayisə cədvəli, addımlar və "ayda X ₼-dan"
 * 2026-12-də çıxarılıb (sahibin qərarı) — geri qaytarma.
 *
 * ⚠️ İllüstrasiyaların rəngləri `style`-dadır: açıq temada `globals.css` `.text-white`-ı tündə çevirir,
 * şəkil isə həmişə tünd qalmalıdır. Mətndəki faktlar `StreamingPlanPicker` şərtləri və
 * `STREAMING_VARIANTS`-dandır — yeni iddia (çatdırılma vaxtı və s.) yazmazdan əvvəl orada yoxla.
 */

const WHITE = "#ffffff";

export default function NetflixLanding({ brand, products }: { brand: ShowcaseBrand; products: GiftCardProduct[] }) {
  const hesab = brand.groups.find((g) => g.key === "hesab");
  // Otaq birinci: telefonda da ilk lent olur.
  const groups = ["otaq", "hesab"].flatMap((key) => {
    const group = brand.groups.find((g) => g.key === key);
    const cards = group && showcaseGiftCards({ ...brand, groups: [group] }, products);
    return group && cards ? [{ ...cards, key, label: group.title }] : [];
  });

  const choices = [
    {
      key: "otaq",
      art: <ProfilesArt />,
      title: "Bizim hesabda sənə aid otaq",
      points: ["Netflix hesabın olmasa da olar", "Mail, şifrə və PIN-i biz göndəririk"],
      href: `${NETFLIX_STORE_PATH}?secim=kabinet`,
      cta: "Otaq seç",
    },
    {
      key: "hesab",
      art: <OwnAccountArt plan={hesab?.rows[hesab.rows.length - 1]?.title ?? "Premium"} />,
      title: "Öz hesabına plan",
      points: ["Profillərin və baxış tarixçən yerində qalır", "Alışda e-poçtunu və şifrəni yazırsan"],
      href: NETFLIX_ACCOUNT_STORE_PATH,
      cta: "Plan seç",
    },
  ].filter((c) => groups.some((g) => g.key === c.key));

  return (
    // Eni səhifə konteyneridir (navbar/footer ilə eyni kənar) — burada max-w VERMƏ.
    <div className="space-y-10 sm:space-y-12">
      <section aria-labelledby="netflix-basliq">
        <h2 id="netflix-basliq" className="text-3xl font-black tracking-tight text-white sm:text-4xl">
          Netflix
        </h2>
        {/* Tək yol satılırsa seçim yoxdur — birbaşa paketlər. */}
        {choices.length > 1 && (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {choices.map((c) => (
              <Link
                key={c.key}
                href={c.href}
                className="group flex flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900/60 transition hover:border-violet-400/60"
              >
                <div className="h-52 sm:h-56">{c.art}</div>
                <div className="flex flex-1 flex-col p-5 sm:p-6">
                  <h3 className="text-xl font-black leading-tight text-white">{c.title}</h3>
                  <ul className="mt-3 flex-1 space-y-2">
                    {c.points.map((point) => (
                      <li key={point} className="flex items-start gap-2 text-sm font-medium text-zinc-200">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400" aria-hidden />
                        {point}
                      </li>
                    ))}
                  </ul>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-black text-violet-700 dark:text-violet-300">
                    {c.cta}
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section id="planlar" aria-labelledby="planlar-basliq" className="scroll-mt-24">
        <h2 id="planlar-basliq" className="mb-5 text-2xl font-black tracking-tight text-white">
          Bütün paketlər
        </h2>
        <GiftCardShelf groups={groups} />
        {brand.guide && <HomePlanGuide guide={brand.guide} />}
      </section>
    </div>
  );
}

/** Netflix-in "Kim izləyir?" ekranı: başqalarının otağı PIN-li, biri — sənin. */
function ProfilesArt() {
  const profiles = [
    { color: "#2563eb", me: false },
    { color: "#e50914", me: true },
    { color: "#eab308", me: false },
    { color: "#14b8a6", me: false },
  ];
  return (
    <div
      className="flex h-full flex-col items-center justify-center px-4 pt-6"
      style={{
        background: "radial-gradient(80% 70% at 50% 0%, rgba(229,9,20,0.35), transparent 70%), #0b0b0b",
        color: WHITE,
      }}
      aria-hidden
    >
      <p className="text-base font-bold sm:text-lg" style={{ color: "rgba(255,255,255,0.92)" }}>
        Kim izləyir?
      </p>
      <ul className="mt-4 flex items-start justify-center gap-3 sm:gap-4">
        {profiles.map((p, i) => (
          <li key={i} className="flex w-14 flex-col items-center gap-1.5 sm:w-16">
            <span
              className="relative grid aspect-square w-full place-items-center rounded-lg"
              style={{
                background: p.color,
                opacity: p.me ? 1 : 0.45,
                boxShadow: p.me ? "0 0 0 3px #ffffff" : undefined,
              }}
            >
              <Smile className="h-7 w-7 sm:h-8 sm:w-8" style={{ color: "rgba(0,0,0,0.55)" }} />
              {!p.me && (
                <span
                  className="absolute -bottom-1.5 -right-1.5 grid h-5 w-5 place-items-center rounded-full"
                  style={{ background: "#18181b", color: WHITE }}
                >
                  <Lock className="h-3 w-3" />
                </span>
              )}
            </span>
            <span
              className="text-[11px] font-bold"
              style={{ color: p.me ? WHITE : "rgba(255,255,255,0.5)" }}
            >
              {p.me ? "Sən" : "PIN-li"}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-center text-xs" style={{ color: "rgba(255,255,255,0.7)" }}>
        Hesab bizimdir · <span style={{ color: WHITE, fontWeight: 800 }}>otaq yalnız sənindir</span>
      </p>
    </div>
  );
}

/** Öz hesabın: e-poçt + şifrə → plan həmin hesaba aktivləşir. */
function OwnAccountArt({ plan }: { plan: string }) {
  const field = {
    background: "rgba(255,255,255,0.06)",
    border: "1px solid rgba(255,255,255,0.12)",
  } as const;
  return (
    <div
      className="flex h-full flex-col items-center justify-center gap-2 px-4 pt-6"
      style={{
        background: "radial-gradient(80% 70% at 50% 0%, rgba(139,92,246,0.35), transparent 70%), #0b0b0b",
        color: WHITE,
      }}
      aria-hidden
    >
      <div className="w-full max-w-[240px] rounded-xl p-2.5" style={field}>
        <p className="text-[10px] font-black" style={{ color: "rgba(255,255,255,0.6)" }}>
          Sənin Netflix hesabın
        </p>
        <p className="mt-1.5 flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold" style={field}>
          <Mail className="h-3.5 w-3.5 shrink-0" /> sənin@mail.com
        </p>
        <p className="mt-1.5 flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold tracking-widest" style={field}>
          <KeyRound className="h-3.5 w-3.5 shrink-0" /> ••••••••
        </p>
      </div>
      <ArrowDown className="h-4 w-4" style={{ color: "rgba(255,255,255,0.6)" }} />
      <p
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-black"
        style={{ background: "#10b981", color: WHITE }}
      >
        <Check className="h-3.5 w-3.5" /> {plan} aktivdir
      </p>
    </div>
  );
}
