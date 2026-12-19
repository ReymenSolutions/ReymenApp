import sharp from "sharp";
import { isSameOriginRequest } from "@/lib/same-origin";
import { auth } from "@/lib/auth";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

/** Foto de producto de Reventa. Se normaliza (gira, reduce y quita metadatos EXIF como GPS) antes de guardarse. */
export const runtime = "nodejs";
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_STORED_BYTES = 2 * 1024 * 1024;
const MAX_PRODUCT_PHOTOS = 8;
const MAX_ORG_PHOTOS = 2000;
const ROLES = ["OWNER", "ADMIN", "SUPER_ADMIN", "MANAGER"];

/** Lee el cuerpo con tope de bytes aunque llegue sin Content-Length (chunked). */
async function boundedFormData(request: Request): Promise<FormData | null> {
  const contentType = request.headers.get("content-type");
  if (!contentType?.startsWith("multipart/form-data")) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES + 16 * 1024) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return await new Request(request.url, { method: "POST", headers: { "content-type": contentType }, body: bytes }).formData(); }
  catch { return null; }
}

function imageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 12 && Buffer.from(bytes.subarray(0, 4)).toString() === "RIFF" && Buffer.from(bytes.subarray(8, 12)).toString() === "WEBP") return "image/webp";
  // HEIC/HEIF (iPhone): ftyp + marca heic/heix/mif1. sharp lo decodifica si libvips trae soporte; si no, 400.
  if (bytes.length >= 12 && Buffer.from(bytes.subarray(4, 8)).toString() === "ftyp" && /^(heic|heix|mif1|msf1|hevc)$/.test(Buffer.from(bytes.subarray(8, 12)).toString())) return "image/heic";
  return null;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return new Response(null, { status: 403 });
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) return new Response(null, { status: 401 });
  if (!ROLES.includes(session.user.role) || !(await hasModule(orgId, "RESALE"))) return new Response(null, { status: 403 });
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BYTES + 16 * 1024) return Response.json({ error: "photo_too_large" }, { status: 413 });
  const { id } = await params;
  const product = await prisma.resaleProduct.findFirst({ where: { id, organizationId: orgId, deletedAt: null }, select: { id: true } });
  if (!product) return new Response(null, { status: 404 });
  const rate = await checkRateLimit(`resale-photo:${orgId}:${session.user.id}`, { limit: 120, windowMs: 3600_000 });
  if (!rate.allowed) return Response.json({ error: "rate_limited" }, { status: 429 });
  const form = await boundedFormData(request);
  if (!form) return new Response("Invalid image", { status: 400 });
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_BYTES) return new Response("Invalid image", { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!imageMime(bytes)) return new Response("Unsupported image", { status: 400 });
  let normalized: Buffer;
  try {
    normalized = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  } catch { return new Response("Invalid image", { status: 400 }); }
  if (normalized.byteLength > MAX_STORED_BYTES) return Response.json({ error: "photo_too_large" }, { status: 413 });
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"resale-photo-quota:" + orgId}))`;
    const count = await tx.resaleProductPhoto.count({ where: { organizationId: orgId, productId: id } });
    if (count >= MAX_PRODUCT_PHOTOS) return null;
    if ((await tx.resaleProductPhoto.count({ where: { organizationId: orgId } })) >= MAX_ORG_PHOTOS) return null;
    const hasCover = (await tx.resaleProductPhoto.count({ where: { organizationId: orgId, productId: id, isCover: true } })) > 0;
    const last = await tx.resaleProductPhoto.findFirst({ where: { organizationId: orgId, productId: id }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
    const photo = await tx.resaleProductPhoto.create({ data: { organizationId: orgId, productId: id, contentType: "image/jpeg", bytes: new Uint8Array(normalized), sortOrder: (last?.sortOrder ?? -1) + 1, isCover: !hasCover, uploadedById: session.user.id }, select: { id: true } });
    await tx.auditLog.create({ data: { organizationId: orgId, userId: session.user.id, action: "resale.photo.upload", resource: "ResaleProduct", resourceId: id, metadata: { photoId: photo.id } } });
    return photo;
  });
  if (!result) return Response.json({ error: "photo_limit" }, { status: 422 });
  return Response.json({ id: result.id });
}
