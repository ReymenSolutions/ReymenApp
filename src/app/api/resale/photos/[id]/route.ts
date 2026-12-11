import sharp from "sharp";
import { auth } from "@/lib/auth";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
const ROLES = ["OWNER", "ADMIN", "SUPER_ADMIN", "MANAGER"];

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) return new Response(null, { status: 401 });
  if (!ROLES.includes(session.user.role) || !(await hasModule(orgId, "RESALE"))) return new Response(null, { status: 403 });
  const { id } = await params;
  const photo = await prisma.resaleProductPhoto.findFirst({ where: { id, organizationId: orgId }, select: { bytes: true, contentType: true } });
  if (!photo) return new Response(null, { status: 404 });
  if (new URL(request.url).searchParams.get("size") === "thumb") {
    try {
      const thumb = await sharp(Buffer.from(photo.bytes)).resize({ width: 320, height: 320, fit: "cover" }).jpeg({ quality: 70 }).toBuffer();
      return new Response(new Uint8Array(thumb), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
    } catch { return new Response(null, { status: 422 }); }
  }
  return new Response(Buffer.from(photo.bytes), { headers: { "Content-Type": photo.contentType, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) return new Response(null, { status: 401 });
  if (!ROLES.includes(session.user.role) || !(await hasModule(orgId, "RESALE"))) return new Response(null, { status: 403 });
  const { id } = await params;
  const n = await prisma.resaleProductPhoto.deleteMany({ where: { id, organizationId: orgId } });
  return new Response(null, { status: n.count ? 204 : 404 });
}
