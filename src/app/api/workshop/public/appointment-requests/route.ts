import { NextRequest, NextResponse } from "next/server";
import { recordSiteFailure } from "@/lib/workshop/bell";
import { z } from "zod";
import { clientIp } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { AppointmentRequestError, appointmentRequestSchema, chatBookingAvailable, getCustomerRequest, hasAppointmentRequest, requestAppointment, respondToAppointmentRequest, type AppointmentRequestErrorCode } from "@/lib/workshop/appointment-requests";
import { customerWhatsappEnabled } from "@/lib/workshop/appointment-whatsapp";
import { visitorBucket } from "@/lib/workshop/visitor-bucket";
import { SESSION_ID_RE, chatHandle, resolvePublicSite } from "@/lib/workshop/web-chat";

// Citas desde el chat de tallerwolf.com: pedir, consultar y responder a otra hora. Los horarios libres salen de
// /api/workshop/public/arrival-slots. Todo va por POST para que la sesión del chat no quede en los registros de acceso.

const HOUR = 3_600_000;
const MAX_BODY_BYTES = 8 * 1024;
const sessionId = z.string().regex(SESSION_ID_RE);
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), sessionId }).strict(),
  z.object({ action: z.literal("answer"), sessionId, requestId: z.string().min(1).max(64), version: z.number().int().min(1), accept: z.boolean() }).strict(),
  appointmentRequestSchema.extend({ action: z.literal("create"), /** Campo trampa. */ website: z.string().max(200).optional() }),
]);
const STATUS: Record<AppointmentRequestErrorCode, number> = {
  unavailable: 404, not_configured: 404, not_found: 404, invalid: 400, date_invalid: 400, capacity: 422,
  slot_unavailable: 409, active_request: 409, request_conflict: 409, contact_changed: 409, phone_limit: 429, stale: 409, past: 409,
};
const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

async function smallJson(request: NextRequest): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let text = "", size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(text + decoder.decode()); } catch { return null; }
}

/** El primer tope que se pasa, o null. En orden: lo que un visitante ya no puede mandar no descuenta del de todos. */
async function overLimit(limits: [key: string, limit: number, windowMs: number][]) {
  for (const [key, limit, windowMs] of limits) {
    const check = await checkRateLimit(`wolf-appointment-${key}`, { limit, windowMs });
    if (!check.allowed) return reply({ error: "rate_limited" }, 429, { "Retry-After": String(check.retryAfterSeconds ?? 60) });
  }
  return null;
}

export async function POST(request: NextRequest) {
  const target = await resolvePublicSite(request);
  if (target.rejected || target.site !== "wolf") return reply({ error: "origin" }, 403);
  const visitor = visitorBucket(clientIp(request));
  const flood = await overLimit([[`any:${visitor}`, 60, 60_000]]);
  if (flood) return flood;
  const parsed = bodySchema.safeParse(await smallJson(request));
  if (!parsed.success) return reply({ error: "invalid" }, 400);
  const body = parsed.data;

  try {
    if (!target.org) return reply({ error: "unavailable" }, 404);
    const orgId = target.org.id;
    // Ver, responder y cancelar no dependen del interruptor: apagarlo solo detiene las solicitudes nuevas.
    if (body.action === "status") return reply({ enabled: await chatBookingAvailable(), whatsappNotices: customerWhatsappEnabled(), request: await getCustomerRequest(orgId, chatHandle(body.sessionId)) });
    if (body.action === "answer") {
      const limited = await overLimit([[`answer:${visitor}`, 30, HOUR]]);
      return limited ?? reply({ request: await respondToAppointmentRequest({ organizationId: orgId, requesterHandle: chatHandle(body.sessionId), requestId: body.requestId, expectedVersion: body.version, accept: body.accept }) });
    }
    const { action: _action, website, ...data } = body;
    if (website) return reply({ request: null }); // bot: parece éxito y no se guarda nada
    // El tope por teléfono lo lleva el servicio, sobre solicitudes creadas.
    const repeated = await hasAppointmentRequest(orgId, chatHandle(data.sessionId), data.requestKey);
    const limited = repeated ? null : await overLimit([[`create:${visitor}`, 8, HOUR], ["total", 120, 24 * HOUR]]);
    return limited ?? reply(await requestAppointment(data));
  } catch (error) {
    if (error instanceof AppointmentRequestError) return reply({ error: error.code, ...error.details }, STATUS[error.code]);
    await recordSiteFailure(process.env.WORKSHOP_WOLF_ORG_ID, "chat");
    console.error("[wolf/appointment-requests] failed", error instanceof Error ? error.name : "error");
    return reply({ error: "server" }, 500);
  }
}
