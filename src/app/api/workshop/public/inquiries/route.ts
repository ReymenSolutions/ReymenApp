import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { UserError } from "@/lib/user-error";
import { getWolfLandingOrg, submitWolfInquiry, wolfInquirySchema } from "@/lib/workshop/landing";
import { prisma } from "@/lib/prisma";
import { recordSiteFailure } from "@/lib/workshop/bell";
import { visitorBucket } from "@/lib/workshop/visitor-bucket";
import { phoneKey } from "@/lib/phone";
import { normalizeWhatsapp } from "@/lib/public-api";

const MAX_BODY_BYTES = 8 * 1024;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function limited(retryAfter: number | undefined) {
  return NextResponse.json({ error: "rate_limited" }, {
    status: 429,
    headers: { "Retry-After": String(retryAfter ?? HOUR / 1000), "Cache-Control": "no-store" },
  });
}

async function smallJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Empty body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); throw new Error("Body too large"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function POST(request: Request) {
  const allowedOrigins = [new URL(request.url).origin];
  if (process.env.WORKSHOP_WOLF_SITE_ORIGIN) {
    try { allowedOrigins.push(new URL(process.env.WORKSHOP_WOLF_SITE_ORIGIN).origin); }
    catch { console.error("[workshop/inquiry] WORKSHOP_WOLF_SITE_ORIGIN inválido"); }
  }
  if (!allowedOrigins.includes(request.headers.get("origin") ?? "")) return NextResponse.json({ error: "origin" }, { status: 403 });
  const org = await getWolfLandingOrg();
  if (!org) return NextResponse.json({ error: "unavailable" }, { status: 404 });
  const visitor = visitorBucket(clientIp(request));
  // Sin IP confiable (proxy mal configurado) todos compartirían una cubeta de 6/h: se avisa y se usa un cupo mayor.
  if (visitor === "unknown") console.warn("[workshop/inquiry] sin IP de cliente confiable; revisa X-Real-IP del proxy");
  let body: unknown;
  try { body = await smallJson(request); }
  catch { body = null; }
  const parsed = wolfInquirySchema.safeParse(body);
  // Un reintento del mismo envío (respuesta perdida) no gasta cupo: ya existe y no crea nada.
  if (parsed.success && await prisma.workshopLeadRequest.findUnique({ where: { organizationId_requestKey: { organizationId: org.id, requestKey: parsed.data.requestKey } }, select: { id: true } })) {
    return NextResponse.json({ success: true });
  }
  // El cupo por visitante se cobra también a envíos inválidos o del honeypot, antes de cualquier escritura.
  const limit = await checkRateLimit(`workshop-wolf-inquiry:${org.id}:${visitor}`, { limit: visitor === "unknown" ? 30 : 6, windowMs: HOUR });
  if (!limit.allowed) return limited(limit.retryAfterSeconds);
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (parsed.data.website) return NextResponse.json({ success: true });
  // Mismo número: máximo 5 solicitudes al día (cubre varios autos de una familia, frena repeticiones).
  const phone = phoneKey(normalizeWhatsapp(parsed.data.phone));
  if (phone) {
    const phoneLimit = await checkRateLimit(`workshop-wolf-inquiry-phone:${org.id}:${phone}`, { limit: 5, windowMs: DAY });
    if (!phoneLimit.allowed) return limited(phoneLimit.retryAfterSeconds);
  }
  const organizationLimit = await checkRateLimit(`workshop-wolf-inquiry-total:${org.id}`, { limit: 120, windowMs: HOUR });
  if (!organizationLimit.allowed) {
    console.error(`[workshop/inquiry] tope por organización alcanzado (${org.id}); posible abuso desde varias IPs`);
    return limited(organizationLimit.retryAfterSeconds);
  }
  try {
    const result = await submitWolfInquiry(org.id, parsed.data);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: "capacity" }, { status: 422 });
    await recordSiteFailure(org.id, "cotizar");
    console.error("[workshop/inquiry]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "server" }, { status: 500 });
  }
}
