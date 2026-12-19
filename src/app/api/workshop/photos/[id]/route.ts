import sharp from "sharp";
import { auth } from "@/lib/auth";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) return new Response(null, { status: 401 });
  if (!["OWNER", "ADMIN", "SUPER_ADMIN", "AGENT"].includes(session.user.role) || !(await hasModule(orgId, "WORKSHOP"))) return new Response(null, { status: 403 });
  const { id } = await params;
  const photo = await prisma.workshopPhoto.findFirst({ where: { id, organizationId: orgId, ...(session.user.role==="AGENT"?{workOrder:{mecanicoAsignadoId:session.user.id}}:{}) }, select: { bytes: true, contentType: true } });
  if (!photo) return new Response(null, { status: 404 });
  // ?size=thumb: miniatura de 360 px para listas (la foto completa pesa hasta ~1 MB). La foto no cambia, así que
  // el navegador puede guardarla en su caché privada un día.
  if (new URL(request.url).searchParams.get("size") === "thumb") {
    try {
      const thumb = await sharp(Buffer.from(photo.bytes)).resize({ width: 360, height: 360, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
      return new Response(new Uint8Array(thumb), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
    } catch { return new Response(null, { status: 422 }); }
  }
  return new Response(Buffer.from(photo.bytes), { headers: { "Content-Type": photo.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
