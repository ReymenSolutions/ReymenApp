import { auth } from "@/lib/auth";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSameOriginRequest } from "@/lib/same-origin";
import { isHeic, type PhotoErrorCode } from "@/lib/workshop/photo-errors";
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

/** Cada rechazo dice su causa: la pantalla la traduce a qué hacer (lib/workshop/photo-errors.ts). */
const reject = (status: number, error: PhotoErrorCode, headers?: HeadersInit) => Response.json({ error }, { status, headers });

async function boundedFormData(request: Request): Promise<FormData | "too_large" | null> {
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
    if (total > MAX_REQUEST_BYTES) { await reader.cancel(); return "too_large"; }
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
  // Detrás del proxy `request.url` trae el host interno (0.0.0.0:3000): compararlo directo rechazaba todas las fotos.
  if (!isSameOriginRequest(request)) return reject(403, "origin");
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) return reject(401, "session");
  if (!["OWNER", "ADMIN", "SUPER_ADMIN", "AGENT"].includes(session.user.role) || !(await hasModule(orgId, "WORKSHOP"))) return reject(403, "forbidden");
  const { id } = await params;
  const where = { id, organizationId: orgId, ...(session.user.role==="AGENT"?{mecanicoAsignadoId:session.user.id}:{}) };
  const order = await prisma.workshopWorkOrder.findFirst({ where, select: { estado: true } });
  if (!order) return reject(404, "not_found");
  const expectedPhase = phaseFor(order.estado);
  if (!expectedPhase) return reject(409, "state");
  const rate = await checkRateLimit(`workshop-photo:${orgId}:${session.user.id}`, { limit: 60, windowMs: 3600_000 });
  if (!rate.allowed) return reject(429, "rate_limited", { "Retry-After": String(rate.retryAfterSeconds ?? 3600) });
  const body = await boundedFormData(request);
  if (body === "too_large") return reject(413, "too_large");
  if (!body) return reject(400, "unreadable");
  const phase = body.get("phase");
  const file = body.get("file");
  if (phase !== expectedPhase) return reject(409, "state");
  if (!(file instanceof File) || file.size === 0) return reject(400, "empty");
  if (file.size > MAX_BYTES) return reject(413, "too_large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!imageMime(bytes)) return reject(415, isHeic(bytes) ? "heic" : "format");
  let normalized: Buffer;
  try {
    normalized = await sharp(bytes, { limitInputPixels: 25_000_000 }).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  } catch { return reject(400, "unreadable"); }
  if (normalized.byteLength > MAX_STORED_BYTES) return reject(413, "too_large");
  const photo = await prisma.$transaction(async (tx) => {
    // Serializa la cuota incluso cuando llegan fotos para órdenes distintas.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"workshop-photo-quota:" + orgId}))`;
    await tx.$queryRaw`SELECT id FROM "WorkshopWorkOrder" WHERE id = ${id} AND "organizationId" = ${orgId} FOR UPDATE`;
    const current = await tx.workshopWorkOrder.findFirst({ where, select: { estado: true } });
    if (!current) return { status: 404 as const };
    if (phaseFor(current.estado) !== expectedPhase) return { status: 409 as const };
    if (await tx.workshopPhoto.count({ where: { organizationId: orgId, workOrderId: id } }) >= MAX_ORDER_PHOTOS) {
      return { status: 422 as const, scope: "order_quota" as const };
    }
    if (await tx.workshopPhoto.count({ where: { organizationId: orgId } }) >= MAX_ORG_PHOTOS) {
      return { status: 422 as const, scope: "organization_quota" as const };
    }
    const created = await tx.workshopPhoto.create({ data: { organizationId: orgId, workOrderId: id, phase: expectedPhase, contentType: "image/jpeg", bytes: Uint8Array.from(normalized), uploadedById: session.user.id }, select: { id: true } });
    return { status: 201 as const, id: created.id };
  });
  if (photo.status === 422) {
    console.warn("[workshop/photos] quota reached", { orgId, scope: photo.scope });
    return reject(422, photo.scope);
  }
  if (photo.status !== 201) return reject(photo.status, photo.status === 404 ? "not_found" : "state");
  return Response.json({ id: photo.id }, { status: 201 });
}
