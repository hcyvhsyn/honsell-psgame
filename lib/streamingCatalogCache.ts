import type { CatalogIndex } from "@/lib/streamingCatalogIndex";

/**
 * Kataloq indeksinin proses yaddaşındakı keşi. DB-yə toxunmur — ona görə
 * [revalidate.ts](./revalidate.ts) də ağır asılılıq çəkmədən `invalidateStreamingCatalog()`
 * çağıra bilir. Yükləyici [streamingCatalog.ts](./streamingCatalog.ts)-dədir.
 *
 * - `next start` uzunömürlü TƏK prosesdir → indeks bir dəfə yüklənir (~10k başlıq, ~1 s),
 *   sonrakı sorğular ~ms-dir. Vəziyyət `globalThis`-dədir: route handler və səhifə ayrı
 *   modul nüsxəsində olsa da eyni keşi görsün (dev-də HMR də onu sıfırlamasın).
 * - 10 dəqiqədən köhnədirsə köhnəsi DƏRHAL qaytarılır, yenisi fonda yüklənir
 *   (stale-while-revalidate) — istifadəçi DB sorğusunu gözləmir.
 * - Scrape / admin dəyişikliyi `invalidateStreamingCatalog()` çağırır → növbəti sorğu
 *   yenidən yükləməni başladır. Yükləmə gedərkən invalidasiya gəlsə, həmin nəticə "təzə"
 *   sayılmır (generation) — scrape-in son yazıları itməsin.
 * - Yükləmə uğursuz olsa köhnə indeks qalır, 30 san. sonra yenidən cəhd olunur.
 */

const TTL_MS = 10 * 60 * 1000;
const RETRY_MS = 30 * 1000;

interface CatalogCacheState {
  index: CatalogIndex | null;
  freshUntil: number;
  loading: Promise<CatalogIndex> | null;
  generation: number;
}

// Açardakı versiya indeksin formasıdır — forma dəyişəndə artır (dev-də köhnə nüsxə qalmasın).
const KEY = "__honsellStreamingCatalogV1";
type WithState = typeof globalThis & { [KEY]?: CatalogCacheState };

function state(): CatalogCacheState {
  const g = globalThis as WithState;
  return (g[KEY] ??= { index: null, freshUntil: 0, loading: null, generation: 0 });
}

function startLoad(load: () => Promise<CatalogIndex>): Promise<CatalogIndex> {
  const s = state();
  if (s.loading) return s.loading;
  const generation = s.generation;
  const startedAt = Date.now();
  s.loading = load()
    .then((index) => {
      s.index = index;
      // Yükləmə vaxtı invalidasiya gəlibsə nəticə köhnə ola bilər — növbəti sorğu yenidən yükləsin.
      s.freshUntil = generation === s.generation ? Date.now() + TTL_MS : 0;
      console.log(`[streaming-catalog] ${index.cards.length} başlıq indeksləndi, ${Date.now() - startedAt} ms`);
      return index;
    })
    .catch((err) => {
      console.error("[streaming-catalog] yükləmə alınmadı:", err);
      if (s.index) s.freshUntil = Date.now() + RETRY_MS;
      throw err;
    })
    .finally(() => {
      s.loading = null;
    });
  return s.loading;
}

export async function getCachedCatalogIndex(load: () => Promise<CatalogIndex>): Promise<CatalogIndex> {
  const s = state();
  if (s.index && Date.now() < s.freshUntil) return s.index;
  const pending = startLoad(load);
  if (s.index) {
    pending.catch(() => {}); // fon yükləməsinin xətası artıq log-dadır
    return s.index;
  }
  return pending;
}

/** Kataloq datası dəyişdi (scrape, HBO proyeksiyası, admin) — növbəti sorğu təzəsini yükləyir. */
export function invalidateStreamingCatalog(): void {
  const s = state();
  s.freshUntil = 0;
  s.generation++;
}
