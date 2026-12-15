import Link from "next/link";
import { ArrowRight, MessageCircle } from "lucide-react";
import { SPOTIFY_STORE_PATH, isOpenStorePath } from "@/lib/storeScope";
import { isStreamingSlugOpen } from "@/lib/streamingPlatforms";
import { SubBrandIcon, type SubBrand } from "@/components/profile/subscriptionUi";
import { supportWhatsAppHref } from "@/lib/supportContact";

/**
 * Profil → Abunəliklərim, ən aşağıda: satdığımız BÜTÜN abunəliklər (2026-11 — əvvəl yalnız "PS Plus və EA Play"
 * sətri, boş siyahıda isə yalnız Netflix/Spotify düymələri vardı; Prime Video, HBO Max, YouTube görünmürdü).
 *
 * Xidmət saytda satılırsa (`isOpenStorePath`, streaming üçün admin "Saytda satılır" — `isStreamingSlugOpen`)
 * kart onun səhifəsinə, satılmırsa hazır mətnli WhatsApp yazışmasına aparır — müştəri heç vaxt bağlı səhifəyə
 * (middleware yönləndirməsinə) düşmür. Yeni xidmət əlavə edəndə yalnız `SERVICES`-ə sətir yaz.
 */
type Service = {
  name: string;
  brand: SubBrand;
  note: string;
  /** Sabit səhifə (PS Plus, Spotify…) və ya admin-dən açılan streaming slug-ı. */
  path?: string;
  streamingSlug?: string;
};

const SERVICES: Service[] = [
  { name: "Netflix", brand: "netflix", note: "Bizim hesabda otaq və ya öz hesabın", path: "/streaming/netflix" },
  { name: "Spotify Premium", brand: "spotify", note: "Individual · Duo · Family", path: SPOTIFY_STORE_PATH },
  { name: "YouTube Premium", brand: "youtube", note: "Reklamsız video və musiqi", streamingSlug: "youtube" },
  { name: "Prime Video", brand: "prime", note: "Film və seriallar", streamingSlug: "prime" },
  { name: "HBO Max", brand: "hbo", note: "HBO seriallar və filmlər", streamingSlug: "hbo-max" },
  { name: "PS Plus", brand: "playstation", note: "Essential · Extra · Deluxe", path: "/ps-plus" },
  { name: "EA Play", brand: "ea", note: "EA oyun kitabxanası", path: "/ea-play" },
];

type ResolvedService = Service & { href: string; external: boolean };

function whatsappHref(name: string): string {
  return supportWhatsAppHref(`Salam! ${name} abunəliyi almaq istəyirəm.`);
}

async function resolveServices(): Promise<ResolvedService[]> {
  return Promise.all(
    SERVICES.map(async (s) => {
      const path = s.streamingSlug ? `/streaming/${s.streamingSlug}` : s.path!;
      const open = s.streamingSlug ? await isStreamingSlugOpen(s.streamingSlug) : isOpenStorePath(path);
      return open ? { ...s, href: path, external: false } : { ...s, href: whatsappHref(s.name), external: true };
    }),
  );
}

export async function ServiceCatalog() {
  const services = await resolveServices();
  return (
    <section aria-labelledby="yeni-abunelik" className="space-y-3">
      <h2 id="yeni-abunelik" className="scroll-mt-28 px-1 text-base font-black text-zinc-900 dark:text-white">
        Yeni abunəlik
      </h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {services.map((s) => {
          const body = (
            <>
              <SubBrandIcon brand={s.brand} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-black text-zinc-900 dark:text-white">{s.name}</span>
                <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">
                  {s.external ? "WhatsApp ilə sifariş" : s.note}
                </span>
              </span>
              {s.external ? (
                <MessageCircle className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
              ) : (
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-violet-600 transition group-hover:translate-x-0.5 dark:text-violet-300"
                  aria-hidden
                />
              )}
            </>
          );
          const cls = "group honsell-glow-card flex items-center gap-3 rounded-3xl px-4 py-3";
          return (
            <li key={s.name}>
              {s.external ? (
                <a href={s.href} target="_blank" rel="noopener noreferrer" className={cls}>
                  {body}
                </a>
              ) : (
                <Link href={s.href} className={cls}>
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
