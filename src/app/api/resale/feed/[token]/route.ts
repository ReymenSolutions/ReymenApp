import { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { buildCatalogCsv } from "@/lib/resale/catalog-feed";

export const runtime = "nodejs";

// Feed público por llave secreta (Meta lo lee programado). Sin llave válida: 404, sin distinguir el motivo.
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const rate = await checkRateLimit(`resale-feed:${req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anon"}`, { limit: 60, windowMs: 60_000 });
  if (!rate.allowed) return new Response(null, { status: 429 });
  const base = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
  const csv = await buildCatalogCsv(token, base);
  if (csv === null) return new Response(null, { status: 404 });
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
