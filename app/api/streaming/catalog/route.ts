import { NextResponse } from "next/server";
import { getStreamingCatalogPage } from "@/lib/streamingCatalog";
import { parseCatalogParams } from "@/lib/streamingCatalogShared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Filtrlənmiş siyahıda bundan uzağa səhifələmə yoxdur (kataloq ~11k başlıqdır). */
const MAX_OFFSET = 50_000;

/**
 * Film/serial kataloqu — bir səhifə (60 kart) + çip sayları.
 *   GET /api/streaming/catalog?q=&kind=MOVIE|SERIES&platform=NETFLIX,PRIME&lang=tr-dub,tr-sub&sort=&offset=
 * Parametrlər `/streaming/katalog` ünvanı ilə eynidir ([streamingCatalogShared.ts](lib/streamingCatalogShared.ts)).
 * Açıqdır (kataloq onsuz da public səhifədir); iş proses yaddaşındakı indeksdədir, DB-yə getmir.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const params = parseCatalogParams((key) => url.searchParams.get(key));
  const offset = Math.min(MAX_OFFSET, Math.max(0, Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0));
  try {
    const page = await getStreamingCatalogPage(params, offset);
    return NextResponse.json(page, {
      headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" },
    });
  } catch (err) {
    console.error("[api/streaming/catalog]", err);
    return NextResponse.json({ error: "catalog_unavailable" }, { status: 503 });
  }
}
