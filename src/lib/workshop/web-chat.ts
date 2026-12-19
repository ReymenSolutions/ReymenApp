import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { messagePreview } from "@/lib/channels";
import { METRIC_KEYS, recordMetric } from "@/lib/metrics";
import { hasModule } from "@/lib/modules";
import { phoneKey } from "@/lib/phone";
import { withPlanCapacity } from "@/lib/plan-limits";
import { webOrg, wolfSiteOrigin } from "@/lib/public-api";
import { notifyInboundMessage } from "@/lib/push";
import { UserError } from "@/lib/user-error";
import { getWolfLandingOrg } from "@/lib/workshop/landing";

// Chat de tallerwolf.com. Usa el mismo endpoint que reymen.mx (/api/public/chat y /api/public/leads); aquí se decide a qué
// organización entra cada petición y cómo se guarda lo que escribe y deja el visitante.

type Tx = Prisma.TransactionClient;

/** Nombre que el chat pone a quien todavía no deja sus datos. */
export const ANONYMOUS_VISITOR = "Visitante web";
export const CHAT_SUBJECT = "Chat del sitio";
/** Versión del aviso de privacidad de tallerwolf.com que acepta quien deja sus datos en el chat. */
export const WOLF_PRIVACY_VERSION = "wolf-2026-12";
export const SESSION_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
export const chatHandle = (sessionId: string) => `web:${sessionId}`;
/** Llaves estables del mensaje del visitante y de su respuesta: un reintento encuentra ambos en vez de repetirlos. */
export const visitorMessageKey = (messageId: string) => `web:${messageId}`;
export const replyKey = (messageId: string) => `reply:${messageId}`;

type SiteOrg = { id: string; name: string } | null;
export type PublicSite = { rejected: true } | { rejected: false; site: "reymen" | "wolf"; org: SiteOrg };

/**
 * Organización de la petición, siempre fijada por el servidor. Wolf exige que coincidan su origen y el host que reporta su
 * proxy. Si solo coincide uno, o la petición no dice de qué sitio viene, se rechaza: nunca cae en otra organización.
 */
export async function resolvePublicSite(req: NextRequest): Promise<PublicSite> {
  const origin = req.headers.get("origin")?.replace(/\/$/, "");
  if (!origin) return { rejected: true };
  const wolf = wolfSiteOrigin();
  if (wolf) {
    const originIsWolf = origin === wolf;
    const hostIsWolf = req.headers.get("x-forwarded-host")?.trim().toLowerCase() === new URL(wolf).host;
    if (originIsWolf !== hostIsWolf) return { rejected: true };
    if (originIsWolf) return { rejected: false, site: "wolf", org: await getWolfLandingOrg() };
  }
  return { rejected: false, site: "reymen", org: await webOrg() };
}

// ── Citas: respuesta fija ────────────────────────────────────────────────────
// Los límites de palabra de JavaScript no reconocen acentos: se comprueban las letras vecinas.
const words = (alternatives: string) => new RegExp(`(?<!\\p{L})(?:${alternatives})(?!\\p{L})`, "iu");
const BOOKING = "citas?|agend\\p{L}*|reserv\\p{L}*|apart(?:ar\\p{L}*|ad[oa]s?|é|amos|ame|aste)|appointments?|book(?:ed|ing|ings)?|(?:re)?schedul\\p{L}*";
const VISITOR_ASKS = words(`${BOOKING}|(?:puedo|podr[ií]a|quiero|quisiera) (?:ir|pasar|llevar\\p{L}*|dejar\\p{L}*)|(?:me|nos) (?:atienden|reciben)|(?:can|could|may) i (?:come|bring|drop|stop)|fit me in`);
const AGENT_COMMITS = words(`${BOOKING}|(?:te|le|los|las) (?:espero|esperamos|atiendo|atendemos|recibo|recibimos|veo|vemos)|nos vemos|see you|expect(?:ing)? you|(?:you(?:'|’)?re|you are|all) set`);
const WHEN = "hoy|mañana|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|a las? \\d|\\d{1,2}(?::\\d{2})? ?[ap]\\.?m|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday";
const AGENT_INVITES = new RegExp(`(?<!\\p{L})(?:ven|vente|pasa|tr[aá]e\\p{L}*|(?:puedes|puede) (?:pasar|venir|traer\\p{L}*|llegar)|come|bring|stop by|drop)(?!\\p{L})[^.!?\\n]{0,60}(?:${WHEN})`, "iu");

/**
 * ¿Trata de citas? Ni agendar, ni negarse, ni decir si hay lugar le toca a la IA: en cuanto el tema aparece, en lo que
 * escribe el visitante o en lo que redactó la IA, se entrega APPOINTMENT_REPLY. Equivocarse de más solo manda a la agenda.
 */
export function isAboutAppointments(text: string, author: "visitor" | "agent"): boolean {
  return author === "visitor" ? VISITOR_ASKS.test(text) : AGENT_COMMITS.test(text) || AGENT_INVITES.test(text);
}
export const APPOINTMENT_REPLY = {
  es: "Para pedir una cita entra a «Agendar cita» en el menú de este sitio y elige día y hora. Por este chat no puedo agendar, cambiar ni confirmar citas: el taller confirma cada visita. Si es sobre una cita que ya pediste, toca «Hablar con una persona».",
  en: "To request an appointment, open “Book a visit” in this site’s menu and choose a day and time. I can’t book, change or confirm appointments in this chat: the shop confirms every visit. If this is about an appointment you already requested, tap “Talk to a person”.",
} as const;

// ── Conversación ─────────────────────────────────────────────────────────────

type Holder = { status: string; aiHandled: boolean; assignedToId: string | null };
/** Ya la lleva una persona: escalada, tomada o asignada. El asistente no contesta. */
export const heldByPerson = (c: Holder) => c.status !== "OPEN" || !c.aiHandled || !!c.assignedToId;

async function lockConversation(tx: Tx, organizationId: string, conversationId: string) {
  await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${conversationId} AND "organizationId" = ${organizationId} FOR UPDATE`;
  return tx.conversation.findFirstOrThrow({ where: { id: conversationId, organizationId } });
}

/**
 * Guarda la respuesta del asistente solo si la conversación sigue siendo suya. Redactar tarda: mientras tanto pudo tomarla
 * una persona, o un reintento pudo contestar antes. Devuelve lo que debe ver el visitante (null = lo atiende una persona).
 */
export async function saveAssistantReply(organizationId: string, conversationId: string, reply: string, messageId?: string): Promise<string | null> {
  const saved = await prisma.$transaction(async (tx) => {
    const conversation = await lockConversation(tx, organizationId, conversationId);
    if (messageId) {
      const earlier = await tx.message.findFirst({ where: { conversationId, externalId: replyKey(messageId) }, select: { content: true } });
      if (earlier) return { reply: earlier.content, created: false };
    }
    if (heldByPerson(conversation)) return { reply: null, created: false };
    const message = await tx.message.create({ data: { conversationId, role: "ASSISTANT", content: reply, externalId: messageId ? replyKey(messageId) : null } });
    await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: message.createdAt, lastMessagePreview: messagePreview(reply), lastMessageRole: "ASSISTANT" } });
    return { reply, created: true };
  });
  if (saved.created) await recordMetric(organizationId, METRIC_KEYS.MESSAGES_SENT);
  return saved.reply;
}

/** Pasa la conversación a una persona, una sola vez aunque lleguen varios intentos a la vez. */
export async function escalateChat(organizationId: string, conversationId: string, reason: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    if (heldByPerson(await lockConversation(tx, organizationId, conversationId))) return;
    await tx.conversation.update({ where: { id: conversationId }, data: { status: "ESCALATED", aiHandled: false, escalatedAt: new Date() } });
    await tx.message.create({ data: { conversationId, role: "SYSTEM", content: `El Agente IA pasó esta conversación a una persona: ${reason}` } });
  });
}

// ── WhatsApp que deja el visitante ───────────────────────────────────────────

type ChatContact = { sessionId: string; name: string; phone: string; consent: { contactForRequest: true; privacyVersion: string; at: string } };
const asObject = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const PENDING_CONTACT_KEY = "contact-pending";

/**
 * Contacto del CRM de una sesión del chat, con llave estable `webchat:<sesión>`. Si ya existe, se actualiza con el último
 * dato que dejó la persona, salvo que el equipo haya corregido el teléfono a mano. Nunca toca a otro contacto que tenga
 * ese teléfono: no está verificado, y el equipo puede fusionarlos. Devuelve null si no existe y no se puede crear.
 */
export async function upsertChatLead(tx: Tx, organizationId: string, linkedLeadId: string | null, contact: ChatContact, mayCreate: boolean): Promise<{ id: string; created: boolean } | null> {
  const externalId = `webchat:${contact.sessionId}`;
  const metadata = { channel: "webchat", chatPhone: contact.phone, consent: contact.consent };
  const keyed = await tx.lead.findFirst({ where: { organizationId, externalId }, select: { id: true, phone: true, metadata: true, deletedAt: true } });
  if (keyed && !keyed.deletedAt) {
    const previous = asObject(keyed.metadata);
    if (!keyed.phone || keyed.phone === previous.chatPhone) {
      await tx.lead.update({ where: { id: keyed.id }, data: { name: contact.name, phone: contact.phone, phoneKey: phoneKey(contact.phone), metadata: { ...previous, ...metadata } as Prisma.InputJsonValue } });
    }
    return { id: keyed.id, created: false };
  }
  // El equipo fusionó el contacto del chat con otro: se respeta ese y el dato nuevo queda en la conversación.
  if (linkedLeadId && (await tx.lead.findFirst({ where: { id: linkedLeadId, organizationId, deletedAt: null }, select: { id: true } }))) return { id: linkedLeadId, created: false };
  if (!mayCreate) return null;
  if (keyed) await tx.lead.update({ where: { id: keyed.id }, data: { externalId: null } });
  const lead = await tx.lead.create({
    // Aceptó que lo contacten por esta consulta, no seguimientos automáticos ni publicidad: doNotContact.
    data: { organizationId, externalId, name: contact.name, phone: contact.phone, phoneKey: phoneKey(contact.phone), source: "webchat", tags: ["workshop"], doNotContact: true, metadata: metadata as Prisma.InputJsonValue },
    select: { id: true },
  });
  return { id: lead.id, created: true };
}

/** Con cupo crea el contacto; si el plan está lleno repite la misma transacción sin crearlo. */
async function withOptionalLead<T>(organizationId: string, work: (tx: Tx, mayCreate: boolean) => Promise<T>): Promise<T> {
  if (await hasModule(organizationId, "CRM")) {
    try {
      return await withPlanCapacity(organizationId, "leads", (tx) => work(tx, true));
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
    }
  }
  return prisma.$transaction((tx) => work(tx, false));
}

/**
 * Guarda el WhatsApp del visitante en una sola transacción: mensaje en su conversación del Inbox, conversación para una
 * persona y contacto del CRM. Con el plan lleno la conversación queda como pendiente visible, con su teléfono y un aviso,
 * y reconcileChatContacts crea el contacto cuando haya cupo. Un reintento no duplica nada.
 */
export async function saveChatContact(
  organizationId: string,
  input: { sessionId: string; name: string; phone: string; message?: string; messageId?: string; privacyVersion: string }
): Promise<{ conversationId: string }> {
  const { sessionId, name, phone, message, messageId, privacyVersion } = input;
  const handle = chatHandle(sessionId);
  const digest = createHash("sha256").update(JSON.stringify([name, phone, message ?? ""])).digest("hex").slice(0, 32);
  const consent = { contactForRequest: true as const, privacyVersion, at: new Date().toISOString() };
  const hasCrm = await hasModule(organizationId, "CRM");

  const result = await withOptionalLead(organizationId, async (tx, mayCreate) => {
    // El mismo candado que usa la entrada del Inbox para esta identidad: no se crean dos conversaciones a la vez.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inbox:${organizationId}:webchat:${handle}`}))`;
    const found = await tx.conversation.findFirst({ where: { organizationId, channel: "webchat", contactHandle: handle, status: { in: ["OPEN", "ESCALATED"] } }, orderBy: { updatedAt: "desc" }, select: { id: true } });
    const { id: conversationId } = found ?? (await tx.conversation.create({ data: { organizationId, channel: "webchat", contactHandle: handle, contactName: name, subject: CHAT_SUBJECT }, select: { id: true } }));
    const conversation = await lockConversation(tx, organizationId, conversationId);

    const externalId = `contact:${digest}`;
    const repeated = await tx.message.findFirst({ where: { conversationId, externalId }, select: { id: true } });
    if (!repeated) {
      // Si el chat sí había guardado ese texto y solo se perdió la respuesta, no se escribe otra vez.
      const alreadySaved = !!messageId && !!(await tx.message.findFirst({ where: { conversationId, externalId: visitorMessageKey(messageId) }, select: { id: true } }));
      const content = `${message && !alreadySaved ? `${message}\n\n` : ""}Pidió que lo contacten por WhatsApp. Nombre: ${name}. WhatsApp: ${phone}`;
      const created = await tx.message.create({ data: { conversationId, role: "USER", externalId, content, metadata: { chatContact: { name, phone, consent } } } });
      await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: created.createdAt, lastMessagePreview: messagePreview(content), lastMessageRole: "USER", unreadCount: { increment: 1 }, archivedAt: null } });
    }

    const lead = await upsertChatLead(tx, organizationId, conversation.leadId, { sessionId, name, phone, consent }, mayCreate);
    await tx.conversation.update({
      where: { id: conversationId },
      data: {
        status: "ESCALATED", aiHandled: false, escalatedAt: conversation.escalatedAt ?? new Date(),
        contactName: name, contactPhone: phone, phoneKey: phoneKey(phone), leadId: lead?.id ?? null,
      },
    });
    if (!lead && hasCrm && !(await tx.message.findFirst({ where: { conversationId, externalId: PENDING_CONTACT_KEY }, select: { id: true } }))) {
      await tx.message.create({ data: { conversationId, role: "SYSTEM", externalId: PENDING_CONTACT_KEY, content: `Contacto pendiente: ${name}, ${phone}. No se pudo agregar al CRM porque el plan llegó a su límite de contactos. Se agregará solo cuando haya espacio; mientras tanto, atiéndelo desde aquí.` } });
    }
    return { conversationId, isNew: !repeated, leadCreated: !!lead?.created };
  });

  if (result.leadCreated) await recordMetric(organizationId, METRIC_KEYS.LEADS_CAPTURED);
  if (result.isNew) {
    await recordMetric(organizationId, METRIC_KEYS.MESSAGES_RECEIVED);
    await notifyInboundMessage(organizationId, result.conversationId);
  }
  return { conversationId: result.conversationId };
}

/** Crea los contactos que quedaron pendientes por cupo. Lo llama el reloj cada 5 minutos; solo revisa la organización de Wolf. */
export async function reconcileChatContacts(opts: { organizationId?: string; limit?: number } = {}): Promise<number> {
  const org = await getWolfLandingOrg();
  if (!org || (opts.organizationId && opts.organizationId !== org.id) || !(await hasModule(org.id, "CRM"))) return 0;
  const pending = await prisma.conversation.findMany({
    where: { organizationId: org.id, channel: "webchat", leadId: null, contactPhone: { not: null }, contactHandle: { startsWith: "web:" } },
    orderBy: { createdAt: "asc" }, take: opts.limit ?? 50, select: { id: true },
  });
  let done = 0;
  for (const { id } of pending) {
    try {
      const created = await withPlanCapacity(org.id, "leads", async (tx) => {
        const conversation = await lockConversation(tx, org.id, id);
        if (conversation.leadId || !conversation.contactPhone || !conversation.contactHandle) return false;
        // El permiso se toma del mensaje donde lo dio; sin él no se crea nada.
        const source = await tx.message.findFirst({ where: { conversationId: id, role: "USER", externalId: { startsWith: "contact:" } }, orderBy: { createdAt: "desc" }, select: { metadata: true } });
        const contact = asObject(asObject(source?.metadata).chatContact) as Partial<ChatContact>;
        if (!contact.name || !contact.phone || !contact.consent) return false;
        const lead = await upsertChatLead(tx, org.id, null, { sessionId: conversation.contactHandle.slice(4), name: contact.name, phone: contact.phone, consent: contact.consent }, true);
        await tx.conversation.update({ where: { id }, data: { leadId: lead!.id } });
        await tx.message.create({ data: { conversationId: id, role: "SYSTEM", content: "El contacto pendiente ya se agregó al CRM." } });
        return lead!.created;
      });
      if (created) {
        done++;
        await recordMetric(org.id, METRIC_KEYS.LEADS_CAPTURED);
      }
    } catch (error) {
      if (error instanceof UserError) break; // sigue sin cupo
      throw error;
    }
  }
  return done;
}
