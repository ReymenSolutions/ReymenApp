import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { hasModule } from "@/lib/modules";
import { getChannelMode } from "@/lib/agent-mode";
import { isDraftProviderConfigured } from "@/lib/ai-draft";
import { customerNeedsHuman } from "@/lib/ai/human-request";
import { previewAgentReply } from "@/lib/ai-auto-reply";
import { AiBudgetError } from "@/lib/ai/budget";
import { processConversationEvent } from "@/lib/webhook-processors";
import { ipLimited, jsonWithCors, originRejected, preflight } from "@/lib/public-api";
import { visitorBucket } from "@/lib/workshop/visitor-bucket";
import { appointmentText, catalogIdOf, chooseChatReply } from "@/lib/workshop/chat-catalog";
import { liveChatText } from "@/lib/workshop/chat-live";
import { chatAppointmentState } from "@/lib/workshop/appointment-requests";
import { ANONYMOUS_VISITOR, CHAT_SUBJECT, SESSION_ID_RE, chatHandle, escalateChat, heldByPerson, linkSessionContact, replyKey, resolvePublicSite, saveAssistantReply, savedTopic, visitorMessageKey, type SavedReply } from "@/lib/workshop/web-chat";

export const OPTIONS = preflight;

const HOUR = 60 * 60 * 1000;
const MAX_MESSAGES_PER_SESSION = 20;
/** Topes por hora del chat de Wolf: de todos juntos y de un solo visitante, para que nadie agote el de los demás. */
const WOLF_MESSAGES_PER_HOUR = 240;
const WOLF_VISITOR_MESSAGES_PER_HOUR = 40;

const schema = z.object({
  sessionId: z.string().trim().regex(SESSION_ID_RE),
  message: z.string().trim().min(1).max(500),
  /** Lo genera el navegador y se repite al reintentar. Opcional: las versiones anteriores del sitio no lo mandan. */
  messageId: z.string().regex(SESSION_ID_RE).optional(),
  lang: z.enum(["es", "en"]).optional(),
});

const HANDOFF = "Para atenderte mejor, una persona del equipo te contactará. Déjanos tu WhatsApp o correo en el formulario y te escribimos.";

/**
 * Chat del sitio → canal "webchat" del Inbox de Reymen. Responde el Agente IA con las mismas reglas y guardarraíles del
 * modo Automático; si duda, se agota la IA o el visitante pide a una persona, la conversación pasa a ESCALATED y el
 * visitante recibe `handoff: true`. Nunca depende de n8n: la respuesta se genera y se guarda aquí.
 *
 * Atiende a reymen.mx y a tallerwolf.com; el origen decide la organización. En Wolf la IA no redacta: con el canal en
 * Automático elige una respuesta de un catálogo aprobado (chat-catalog.ts) y el servidor entrega ese texto; en cualquier
 * otro caso atiende una persona. El visitante no ocupa cupo de contactos hasta que deja sus datos.
 */
export async function POST(req: NextRequest) {
  const rejected = originRejected(req);
  if (rejected) return rejected;
  const limited = await ipLimited(req, "chat", 20, 10 * 60 * 1000);
  if (limited) return limited;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonWithCors(req, { error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return jsonWithCors(req, { error: "Invalid data" }, { status: 400 });
  const { sessionId, message, messageId, lang = "es" } = parsed.data;

  const tooMany = (retryAfterSeconds?: number) => jsonWithCors(req, { error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds ?? 60) } });
  const bySession = await checkRateLimit(`public:chat-session:${sessionId}`, { limit: 15, windowMs: HOUR });
  if (!bySession.allowed) return tooMany(bySession.retryAfterSeconds);

  const target = await resolvePublicSite(req);
  if (target.rejected) return jsonWithCors(req, { error: "Origin not allowed" }, { status: 403 });
  const { org, site } = target;
  if (!org) return jsonWithCors(req, { error: "Not configured" }, { status: 503 });
  const wolf = site === "wolf";
  const mode = await getChannelMode(org.id, "webchat");
  if (!(await hasModule(org.id, "AI_WHATSAPP")) || mode === "OFF" || !isDraftProviderConfigured()) {
    return jsonWithCors(req, { error: "Chat unavailable" }, { status: 503 });
  }

  // Última puerta: en Wolf solo sale un texto del catálogo o uno que armó el servidor con los datos del taller, aunque lo guardado en la conversación dijera otra cosa.
  const approvedTopic = (saved: SavedReply) => catalogIdOf(saved.reply) ?? saved.topic;
  const answer = (saved: SavedReply | null) => {
    const reply = saved?.reply ?? null, topic = wolf && saved ? approvedTopic(saved) : null;
    if (reply === null || (wolf && !topic)) return jsonWithCors(req, { reply: null, handoff: true, notice: HANDOFF });
    return jsonWithCors(req, { reply, handoff: false, ...(topic ? { topic } : {}) });
  };
  /** Entrega lo guardado. Si ya no es un texto aprobado, la conversación pasa de verdad a una persona, no solo en pantalla. */
  const settle = async (conversationId: string, saved: SavedReply | null) => {
    if (wolf && saved && !approvedTopic(saved)) await escalateChat(org.id, conversationId, "la respuesta guardada ya no está entre las aprobadas");
    return answer(saved);
  };
  const identity = { organizationId: org.id, channel: "webchat", contactHandle: chatHandle(sessionId) };

  // Reintento de un mensaje que sí llegó: se devuelve la misma respuesta, sin gastar cupos ni IA.
  const prior = messageId
    ? await prisma.message.findFirst({ where: { externalId: visitorMessageKey(messageId), conversation: identity }, select: { content: true, conversationId: true } })
    : null;
  if (prior) {
    if (prior.content !== message) return jsonWithCors(req, { error: "Message id reused" }, { status: 409 });
    const reply = await prisma.message.findFirst({ where: { conversationId: prior.conversationId, externalId: replyKey(messageId!) }, select: { content: true, metadata: true } });
    if (reply) return settle(prior.conversationId, { reply: reply.content, topic: savedTopic(reply.metadata) });
  }

  if (wolf && !prior) {
    // Primero el del visitante: lo que él ya no puede mandar no descuenta del tope de todos.
    const visitor = await checkRateLimit(`public:chat-visitor:${org.id}:${visitorBucket(clientIp(req))}`, { limit: WOLF_VISITOR_MESSAGES_PER_HOUR, windowMs: HOUR });
    if (!visitor.allowed) return tooMany(visitor.retryAfterSeconds);
    const total = await checkRateLimit(`public:chat-org:${org.id}`, { limit: WOLF_MESSAGES_PER_HOUR, windowMs: HOUR });
    if (!total.allowed) return tooMany(total.retryAfterSeconds);
  }

  const existing = prior
    ? await prisma.conversation.findFirst({ where: { ...identity, id: prior.conversationId }, select: { id: true, status: true, aiHandled: true, assignedToId: true, contactPhone: true } })
    : await prisma.conversation.findFirst({ where: { ...identity, status: { in: ["OPEN", "ESCALATED"] } }, select: { id: true, status: true, aiHandled: true, assignedToId: true, contactPhone: true } });
  if (!prior && existing && !heldByPerson(existing) && (await prisma.message.count({ where: { conversationId: existing.id, role: "USER" } })) >= MAX_MESSAGES_PER_SESSION) {
    return jsonWithCors(req, { error: "Session limit reached" }, { status: 429 });
  }

  // Contesta este endpoint, así que el mensaje no entra también a la cola automática: antes, si el reloj pasaba mientras la
  // IA redactaba, el visitante recibía dos respuestas. En Wolf el visitante es anónimo hasta que deja sus datos.
  const { conversationId } = await processConversationEvent(
    { ...(existing ? { conversationId: existing.id } : { contactHandle: identity.contactHandle, contactName: ANONYMOUS_VISITOR, subject: CHAT_SUBJECT }), channel: "webchat", message: { role: "USER", content: message, externalId: messageId ? visitorMessageKey(messageId) : undefined } },
    org.id,
    undefined,
    { answeredByCaller: true, anonymous: wolf }
  );
  if (wolf && !existing?.contactPhone) await linkSessionContact(org.id, conversationId, identity.contactHandle);
  if (existing && heldByPerson(existing)) return answer(null);

  const escalate = async (reason: string) => {
    await escalateChat(org.id, conversationId, reason);
    return answer(null);
  };
  const deliver = async (reply: string, topic?: string) => settle(conversationId, await saveAssistantReply(org.id, conversationId, reply, messageId, topic));

  if (wolf && mode !== "AUTO") return escalate("el canal está en modo Sugerir; responde una persona");
  if (wolf && (customerNeedsHuman(message) || /\b(talk to a person|no frena\w*|sin frenos|brakes? fail\w*|peligro|incendio|humo|smoke|angry|upset|molest[oa]|enojad[oa]|furios[oa])\b/i.test(message))) return escalate("el cliente pidió a una persona o trae un tema delicado");

  const history = await prisma.message.findMany({ where: { conversationId, role: { in: ["USER", "ASSISTANT"] } }, orderBy: { createdAt: "desc" }, take: 20, select: { role: true, content: true } });
  const turns = history.reverse() as { role: "USER" | "ASSISTANT"; content: string }[];
  if (wolf) {
    const choice = await chooseChatReply(org.id, conversationId, turns);
    if (choice.action === "handoff") return escalate(choice.reason);
    if (choice.id === "appointment") return deliver(appointmentText(await chatAppointmentState(org.id, identity.contactHandle), lang));
    const live = await liveChatText(org.id, choice.id, message, lang);
    return live ? deliver(live.text, catalogIdOf(live.text) ? undefined : live.topic) : escalate("el taller no tiene guardado su horario");
  }

  let outcome;
  try {
    outcome = await previewAgentReply(org.id, turns, "webchat");
  } catch (err) {
    return escalate(err instanceof AiBudgetError ? "el Agente IA está en pausa: se agotó la capacidad de IA del periodo" : "el Agente IA no pudo responder");
  }
  if (outcome.action === "escalate") return escalate(outcome.reason);
  return deliver(outcome.reply);
}

export function GET(req: NextRequest) {
  return jsonWithCors(req, { error: "Method not allowed" }, { status: 405 });
}
