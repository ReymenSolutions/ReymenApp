import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { ingestWebhookEvent } from "@/lib/webhook-ingest";
import { isTimestampFresh, verifyWebhookSignature } from "@/lib/webhook-validator";
import { handleInboundWhatsapp, optMessage } from "@/lib/workshop/appointment-whatsapp";

// Mensajes de WhatsApp que n8n no manda solo al Inbox: botones y textos del dueño, y BAJA o ALTA de un cliente. Siempre exige la
// firma con la llave de la organización, también fuera de producción. Contesta qué responder, si hay algo que responder.

const MAX_BODY_BYTES = 4 * 1024;
const bodySchema = z.object({
  from: z.string().min(8).max(40),
  messageSid: z.string().regex(/^[A-Za-z0-9]{10,64}$/),
  button: z.string().min(1).max(200).optional(),
  text: z.string().max(500).optional(),
}).strict().refine((b) => b.button || b.text);
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return reply({ error: "too_large" }, 413);
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return reply({ error: "too_large" }, 413);
  const organizationId = req.headers.get("x-reymen-orgid") ?? "", timestamp = req.headers.get("x-reymen-timestamp") ?? "", signature = req.headers.get("x-reymen-signature") ?? "";
  const org = organizationId ? await prisma.organization.findUnique({ where: { id: organizationId }, select: { isActive: true, n8nWebhookSecret: true } }) : null;
  if (!org?.n8nWebhookSecret || !isTimestampFresh(timestamp) || !verifyWebhookSignature(raw, signature, org.n8nWebhookSecret, timestamp)) return reply({ error: "unauthorized" }, 401);
  if (!org.isActive || !(await hasModule(organizationId, "WORKSHOP"))) return reply({ error: "unavailable" }, 403);
  const rate = await checkRateLimit(`webhook:workshop-whatsapp:${organizationId}`, { limit: 120, windowMs: 60_000 });
  if (!rate.allowed) return reply({ error: "rate_limited" }, 429);
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return reply({ error: "invalid" }, 400); }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return reply({ error: "invalid" }, 400);
  const { from, messageSid, button, text } = parsed.data;

  // Un mismo mensaje de WhatsApp cuenta una vez. No se guardan el texto ni la clave del botón. De una BAJA sí se guardan el
  // número y la hora: si falla, el reloj de reintentos la aplica después.
  const now = new Date(), opt = button ? null : optMessage(text);
  const result = await ingestWebhookEvent(
    { organizationId, source: "workshop-whatsapp", eventType: opt ? "whatsapp.opt" : "whatsapp.control", externalEventId: messageSid, replayKey: signature, payload: opt ? { kind: opt, phone: from, at: now.toISOString() } : { type: button ? "button" : "text" } },
    () => handleInboundWhatsapp({ organizationId, from, button, text, now }),
  );
  if (result.outcome === "failed") return reply({ error: "server" }, 503);
  if (result.outcome === "duplicate") return reply({ success: true, duplicate: true, whatsappReply: null });
  return reply({ success: true, outcome: result.result.outcome, whatsappReply: result.result.reply });
}
