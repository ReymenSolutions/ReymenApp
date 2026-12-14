import sharp from "sharp";
import { isSameOriginRequest } from "@/lib/same-origin";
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
  if (!isSameOriginRequest(request)) return new Response(null, { status: 403 });
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) return new Response(null, { status: 401 });
  if (!ROLES.includes(session.user.role) || !(await hasModule(orgId, "RESALE"))) return new Response(null, { status: 403 });
  const { id } = await params;
  // Si se borra la portada, la siguiente foto toma su lugar: si no, la lista se queda sin miniatura.
  const deleted = await prisma.$transaction(async (tx) => {
    const photo = await tx.resaleProductPhoto.findFirst({ where: { id, organizationId: orgId }, select: { productId: true, isCover: true } });
    if (!photo) return false;
    await tx.resaleProductPhoto.delete({ where: { id } });
    if (photo.isCover) {
      const next = await tx.resaleProductPhoto.findFirst({ where: { organizationId: orgId, productId: photo.productId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } });
      if (next) await tx.resaleProductPhoto.update({ where: { id: next.id }, data: { isCover: true } });
    }
    return true;
  });
  return new Response(null, { status: deleted ? 204 : 404 });
}
