import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { messagePreview } from "@/lib/channels";
import { phoneContact, sameName } from "./customers";
import { taskForEscalation } from "./auto-tasks";
import { METRIC_KEYS, recordMetric } from "@/lib/metrics";
import { hasModule } from "@/lib/modules";
import { phoneKey } from "@/lib/phone";
import { withPlanCapacity } from "@/lib/plan-limits";
import { isReymenOrigin, webOrg, wolfSiteOrigin } from "@/lib/public-api";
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
  const host = req.headers.get("x-forwarded-host")?.trim().toLowerCase() ?? null;
  const wolf = wolfSiteOrigin();
  if (wolf) {
    const originIsWolf = origin === wolf;
    const hostIsWolf = host === new URL(wolf).host;
    if (originIsWolf !== hostIsWolf) return { rejected: true };
    if (originIsWolf) return { rejected: false, site: "wolf", org: await getWolfLandingOrg() };
  }
  if (!isReymenOrigin(origin, host)) return { rejected: true };
  return { rejected: false, site: "reymen", org: await webOrg() };
}

// ── Conversación ─────────────────────────────────────────────────────────────

type Holder = { status: string; aiHandled: boolean; assignedToId: string | null };
/** Ya la lleva una persona: escalada, tomada o asignada. El asistente no contesta. */
export const heldByPerson = (c: Holder) => c.status !== "OPEN" || !c.aiHandled || !!c.assignedToId;

async function lockConversation(tx: Tx, organizationId: string, conversationId: string) {
  await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${conversationId} AND "organizationId" = ${organizationId} FOR UPDATE`;
  return tx.conversation.findFirstOrThrow({ where: { id: conversationId, organizationId } });
}

/** `topic`: el tema que puso el servidor al armar la respuesta. Sin él, el texto solo vale si está en el catálogo. */
export type SavedReply = { reply: string; topic: string | null };
export const savedTopic = (metadata: unknown): string | null => { const topic = asObject(metadata).chatTopic; return typeof topic === "string" ? topic : null; };

/**
 * Guarda la respuesta del asistente solo si la conversación sigue siendo suya. Redactar tarda: mientras tanto pudo tomarla
 * una persona, o un reintento pudo contestar antes. Devuelve lo que debe ver el visitante (null = lo atiende una persona).
 */
export async function saveAssistantReply(organizationId: string, conversationId: string, reply: string, messageId?: string, topic?: string): Promise<SavedReply | null> {
  const saved = await prisma.$transaction(async (tx) => {
    const conversation = await lockConversation(tx, organizationId, conversationId);
    if (messageId) {
      const earlier = await tx.message.findFirst({ where: { conversationId, externalId: replyKey(messageId) }, select: { content: true, metadata: true } });
      if (earlier) return { saved: { reply: earlier.content, topic: savedTopic(earlier.metadata) }, created: false };
    }
    if (heldByPerson(conversation)) return { saved: null, created: false };
    const message = await tx.message.create({ data: { conversationId, role: "ASSISTANT", content: reply, externalId: messageId ? replyKey(messageId) : null, ...(topic ? { metadata: { chatTopic: topic } } : {}) } });
    await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: message.createdAt, lastMessagePreview: messagePreview(reply), lastMessageRole: "ASSISTANT" } });
    return { saved: { reply, topic: topic ?? null }, created: true };
  });
  if (saved.created) await recordMetric(organizationId, METRIC_KEYS.MESSAGES_SENT);
  return saved.saved;
}

/** Pasa la conversación a una persona, una sola vez aunque lleguen varios intentos a la vez. */
export async function escalateChat(organizationId: string, conversationId: string, reason: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    if (heldByPerson(await lockConversation(tx, organizationId, conversationId))) return;
    await tx.conversation.update({ where: { id: conversationId }, data: { status: "ESCALATED", aiHandled: false, escalatedAt: new Date() } });
    await tx.message.create({ data: { conversationId, role: "SYSTEM", content: `El Agente IA pasó esta conversación a una persona: ${reason}` } });
  });
  await taskForEscalation(organizationId, conversationId);
}

// ── WhatsApp que deja el visitante ───────────────────────────────────────────

/** El navegador reutilizó el identificador de un envío con datos distintos. */
export class ChatOperationReused extends Error {}

type ChatContact = { sessionId: string; name: string; phone: string; consent: { contactForRequest: true; privacyVersion: string; at: string } };
const asObject = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const PENDING_CONTACT_KEY = "contact-pending";

type KeptContact = { name: string | null; phone: string | null };
/** `kept`: los datos nuevos no se aplicaron, porque el contacto tiene una cita en pie; trae los que siguen vigentes. */
type ChatLead = { id: string; created: boolean; kept?: KeptContact };

/** Con una solicitud abierta o una cita por atender, otro nombre u otro número pueden ser de otra persona. */
async function keepForAppointment(tx: Tx, organizationId: string, lead: KeptContact & { id: string }, contact: ChatContact, now: Date): Promise<KeptContact | undefined> {
  if (lead.name === contact.name && lead.phone === contact.phone) return undefined;
  const held = await tx.appointment.findFirst({ where: { organizationId, leadId: lead.id, endTime: { gt: now }, status: { in: ["PENDING_APPROVAL", "SCHEDULED", "CONFIRMED"] } }, select: { id: true } });
  return held ? { name: lead.name, phone: lead.phone } : undefined;
}

/** Para el equipo: alguien dejó otros datos en el chat de una persona que tiene una cita en pie. */
export async function noteKeptContact(tx: Tx, conversationId: string, key: string, kept: KeptContact, name: string, phone: string, at = new Date()) {
  await tx.message.create({ data: { conversationId, role: "SYSTEM", externalId: `kept:${key}`, createdAt: at, content: `Dejaron otros datos en este chat: ${name}, ${phone}. Puede ser otra persona. El contacto sigue como ${[kept.name, kept.phone].filter(Boolean).join(", ") || "estaba"} porque ya estaba en el CRM con ese teléfono o tiene una cita en pie; confírmalo antes de cambiarlo.` } });
}

/**
 * Contacto del CRM de una sesión del chat, con llave estable `webchat:<sesión>`. Si ya existe, se actualiza con el último
 * dato que dejó la persona, salvo que el equipo haya corregido el teléfono a mano o que tenga una cita en pie. Si el
 * teléfono ya es de otro contacto se liga a él sin cambiarle nada. Null = no existe y no se puede crear.
 */
export async function upsertChatLead(tx: Tx, organizationId: string, linkedLeadId: string | null, contact: ChatContact, mayCreate: boolean, now = new Date()): Promise<ChatLead | null> {
  const externalId = `webchat:${contact.sessionId}`;
  const metadata = { channel: "webchat", chatPhone: contact.phone, consent: contact.consent };
  const keyed = await tx.lead.findFirst({ where: { organizationId, externalId }, select: { id: true, name: true, phone: true, metadata: true, deletedAt: true } });
  if (keyed && !keyed.deletedAt) {
    const kept = await keepForAppointment(tx, organizationId, keyed, contact, now);
    if (kept) return { id: keyed.id, created: false, kept };
    const previous = asObject(keyed.metadata);
    if (!keyed.phone || keyed.phone === previous.chatPhone) {
      await tx.lead.update({ where: { id: keyed.id }, data: { name: contact.name, phone: contact.phone, phoneKey: phoneKey(contact.phone), metadata: { ...previous, ...metadata } as Prisma.InputJsonValue } });
    }
    return { id: keyed.id, created: false };
  }
  // El equipo fusionó el contacto del chat con otro: se respeta ese y el dato nuevo queda en la conversación.
  const linked = linkedLeadId ? await tx.lead.findFirst({ where: { id: linkedLeadId, organizationId, deletedAt: null }, select: { id: true, name: true, phone: true } }) : null;
  if (linked && (keyed?.deletedAt || !phoneKey(contact.phone) || phoneKey(linked.phone) === phoneKey(contact.phone))) return { id: linked.id, created: false, kept: await keepForAppointment(tx, organizationId, linked, contact, now) };
  // Ese teléfono ya es de alguien del CRM: la solicitud se liga a su ficha y no se crea otra. El teléfono no está verificado,
  // así que la ficha no se cambia; si dejó otro nombre, queda anotado para el equipo.
  const same = await phoneContact(tx, organizationId, contact.name, contact.phone);
  if (same) return { id: same.id, created: false, ...(sameName(same.name, contact.name) ? {} : { kept: { name: same.name, phone: same.phone } }) };
  if (!mayCreate) return null;
  if (keyed) await tx.lead.update({ where: { id: keyed.id }, data: { externalId: null } });
  const lead = await tx.lead.create({
    // Aceptó que lo contacten por esta consulta, no seguimientos automáticos ni publicidad: doNotContact.
    data: { organizationId, externalId, name: contact.name, phone: contact.phone, phoneKey: phoneKey(contact.phone), source: "webchat", tags: ["workshop"], doNotContact: true, metadata: metadata as Prisma.InputJsonValue },
    select: { id: true },
  });
  return { id: lead.id, created: true };
}

type ContactEntry = { conversationId: string; externalId: string | null; version: number; name: string; phone: string; consent: ChatContact["consent"]; /** Su conversación sigue abierta o escalada. */ open: boolean };

/** Lo que ha dejado una sesión, del dato vigente al más viejo. La versión la asignó el servidor al guardarlo. */
export async function contactHistory(tx: Tx, organizationId: string, handle: string): Promise<ContactEntry[]> {
  const rows = await tx.message.findMany({
    where: { role: "USER", externalId: { startsWith: "contact:" }, conversation: { organizationId, channel: "webchat", contactHandle: handle } },
    orderBy: { createdAt: "desc" }, select: { conversationId: true, externalId: true, metadata: true, conversation: { select: { status: true } } },
  });
  return rows
    .map((row) => {
      const saved = asObject(asObject(row.metadata).chatContact) as Omit<ContactEntry, "conversationId" | "externalId" | "open">;
      return { ...saved, version: Number.isInteger(saved.version) ? saved.version : 0, conversationId: row.conversationId, externalId: row.externalId, open: ["OPEN", "ESCALATED"].includes(row.conversation.status) };
    })
    .filter((entry) => entry.name && entry.phone && entry.consent)
    .sort((a, b) => b.version - a.version);
}

/** `conflict`: no se aplicó, porque ya había un dato más reciente que esa pantalla no conocía. La persona debe confirmarlo. */
export type ContactResult = { status: "saved"; version: number; conversationId: string } | { status: "conflict"; version: number; phoneEnding: string };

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
 * y reconcileChatContacts crea el contacto cuando haya cupo.
 *
 * Cada envío trae su llave (`operationId`) y la versión del contacto que veía esa pantalla. Si ya hay una más nueva con otros
 * datos (otra pestaña, o un reintento atrasado), no se aplica y responde `conflict`; el número queda anotado para el equipo.
 */
export async function saveChatContact(
  organizationId: string,
  input: { sessionId: string; name: string; phone: string; message?: string; messageId?: string; operationId: string; contactVersion: number; privacyVersion: string }
): Promise<ContactResult> {
  const { sessionId, name, phone, message, messageId, operationId, contactVersion, privacyVersion } = input;
  const handle = chatHandle(sessionId);
  const consent = { contactForRequest: true as const, privacyVersion, at: new Date().toISOString() };
  const hasCrm = await hasModule(organizationId, "CRM");

  const saved = await withOptionalLead(organizationId, async (tx, mayCreate) => {
    // El mismo candado que usa la entrada del Inbox para esta identidad: no se crean dos conversaciones a la vez.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inbox:${organizationId}:webchat:${handle}`}))`;
    const externalId = `contact:${operationId}`;
    const history = await contactHistory(tx, organizationId, handle);
    const current = history.at(0);
    const version = current?.version ?? 0;
    const isCurrent = current?.name === name && current.phone === phone;
    const repeated = history.find((entry) => entry.externalId === externalId);
    if (repeated && (repeated.name !== name || repeated.phone !== phone)) throw new ChatOperationReused();
    // Con la conversación ya cerrada no basta con decir que sí: se guarda de nuevo, para abrir otra y avisar al equipo.
    if (current?.open && isCurrent && (repeated || (contactVersion !== version && !message))) return { result: { status: "saved" as const, version, conversationId: current.conversationId }, isNew: false, leadCreated: false };
    const found = await tx.conversation.findFirst({ where: { organizationId, channel: "webchat", contactHandle: handle, status: { in: ["OPEN", "ESCALATED"] } }, orderBy: { updatedAt: "desc" }, select: { id: true } });
    if (current && !isCurrent && (repeated || contactVersion !== version)) {
      const note = `unconfirmed:${operationId}`;
      const notedIn = found?.id ?? current.conversationId;
      if (!repeated && !(await tx.message.findFirst({ where: { conversationId: notedIn, externalId: note }, select: { id: true } }))) {
        await tx.message.create({ data: { conversationId: notedIn, role: "SYSTEM", externalId: note, content: `El visitante escribió otro WhatsApp sin confirmarlo: ${name}, ${phone}. Sigue vigente ${current.phone}.${message ? `\nSu mensaje: ${message}` : ""}` } });
      }
      return { result: { status: "conflict" as const, version, phoneEnding: current.phone.slice(-4) }, isNew: false, leadCreated: false };
    }
    const { id: conversationId } = found ?? (await tx.conversation.create({ data: { organizationId, channel: "webchat", contactHandle: handle, contactName: name, subject: CHAT_SUBJECT }, select: { id: true } }));
    const conversation = await lockConversation(tx, organizationId, conversationId);

    // Si el chat sí había guardado ese texto y solo se perdió la respuesta, no se escribe otra vez.
    const alreadySaved = !!messageId && !!(await tx.message.findFirst({ where: { conversationId, externalId: visitorMessageKey(messageId) }, select: { id: true } }));
    const content = `${message && !alreadySaved ? `${message}\n\n` : ""}Pidió que lo contacten por WhatsApp. Nombre: ${name}. WhatsApp: ${phone}`;
    const created = await tx.message.create({ data: { conversationId, role: "USER", externalId, content, metadata: { chatContact: { name, phone, consent, version: version + 1 } } } });
    await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: created.createdAt, lastMessagePreview: messagePreview(content), lastMessageRole: "USER", unreadCount: { increment: 1 }, archivedAt: null } });

    const lead = await upsertChatLead(tx, organizationId, conversation.leadId, { sessionId, name, phone, consent }, mayCreate);
    if (lead?.kept) await noteKeptContact(tx, conversationId, operationId, lead.kept, name, phone);
    const shown = lead?.kept ?? { name, phone };
    await tx.conversation.update({
      where: { id: conversationId },
      data: {
        status: "ESCALATED", aiHandled: false, escalatedAt: conversation.escalatedAt ?? new Date(),
        contactName: shown.name, contactPhone: shown.phone, phoneKey: phoneKey(shown.phone), leadId: lead?.id ?? null,
      },
    });
    if (!lead && hasCrm && !(await tx.message.findFirst({ where: { conversationId, externalId: PENDING_CONTACT_KEY }, select: { id: true } }))) {
      await tx.message.create({ data: { conversationId, role: "SYSTEM", externalId: PENDING_CONTACT_KEY, content: `Contacto pendiente: ${name}, ${phone}. No se pudo agregar al CRM porque el plan llegó a su límite de contactos. Se agregará solo cuando haya espacio; mientras tanto, atiéndelo desde aquí.` } });
    }
    return { result: { status: "saved" as const, version: version + 1, conversationId }, isNew: true, leadCreated: !!lead?.created };
  });

  if (saved.leadCreated) await recordMetric(organizationId, METRIC_KEYS.LEADS_CAPTURED);
  if (saved.isNew && saved.result.status === "saved") {
    await recordMetric(organizationId, METRIC_KEYS.MESSAGES_RECEIVED);
    await taskForEscalation(organizationId, saved.result.conversationId);
    await notifyInboundMessage(organizationId, saved.result.conversationId);
  }
  return saved.result;
}

/**
 * El equipo cerró la conversación y el visitante volvió a escribir en la misma pestaña: la nueva conversación hereda el
 * contacto de su sesión con los datos que tenga hoy, que el equipo pudo corregir; aquí solo se leen. Sin esto el taller recibiría un «Visitante web» sin a dónde
 * escribirle, aunque en la ventana se le prometió que le escribirán.
 */
export async function linkSessionContact(organizationId: string, conversationId: string, handle: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inbox:${organizationId}:webchat:${handle}`}))`;
    const [contact] = await contactHistory(tx, organizationId, handle);
    if (!contact || (await lockConversation(tx, organizationId, conversationId)).contactPhone) return;
    const previous = await tx.conversation.findFirst({ where: { id: contact.conversationId, organizationId }, select: { leadId: true } });
    // No crea contactos: si el suyo sigue pendiente por cupo, reconcileChatContacts liga también esta conversación.
    const current = (where: Prisma.LeadWhereInput) => tx.lead.findFirst({ where: { ...where, organizationId, deletedAt: null }, select: { id: true, name: true, phone: true } });
    const lead = (await current({ externalId: `webchat:${handle.slice(4)}` })) ?? (previous?.leadId ? await current({ id: previous.leadId }) : null);
    const { name, phone } = lead ?? contact;
    await tx.conversation.update({ where: { id: conversationId }, data: { contactName: name, contactPhone: phone, phoneKey: phoneKey(phone), leadId: lead?.id ?? null } });
  });
}

/** Crea los contactos que quedaron pendientes por cupo. Lo llama el reloj cada 5 minutos; solo revisa la organización de Wolf. */
export async function reconcileChatContacts(opts: { organizationId?: string; limit?: number } = {}): Promise<number> {
  const org = await getWolfLandingOrg();
  if (!org || (opts.organizationId && opts.organizationId !== org.id) || !(await hasModule(org.id, "CRM"))) return 0;
  const pending = await prisma.conversation.findMany({
    where: { organizationId: org.id, channel: "webchat", leadId: null, contactPhone: { not: null }, contactHandle: { startsWith: "web:" },
      // Solo las que se pueden conciliar: una sin permiso guardado no ocupa lugar en el lote.
      messages: { some: { role: "USER", externalId: { startsWith: "contact:" } } } },
    orderBy: { createdAt: "asc" }, take: opts.limit ?? 50, select: { id: true },
  });
  let done = 0;
  for (const { id } of pending) {
    try {
      const created = await withPlanCapacity(org.id, "leads", async (tx) => {
        const conversation = await lockConversation(tx, org.id, id);
        if (conversation.leadId || !conversation.contactPhone || !conversation.contactHandle) return false;
        // El dato vigente y su permiso salen del envío más reciente; sin él no se crea nada.
        const [contact] = await contactHistory(tx, org.id, conversation.contactHandle);
        if (!contact) return false;
        const lead = await upsertChatLead(tx, org.id, null, { sessionId: conversation.contactHandle.slice(4), name: contact.name, phone: contact.phone, consent: contact.consent }, true);
        // Todas las conversaciones de esa sesión que esperaban el mismo contacto.
        await tx.conversation.updateMany({ where: { organizationId: org.id, channel: "webchat", contactHandle: conversation.contactHandle, leadId: null, contactPhone: { not: null } }, data: { leadId: lead!.id } });
        await tx.message.create({ data: { conversationId: id, role: "SYSTEM", content: "El contacto pendiente ya se agregó al CRM." } });
        return lead!.created;
      });
      if (created) {
        done++;
        await recordMetric(org.id, METRIC_KEYS.LEADS_CAPTURED);
      }
    } catch (error) {
      if (error instanceof UserError) break; // sigue sin cupo
      // Uno que falla no detiene a los demás; se reintenta en el siguiente ciclo.
      console.error("[workshop] chat contact reconciliation failed for one conversation", { conversationId: id });
    }
  }
  return done;
}

/** Más que cualquier espera del navegador (45 s): pasado esto ya nadie va a contestar ese mensaje. */
const UNANSWERED_AFTER_MS = 10 * 60 * 1000;

/**
 * Mensajes que se guardaron pero quedaron sin respuesta (se cayó el proceso y el visitante no reintentó): pasan a una
 * persona en vez de quedarse callados. Lo llama el reloj; solo revisa la organización de Wolf.
 */
export async function escalateUnansweredChats(now = new Date(), opts: { organizationId?: string; limit?: number } = {}): Promise<number> {
  const org = await getWolfLandingOrg();
  if (!org || (opts.organizationId && opts.organizationId !== org.id)) return 0;
  const silent = { organizationId: org.id, channel: "webchat", contactHandle: { startsWith: "web:" }, status: "OPEN" as const, aiHandled: true, assignedToId: null, lastMessageRole: "USER" as const, lastMessageAt: { lt: new Date(now.getTime() - UNANSWERED_AFTER_MS) } };
  const limit = opts.limit ?? 50;
  let done = 0;
  let after = "";
  // El límite cuenta las que sí se escalan: las que no aplican (p. ej. lo último fue dejar sus datos) no tapan a las demás.
  while (done < limit) {
    const batch = await prisma.conversation.findMany({
      where: { ...silent, id: { gt: after } }, orderBy: { id: "asc" }, take: 50,
      select: { id: true, messages: { where: { role: "USER" }, orderBy: { createdAt: "desc" }, take: 1, select: { externalId: true } } },
    });
    if (!batch.length) break;
    after = batch[batch.length - 1].id;
    for (const { id, messages } of batch) {
      if (done >= limit) break;
      if (!messages[0]?.externalId?.startsWith("web:")) continue;
      try {
        const escalated = await prisma.$transaction(async (tx) => {
          await lockConversation(tx, org.id, id);
          if (!(await tx.conversation.findFirst({ where: { ...silent, id }, select: { id: true } }))) return false;
          await tx.conversation.update({ where: { id }, data: { status: "ESCALATED", aiHandled: false, escalatedAt: now } });
          await tx.message.create({ data: { conversationId: id, role: "SYSTEM", content: "El Agente IA pasó esta conversación a una persona: el último mensaje quedó sin respuesta" } });
          return true;
        });
        if (escalated) { done++; await taskForEscalation(org.id, id); }
      } catch {
        console.error("[workshop] unanswered chat escalation failed for one conversation", { conversationId: id });
      }
    }
  }
  return done;
}
