import { SCRAPER_CONFIG } from "@/lib/scrapers/config";
import { resolvePackageShortName, scrapeJustWatchProvider } from "@/lib/scrapers/justwatch";
import type { Scraper } from "@/lib/scrapers/types";

/**
 * Netflix AZ kataloqu — JustWatch (package "nfx", yalnız FLATRATE). Prime ilə eyni boru xətti:
 * açar/kvota tələb etmir, gündəlik cron (`/api/cron/streaming`) ilə yenilənir.
 *
 * AZ kataloqu (2026-12): 4524 film + 3392 serial. Filmlər JustWatch-ın ~2000 nəticə tavanını
 * keçir — `collectJustWatchCatalog` il aralığına bölərək tam yığır.
 *
 * Köhnə uNoGS (RapidAPI) scraper-i [netflix.ts](./netflix.ts)-də qalır, amma çağırılmır: pullu kvota
 * tələb edirdi və prod-da heç vaxt cron-a bağlanmamışdı (kataloqda Netflix 0 idi).
 */
export const netflixJustWatchScraper: Scraper = {
  platform: "NETFLIX",
  async run() {
    const country = SCRAPER_CONFIG.country;
    const shortName = await resolvePackageShortName(country, "Netflix", "nfx");
    return scrapeJustWatchProvider("NETFLIX", shortName, country, SCRAPER_CONFIG.primeMaxPages);
  },
};
