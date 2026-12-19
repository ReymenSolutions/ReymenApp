import { auth } from "@/lib/auth";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import sharp from "sharp";

export const runtime = "nodejs";
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_BYTES + 16 * 1024;
const MAX_STORED_BYTES = 2 * 1024 * 1024;
const MAX_ORDER_PHOTOS = 30;
const MAX_ORG_PHOTOS = 1000;
const PHOTO_PHASE_BY_STATE = {
  RECEPCION: "RECEPCION",
  EN_REPARACION: "PROCESO",
  LISTA_PARA_ENTREGA: "ENTREGA",
} as const;

function phaseFor(state: string) {
  return PHOTO_PHASE_BY_STATE[state as keyof typeof PHOTO_PHASE_BY_STATE];
}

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
    if (total > MAX_REQUEST_BYTES) { await reader.cancel(); return null; }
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
  return null;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) return new Response(null, { status: 401 });
  if (!["OWNER", "ADMIN", "SUPER_ADMIN", "AGENT"].includes(session.user.role) || !(await hasModule(orgId, "WORKSHOP"))) return new Response(null, { status: 403 });
  const { id } = await params;
  const where = { id, organizationId: orgId, ...(session.user.role==="AGENT"?{mecanicoAsignadoId:session.user.id}:{}) };
  const order = await prisma.workshopWorkOrder.findFirst({ where, select: { estado: true } });
  if (!order) return new Response(null, { status: 404 });
  const expectedPhase = phaseFor(order.estado);
  if (!expectedPhase) return new Response(null, { status: 409 });
  const rate = await checkRateLimit(`workshop-photo:${orgId}:${session.user.id}`, { limit: 60, windowMs: 3600_000 });
  if (!rate.allowed) return Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds ?? 3600) } });
  const body = await boundedFormData(request);
  if (!body) return new Response("Invalid image", { status: 400 });
  const phase = body.get("phase");
  const file = body.get("file");
  if (phase !== expectedPhase) return new Response(null, { status: 409 });
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_BYTES) return new Response("Invalid image", { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!imageMime(bytes)) return new Response("Unsupported image", { status: 400 });
  let normalized: Buffer;
  try {
    normalized = await sharp(bytes, { limitInputPixels: 25_000_000 }).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  } catch { return new Response("Invalid image", { status: 400 }); }
  if (normalized.byteLength > MAX_STORED_BYTES) return Response.json({ error: "photo_too_large" }, { status: 413 });
  const photo = await prisma.$transaction(async (tx) => {
    // Serializa la cuota incluso cuando llegan fotos para órdenes distintas.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"workshop-photo-quota:" + orgId}))`;
    await tx.$queryRaw`SELECT id FROM "WorkshopWorkOrder" WHERE id = ${id} AND "organizationId" = ${orgId} FOR UPDATE`;
    const current = await tx.workshopWorkOrder.findFirst({ where, select: { estado: true } });
    if (!current) return { status: 404 as const };
    if (phaseFor(current.estado) !== expectedPhase) return { status: 409 as const };
    if (await tx.workshopPhoto.count({ where: { organizationId: orgId, workOrderId: id } }) >= MAX_ORDER_PHOTOS) {
      return { status: 422 as const, scope: "order" };
    }
    if (await tx.workshopPhoto.count({ where: { organizationId: orgId } }) >= MAX_ORG_PHOTOS) {
      return { status: 422 as const, scope: "organization" };
    }
    const created = await tx.workshopPhoto.create({ data: { organizationId: orgId, workOrderId: id, phase: expectedPhase, contentType: "image/jpeg", bytes: Uint8Array.from(normalized), uploadedById: session.user.id }, select: { id: true } });
    return { status: 201 as const, id: created.id };
  });
  if (photo.status === 422) {
    console.warn("[workshop/photos] quota reached", { orgId, scope: photo.scope });
    return Response.json({ error: "photo_quota" }, { status: 422 });
  }
  if (photo.status !== 201) return new Response(null, { status: photo.status });
  return Response.json({ id: photo.id }, { status: 201 });
}
