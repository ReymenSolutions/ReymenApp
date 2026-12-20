import { createHmac } from "node:crypto";
import { Prisma, type AppointmentRequest } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isTestEnv } from "@/lib/app-env";
import { getAppUrl } from "@/lib/app-url";
import type { StoredDomainEvent } from "@/lib/domain-events";
import { triggerN8nWorkflowSync } from "@/lib/n8n";
import { can } from "@/lib/permissions";
import { secretsMatch } from "@/lib/webhook-validator";
import { isOptedOut, recordWhatsappOpt } from "@/lib/whatsapp-optout";
import { AppointmentRequestError, decideAppointmentRequest, formatWhen, mayNotifyByWhatsapp, NOTICE_STALE_MS, revokeStatusConsentByPhone } from "./appointment-requests";
import { revokeConsentByPhone } from "./maintenance-reminders";

// Avisos de citas por WhatsApp (C4) a partir de la bandeja de salida, y respuesta del dueño. Todo apagado por defecto y
// siempre apagado en TEST. Reymen no habla con WhatsApp: le pasa a n8n a quién, qué plantilla y con qué datos.

// ── Configuración ────────────────────────────────────────────────────────────

/** Nada sale en TEST, aunque alguien encienda los interruptores. */
const on = (flag: string) => process.env[flag] === "true" && !isTestEnv();
export const ownerWhatsappEnabled = () => on("WORKSHOP_WOLF_WHATSAPP_OWNER_ENABLED");
/** Mientras esté apagado, el formulario del chat tampoco pide el permiso. */
export const customerWhatsappEnabled = () => on("WORKSHOP_WOLF_WHATSAPP_CUSTOMER_ENABLED");
/** Decidir desde WhatsApp es un interruptor aparte: los avisos al dueño pueden ir solo con el enlace a la app. */
export const whatsappDecisionsEnabled = () => ownerWhatsappEnabled() && on("WORKSHOP_WOLF_WHATSAPP_DECISIONS_ENABLED") && !!signingKey();

/** Número en formato internacional, igual para «81…», «+52 81…» y el «+52 1 81…» con el que a veces llega WhatsApp de México. */
export function whatsappNumber(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length === 10) return `+52${digits}`;
  if (digits.length === 13 && digits.startsWith("521")) return `+52${digits.slice(3)}`;
  return digits.length >= 11 && digits.length <= 15 ? `+${digits}` : null;
}

/**
 * La única persona que recibe los avisos del taller y puede responderlos: un número fijo en el servidor, ligado a un usuario
 * real. El permiso se comprueba cada vez, así que desactivar al usuario o quitarle el rol lo corta de inmediato.
 */
async function owner(organizationId: string): Promise<{ userId: string; phone: string; lang: "es" | "en" } | null> {
  const phone = whatsappNumber(process.env.WORKSHOP_WOLF_OWNER_WHATSAPP);
  const id = process.env.WORKSHOP_WOLF_OWNER_USER_ID;
  if (!phone || !id || process.env.WORKSHOP_WOLF_ORG_ID !== organizationId) return null;
  const user = await prisma.user.findFirst({ where: { id, organizationId, isActive: true }, select: { id: true, role: true, language: true } });
  return user && can(user.role, "appointments:authorize") ? { userId: user.id, phone, lang: user.language === "en" ? "en" : "es" } : null;
}

// ── Plantillas ───────────────────────────────────────────────────────────────

type Lang = "es" | "en";
/** Avisos que salen por WhatsApp y cómo debe seguir la cita para que su texto sea cierto. Los demás se quedan en el chat. */
const CUSTOMER_KINDS: Record<string, { request: AppointmentRequest["status"]; appointment: string[] }> = {
  approved: { request: "APPROVED", appointment: ["CONFIRMED"] },
  proposed: { request: "PROPOSED", appointment: ["PENDING_APPROVAL"] },
  rejected: { request: "REJECTED", appointment: ["CANCELLED"] },
  rescheduled: { request: "APPROVED", appointment: ["SCHEDULED", "CONFIRMED"] },
  cancelled: { request: "APPROVED", appointment: ["CANCELLED"] },
  scheduled: { request: "APPROVED", appointment: ["SCHEDULED"] },
};
/**
 * Textos propuestos para aprobar en WhatsApp, categoría «utility». Se envían siempre como plantilla: sirve dentro y fuera de
 * las 24 horas. Reglas de WhatsApp: no empezar ni terminar con una variable ni poner dos seguidas. `buttons`: los botones de
 * respuesta rápida y su identificador (título de 20 caracteres como máximo). Se copian en docs/workshop/WHATSAPP_CONEXION.md.
 */
export const APPOINTMENT_TEMPLATES: Record<string, { body: string; buttons?: { title: string; id: string }[] }> = {
  wolf_appt_owner_link_es: { body: "Nueva solicitud de cita en Taller Wolf\nCliente: {{1}}\nFecha: {{2}}\nMotivo: {{3}}\nÁbrela para autorizarla, proponer otra hora o rechazarla: {{4}}\nTodavía no está confirmada." },
  wolf_appt_owner_link_en: { body: "New appointment request at Taller Wolf\nCustomer: {{1}}\nDate: {{2}}\nReason: {{3}}\nOpen it to approve it, suggest another time or decline it: {{4}}\nIt is not confirmed yet." },
  wolf_appt_owner_buttons_es: { body: "Nueva solicitud de cita en Taller Wolf\nCliente: {{1}}\nFecha: {{2}}\nMotivo: {{3}}\nResponde con un botón o ábrela en la app: {{4}}\nTodavía no está confirmada.", buttons: [{ title: "Autorizar", id: "{{5}}" }, { title: "Proponer otra hora", id: "{{6}}" }, { title: "Rechazar", id: "{{7}}" }] },
  wolf_appt_owner_buttons_en: { body: "New appointment request at Taller Wolf\nCustomer: {{1}}\nDate: {{2}}\nReason: {{3}}\nReply with a button or open it in the app: {{4}}\nIt is not confirmed yet.", buttons: [{ title: "Approve", id: "{{5}}" }, { title: "Suggest a time", id: "{{6}}" }, { title: "Decline", id: "{{7}}" }] },
  wolf_appt_approved_es: { body: "Taller Wolf confirmó tu cita para el {{1}}\nEs tu horario de llegada y no garantiza atención inmediata.\nPara no recibir avisos de tus citas, responde BAJA." },
  wolf_appt_approved_en: { body: "Taller Wolf confirmed your appointment for {{1}}\nThis is your arrival time and does not guarantee immediate service.\nTo stop receiving appointment updates, reply STOP." },
  wolf_appt_proposed_es: { body: "Taller Wolf te propone otra hora para tu cita: {{1}}\nTodavía no está confirmada. Para aceptarla, abre el chat de tallerwolf.com en el mismo navegador donde la pediste, o responde a este mensaje.\nPara no recibir avisos de tus citas, responde BAJA." },
  wolf_appt_proposed_en: { body: "Taller Wolf suggests another time for your appointment: {{1}}\nIt is not confirmed yet. To accept it, open the chat at tallerwolf.com in the browser you used to request it, or reply to this message.\nTo stop receiving appointment updates, reply STOP." },
  wolf_appt_rejected_es: { body: "Taller Wolf no puede recibirte el {{1}}\nPuedes pedir otro horario en tallerwolf.com.\nPara no recibir avisos de tus citas, responde BAJA." },
  wolf_appt_rejected_en: { body: "Taller Wolf can’t see you on {{1}}\nYou can request another time at tallerwolf.com.\nTo stop receiving appointment updates, reply STOP." },
  wolf_appt_rescheduled_es: { body: "Taller Wolf cambió tu cita: ahora es el {{1}}\nSi no te queda bien, responde a este mensaje.\nPara no recibir avisos de tus citas, responde BAJA." },
  wolf_appt_rescheduled_en: { body: "Taller Wolf changed your appointment: it is now {{1}}\nIf it doesn’t work for you, reply to this message.\nTo stop receiving appointment updates, reply STOP." },
  wolf_appt_cancelled_es: { body: "Taller Wolf canceló tu cita del {{1}}\nPuedes pedir otro horario en tallerwolf.com.\nPara no recibir avisos de tus citas, responde BAJA." },
  wolf_appt_cancelled_en: { body: "Taller Wolf cancelled your appointment on {{1}}\nYou can request another time at tallerwolf.com.\nTo stop receiving appointment updates, reply STOP." },
  wolf_appt_scheduled_es: { body: "Tu cita en Taller Wolf quedó programada para el {{1}}\nTodavía no está confirmada.\nPara no recibir avisos de tus citas, responde BAJA." },
  wolf_appt_scheduled_en: { body: "Your appointment at Taller Wolf is scheduled for {{1}}\nIt is not confirmed yet.\nTo stop receiving appointment updates, reply STOP." },
};
/** WhatsApp rechaza variables vacías, con saltos de línea o con varios espacios seguidos. */
const variable = (text: string | null | undefined, max = 120) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, max) || "-";
const numbered = (values: string[]) => Object.fromEntries(values.map((value, i) => [String(i + 1), value]));

// ── Clave de los botones ─────────────────────────────────────────────────────

const PREFIX = "rya1";
const TOKEN_TTL_MS = 24 * 3_600_000;
type Action = "approve" | "propose" | "reject";
const ACTIONS: Record<string, Action> = { a: "approve", p: "propose", r: "reject" };

/** Derivada del secreto de la app, que n8n no tiene: n8n transporta la clave pero no puede fabricar una. */
function signingKey(): Buffer | null {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  return secret ? createHmac("sha256", secret).update("wolf-appointment-decision-v1").digest() : null;
}
const mac = (key: Buffer, parts: (string | number)[]) => createHmac("sha256", key).update(JSON.stringify(parts)).digest("base64url");

/** Vale para una acción, sobre una versión de una solicitud, desde un número y hasta una hora. Decidir cambia la versión: un solo uso. */
export function signDecision(input: { organizationId: string; requestId: string; version: number; action: Action; phone: string; expiresAt: Date }): string {
  const key = signingKey();
  if (!key) throw new Error("appointment_decision_key_missing");
  const code = input.action[0], expires = Math.floor(input.expiresAt.getTime() / 1000);
  return [PREFIX, input.requestId, input.version, code, expires, mac(key, [input.organizationId, input.phone, input.requestId, input.version, code, expires])].join(".");
}

function readDecision(token: string, organizationId: string, phone: string, now: Date): { requestId: string; version: number; action: Action } | "invalid" | "expired" {
  const match = /^rya1\.([A-Za-z0-9_-]{1,64})\.(\d{1,9})\.([apr])\.(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(token);
  const key = signingKey();
  if (!match || !key) return "invalid";
  const [, requestId, version, code, expires, signature] = match;
  if (!secretsMatch(signature, mac(key, [organizationId, phone, requestId, Number(version), code, Number(expires)]))) return "invalid";
  if (Number(expires) * 1000 <= now.getTime()) return "expired";
  return { requestId, version: Number(version), action: ACTIONS[code] };
}

// ── Salida ───────────────────────────────────────────────────────────────────

/** Un aviso de hace más de un día ya no ayuda; puede confundir. */
const MAX_EVENT_AGE_MS = 24 * 3_600_000;
const appointmentLink = (appointmentId: string) => `${getAppUrl()}/portal/appointments/${appointmentId}`;

type Notice = { to: string; templateKey: string; variables: Record<string, string> };

/**
 * Consumidor de la bandeja de salida. Con los avisos apagados no hace nada y el evento queda procesado: al encenderlos no
 * salen avisos viejos. Todo se vuelve a leer al enviar (estado, versión, permiso), porque pudo cambiar desde que se escribió.
 */
export async function deliverAppointmentNotice(event: StoredDomainEvent, now = new Date()): Promise<void> {
  if (event.type !== "appointment_request.owner_notice" && event.type !== "appointment_request.customer_notice") return;
  const toOwner = event.type === "appointment_request.owner_notice";
  if (!(toOwner ? ownerWhatsappEnabled() : customerWhatsappEnabled()) || event.organizationId !== process.env.WORKSHOP_WOLF_ORG_ID) return;
  if (now.getTime() - event.occurredAt.getTime() > MAX_EVENT_AGE_MS) return;
  const payload = (event.payload ?? {}) as { kind?: unknown; version?: unknown };
  const request = await prisma.appointmentRequest.findFirst({
    where: { id: event.subjectId, organizationId: event.organizationId },
    include: { appointment: { select: { id: true, startTime: true, status: true, description: true, lead: { select: { name: true } } } }, organization: { select: { timezone: true } } },
  });
  // Si la solicitud ya cambió, el aviso vigente es el de la versión nueva.
  if (!request || request.version !== payload.version || request.appointment.startTime <= now) return;
  const { appointment, organization: { timezone } } = request;

  let notice: Notice;
  if (toOwner) {
    if (payload.kind !== "review" || request.status !== "PENDING" || appointment.status !== "PENDING_APPROVAL") return;
    const recipient = await owner(event.organizationId);
    if (!recipient) return;
    const { lang, phone } = recipient;
    const reason = (appointment.description ?? "").split("\n").slice(1).join(" · ");
    const body = [variable(request.requesterName ?? appointment.lead?.name), variable(formatWhen(appointment.startTime, timezone, lang)), variable(reason), appointmentLink(appointment.id)];
    const buttons = whatsappDecisionsEnabled();
    const expiresAt = new Date(Math.min(now.getTime() + TOKEN_TTL_MS, appointment.startTime.getTime()));
    const sign = (action: Action) => signDecision({ organizationId: event.organizationId, requestId: request.id, version: request.version, action, phone, expiresAt });
    notice = { to: phone, templateKey: `wolf_appt_owner_${buttons ? "buttons" : "link"}_${lang}`, variables: numbered(buttons ? [...body, sign("approve"), sign("propose"), sign("reject")] : body) };
  } else {
    const to = whatsappNumber(request.whatsappConsentPhone);
    const fits = CUSTOMER_KINDS[String(payload.kind)];
    if (!fits || fits.request !== request.status || !fits.appointment.includes(appointment.status) || !mayNotifyByWhatsapp(request) || !to) return;
    // La BAJA manda sobre la casilla: el número que se escribe en el chat no está verificado.
    if (await isOptedOut(event.organizationId, to)) return;
    const lang: Lang = request.lang === "en" ? "en" : "es";
    notice = { to, templateKey: `wolf_appt_${payload.kind}_${lang}`, variables: numbered([variable(formatWhen(appointment.startTime, timezone, lang))]) };
  }
  const audience = toOwner ? "owner" : "customer";

  const claim = await reserveNotice(event, request, audience, String(payload.kind), now);
  if (!claim) return;
  // La reserva pudo esperar a otra transacción. Descarta el aviso si cambió
  // la cita o su permiso antes de entregar el mensaje al proveedor.
  const current = await prisma.appointmentRequest.findFirst({
    where: { id: request.id, organizationId: event.organizationId },
    include: { appointment: { select: { status: true, startTime: true } } },
  });
  if (!current || current.version !== request.version || current.status !== request.status ||
      current.appointment.status !== appointment.status || current.appointment.startTime.getTime() !== appointment.startTime.getTime() ||
      (!toOwner && (!mayNotifyByWhatsapp(current) || whatsappNumber(current.whatsappConsentPhone) !== notice.to ||
        await isOptedOut(event.organizationId, notice.to)))) {
    await prisma.appointmentNotice.deleteMany({ where: { id: claim.id, attempts: claim.attempts, status: "SENDING" } });
    return;
  }
  const { status, detail } = await sendNotice({ organizationId: event.organizationId, event: "appointment.notice", data: { idempotencyKey: `${event.dedupeKey}:${claim.attempts}`, audience, ...notice } });
  // Si esto falla, el aviso se queda reservado y cuenta como incierto: nunca se manda otra vez.
  await closeNotice(claim.id, request, audience, status, detail, now)
    .catch(() => console.error("[appointments] notice outcome could not be saved", { requestId: request.id }));
  if (status === "REJECTED") throw new Error(`appointment_notice_rejected: ${detail}`);
}

type SentRequest = Pick<AppointmentRequest, "id" | "organizationId" | "conversationId" | "version">;
type Outcome = { status: "SENT" | "UNCERTAIN" | "REJECTED"; detail: string };

/**
 * Aparta el envío antes de llamar a n8n. Solo se vuelve a intentar lo que se rechazó con claridad. Uno que se quedó a medias
 * (se cayó el proceso) pasa a incierto: pudo haber salido.
 */
async function reserveNotice(event: StoredDomainEvent, request: SentRequest, audience: string, kind: string, now: Date): Promise<{ id: string; attempts: number } | null> {
  const key = { organizationId: event.organizationId, dedupeKey: event.dedupeKey };
  const previous = await prisma.appointmentNotice.findUnique({ where: { organizationId_dedupeKey: key } });
  if (!previous) {
    try {
      return await prisma.appointmentNotice.create({ data: { ...key, requestId: request.id, audience, kind, version: request.version, claimedAt: now }, select: { id: true, attempts: true } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
      throw error;
    }
  }
  if (previous.status === "REJECTED") {
    const { count } = await prisma.appointmentNotice.updateMany({ where: { id: previous.id, status: "REJECTED", attempts: previous.attempts }, data: { status: "SENDING", attempts: { increment: 1 }, claimedAt: now } });
    return count ? { id: previous.id, attempts: previous.attempts + 1 } : null;
  }
  if (previous.status === "SENDING") {
    if (now.getTime() - previous.claimedAt.getTime() < NOTICE_STALE_MS) throw new Error("appointment_notice_in_progress");
    await closeNotice(previous.id, request, audience, "UNCERTAIN", "interrupted", now);
  }
  return null;
}

/** El flujo contesta `enviado`, `rechazado:<código>` o `incierto`. Todo lo que no sea una respuesta clara es incierto. */
async function sendNotice(payload: Parameters<typeof triggerN8nWorkflowSync>[1]): Promise<Outcome> {
  const result = await triggerN8nWorkflowSync("reymen-appointment-notice", payload, 15_000);
  const detail = (result.success ? result.reply ?? "" : result.error ?? "unknown").slice(0, 200);
  if (result.success) return { status: detail === "enviado" ? "SENT" : detail.startsWith("rechazado") ? "REJECTED" : "UNCERTAIN", detail };
  // Incluso un 500 puede ocurrir después de que Twilio haya aceptado el aviso.
  const code = Number(/^n8n returned (\d{3})$/.exec(detail)?.[1] ?? 0);
  return { status: code >= 400 && code < 500 && code !== 408 ? "REJECTED" : "UNCERTAIN", detail };
}

/** Guarda cómo terminó. Si un aviso al cliente queda incierto, se dice en su conversación, una vez. */
async function closeNotice(id: string, request: SentRequest, audience: string, status: Outcome["status"], detail: string, now: Date) {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.appointmentNotice.updateMany({ where: { id, status: "SENDING" }, data: { status, detail } });
    if (!count || status !== "UNCERTAIN" || audience !== "customer" || !request.conversationId) return;
    await tx.message.create({ data: { conversationId: request.conversationId, role: "SYSTEM", externalId: `notice:${id}`, createdAt: now, content: "No sabemos si el último aviso de WhatsApp sobre su cita le llegó al cliente. No se vuelve a mandar solo: escríbele para confirmarlo." } });
    await tx.conversation.update({ where: { id: request.conversationId }, data: { unreadCount: { increment: 1 }, archivedAt: null } });
  });
}

// ── Entrada ──────────────────────────────────────────────────────────────────

const REPLY = {
  approved: { es: "Listo: la cita quedó confirmada.", en: "Done: the appointment is confirmed." },
  rejected: { es: "Listo: la solicitud quedó rechazada.", en: "Done: the request was declined." },
  repeated: { es: "Esa respuesta ya estaba registrada.", en: "That answer was already recorded." },
  propose: { es: "Para proponer otra hora, elige el horario en la app:", en: "To suggest another time, choose it in the app:" },
  changed: { es: "No se hizo ningún cambio: esa solicitud ya cambió o venció. Revísala en la app:", en: "Nothing was changed: that request has already changed or expired. Check it in the app:" },
  text: { es: "No se hizo ningún cambio: los mensajes escritos no deciden una cita. Usa los botones del aviso o la app:", en: "Nothing was changed: typed messages don’t decide an appointment. Use the buttons or the app:" },
} as const;

/** BAJA / STOP y ALTA / START, solas en el mensaje. */
export function optMessage(text: string | undefined): "out" | "in" | null {
  const word = /^\W*(baja|stop|unsubscribe|alta|start)\W*$/i.exec(text ?? "")?.[1]?.toLowerCase();
  return !word ? null : word === "alta" || word === "start" ? "in" : "out";
}

/**
 * Baja o alta de un número, pedida desde ese mismo número. Primero la lista, en la misma transacción que retira los permisos
 * ya dados. El alta solo quita el bloqueo: para recibir avisos de una cita todavía hace falta marcar su casilla.
 */
export async function applyWhatsappOpt(organizationId: string, phone: string, kind: "out" | "in", at = new Date()): Promise<{ revoked: number }> {
  return prisma.$transaction(async (tx) => {
    if (!(await recordWhatsappOpt(tx, organizationId, phone, kind, at)) || kind === "in") return { revoked: 0 };
    await revokeStatusConsentByPhone(organizationId, phone, at, tx);
    return { revoked: await revokeConsentByPhone(tx, organizationId, phone) };
  });
}

const storedOpt = z.object({ kind: z.enum(["out", "in"]), phone: z.string().min(8).max(40), at: z.string().datetime() });
/** Reproceso de una BAJA que falló: vale desde que se pidió, no desde que se reintentó. */
export async function reprocessWhatsappOpt(payload: unknown, organizationId: string): Promise<void> {
  const { kind, phone, at } = storedOpt.parse(payload);
  await applyWhatsappOpt(organizationId, phone, kind, new Date(at));
}

export type InboundOutcome = "approved" | "rejected" | "repeated" | "propose" | "changed" | "text" | "invalid" | "unauthorized" | "opted_out" | "opted_in" | "ignored";
/** `reply`: texto que n8n le contesta a quien escribió, dentro de su ventana de 24 horas. Null = no se contesta nada. */
export type InboundResult = { outcome: InboundOutcome; reply: string | null };

/**
 * Un mensaje de WhatsApp que no es una conversación normal: botón del dueño, texto del dueño o baja de un cliente. El origen
 * ya viene verificado (firma de Twilio en n8n y firma de n8n aquí). Solo decide el botón firmado, tocado desde el número
 * autorizado, dentro de su plazo y sobre la versión vigente. Lo demás no cambia nada.
 */
export async function handleInboundWhatsapp(input: { organizationId: string; from: string; button?: string; text?: string; now?: Date }): Promise<InboundResult> {
  const { organizationId, button, text = "", now = new Date() } = input;
  const from = whatsappNumber(input.from);
  if (!from) return { outcome: "ignored", reply: null };
  const opt = button ? null : optMessage(text);
  if (opt) {
    // Vale siempre, aunque los avisos estén apagados.
    await applyWhatsappOpt(organizationId, from, opt, now);
    return { outcome: opt === "out" ? "opted_out" : "opted_in", reply: null };
  }
  if (!whatsappDecisionsEnabled()) return { outcome: "ignored", reply: null };
  const recipient = await owner(organizationId);
  // A un número ajeno no se le contesta: ni siquiera se le dice si la clave era buena.
  if (!recipient || !secretsMatch(recipient.phone, from)) return { outcome: "unauthorized", reply: null };
  const say = (key: keyof typeof REPLY, link?: string) => [REPLY[key][recipient.lang], link].filter(Boolean).join(" ");
  const agenda = `${getAppUrl()}/portal/appointments`;
  if (!button) {
    // Solo se le explica cuando hay algo por decidir; si no, es un mensaje cualquiera.
    const waiting = await prisma.appointmentRequest.findFirst({ where: { organizationId, status: "PENDING", appointment: { startTime: { gt: now } } }, select: { id: true } });
    return waiting ? { outcome: "text", reply: say("text", agenda) } : { outcome: "ignored", reply: null };
  }

  const decision = readDecision(button, organizationId, recipient.phone, now);
  if (decision === "invalid") return { outcome: "invalid", reply: null };
  if (decision === "expired") return { outcome: "changed", reply: say("changed", agenda) };
  const request = await prisma.appointmentRequest.findFirst({ where: { id: decision.requestId, organizationId }, select: { appointmentId: true } });
  if (!request) return { outcome: "invalid", reply: null };
  const link = appointmentLink(request.appointmentId);
  if (decision.action === "propose") return { outcome: "propose", reply: say("propose", link) };
  try {
    const result = await decideAppointmentRequest({ organizationId, requestId: decision.requestId, expectedVersion: decision.version, decision: { type: decision.action }, userId: recipient.userId, now });
    if (result.repeated) return { outcome: "repeated", reply: say("repeated", link) };
    await prisma.auditLog.create({ data: { organizationId, userId: recipient.userId, action: "appointment_request.decided_by_whatsapp", resource: "AppointmentRequest", resourceId: decision.requestId, metadata: { decision: decision.action, version: decision.version } } });
    const outcome = decision.action === "approve" ? "approved" : "rejected";
    return { outcome, reply: say(outcome, link) };
  } catch (error) {
    if (error instanceof AppointmentRequestError) return { outcome: "changed", reply: say("changed", link) };
    throw error;
  }
}
