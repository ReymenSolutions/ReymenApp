import { catalogPhoto } from "@/lib/resale/catalog-feed";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string; photoId: string }> }) {
  const { token, photoId } = await params;
  const photo = await catalogPhoto(token, photoId);
  if (!photo) return new Response(null, { status: 404 });
  return new Response(Buffer.from(photo.bytes), { headers: { "Content-Type": photo.contentType, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" } });
}
