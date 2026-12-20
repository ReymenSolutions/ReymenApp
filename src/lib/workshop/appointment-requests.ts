import { createHash } from "node:crypto";
import { Prisma, type AppointmentRequest, type AppointmentRequestStatus } from "@prisma/client";
import { z } from "zod";
import { localDateString } from "@/lib/business-day";
import { messagePreview } from "@/lib/channels";
import { emitDomainEvent } from "@/lib/domain-events";
import { METRIC_KEYS, recordMetric } from "@/lib/metrics";
import { phoneKey } from "@/lib/phone";
import { getOrgLimits } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { normalizeWhatsapp } from "@/lib/public-api";
import { notifyInboundMessage } from "@/lib/push";
import { isOptedOut } from "@/lib/whatsapp-optout";
import { ARRIVAL_NOTICE } from "@/components/appointments/presentation";
import { ArrivalBookingError, arrivalConfiguration, arrivalContext, arrivalSlotsInTx } from "./arrival-booking";
import { CHAT_SUBJECT, SESSION_ID_RE, WOLF_PRIVACY_VERSION, chatHandle, contactHistory, noteKeptContact, upsertChatLead } from "./web-chat";

// Citas que pide el cliente en el chat y autoriza el dueño. Toda la decisión vive aquí, sin saber de pantallas: la usan el
// portal, el chat y WhatsApp (appointment-whatsapp.ts) con las mismas reglas. El servidor valida horario, versión y organización; ni
// la IA ni el navegador deciden nada.

type Tx = Prisma.TransactionClient;

export const CHAT_APPOINTMENT_SOURCE = "wolf_chat";
/** Permiso para los avisos de ESTA cita. No cubre recordatorios ni publicidad: el contacto conserva doNotContact. */
export const STATUS_CONSENT_VERSION = "wolf-appointment-status-v1";
const ACTIVE: AppointmentRequestStatus[] = ["PENDING", "PROPOSED"];
const HOUR = 3_600_000;
const DEFAULT_REVIEW_HOURS = 2;
/** Solicitudes creadas por teléfono en 24 horas. Las que no se concretaron (horario ocupado, datos por corregir) no cuentan. */
const MAX_REQUESTS_PER_PHONE = 5;

export type AppointmentRequestErrorCode =
  | "unavailable" | "not_configured" | "invalid" | "date_invalid" | "slot_unavailable" | "capacity"
  | "active_request" | "request_conflict" | "contact_changed" | "phone_limit" | "not_found" | "stale" | "past";
export class AppointmentRequestError extends Error {
  constructor(public code: AppointmentRequestErrorCode, public details: Record<string, unknown> = {}) { super(code); }
}

/** Apagado por defecto: se enciende aparte de las citas públicas de agendar.html, que no cambian. */
export const chatBookingEnabled = () => process.env.WORKSHOP_WOLF_CHAT_BOOKING_ENABLED === "true";

/** Horas sin respuesta del dueño antes de avisar «en revisión». Provisional: 2, hasta que Reynol lo defina. */
export function reviewHours(): number {
  const hours = Number(process.env.WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS);
  return Number.isFinite(hours) && hours > 0 && hours <= 72 ? hours : DEFAULT_REVIEW_HOURS;
}

export const appointmentRequestSchema = z.object({
  sessionId: z.string().regex(SESSION_ID_RE),
  requestKey: z.string().regex(SESSION_ID_RE),
  /** Versión del contacto que conocía esa pantalla, igual que al dejar el WhatsApp (web-chat.ts). */
  contactVersion: z.number().int().min(0).max(1_000_000),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(10).max(30),
  startsAt: z.string().datetime({ offset: true }),
  consent: z.literal(true),
  whatsappConsent: z.boolean().default(false),
  marca: z.string().trim().max(80).optional(),
  modelo: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(500).optional(),
  lang: z.enum(["es", "en"]).default("es"),
}).strict();
export type AppointmentRequestInput = z.input<typeof appointmentRequestSchema>;

/** Serializable: si dos personas compiten por un horario o una decisión, una se repite con datos frescos y pierde limpio. */
async function serializable<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15_000, timeout: 30_000 });
    } catch (error) {
      if (error instanceof ArrivalBookingError) throw new AppointmentRequestError(error.code as AppointmentRequestErrorCode);
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || error.code === "P2002");
      if (!retryable) throw error;
      if (attempt >= 3) throw new AppointmentRequestError("stale");
      await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 60));
    }
  }
}

async function context(organizationId?: string) {
  try {
    const ctx = await arrivalContext();
    if (organizationId && ctx.orgId !== organizationId) throw new AppointmentRequestError("not_found");
    return ctx;
  } catch (error) {
    if (error instanceof ArrivalBookingError) throw new AppointmentRequestError(error.code as AppointmentRequestErrorCode);
    throw error;
  }
}

// ── Avisos ───────────────────────────────────────────────────────────────────

type NoticeKind = "created" | "in_review" | "approved" | "proposed" | "rejected" | "withdrawn" | "expired" | "rescheduled" | "cancelled" | "scheduled" | "completed" | "no_show";
const noticeKey = (request: Pick<AppointmentRequest, "id" | "version">, kind: NoticeKind) => `appt:${request.id}:v${request.version}:${kind}`;
const NOTICE: Record<NoticeKind, { es: (when: string) => string; en: (when: string) => string }> = {
  created: { es: (w) => `Recibimos tu solicitud para el ${w}. Todavía no está confirmada: falta que el taller la autorice.`, en: (w) => `We received your request for ${w}. It is not confirmed yet: the shop still has to approve it.` },
  in_review: { es: (w) => `Tu solicitud para el ${w} está en revisión. Todavía no está confirmada.`, en: (w) => `Your request for ${w} is under review. It is not confirmed yet.` },
  approved: { es: (w) => `Tu cita quedó confirmada para el ${w}. Es tu horario de llegada; no garantiza atención inmediata.`, en: (w) => `Your appointment is confirmed for ${w}. This is your arrival time; it does not guarantee immediate service.` },
  proposed: { es: (w) => `El taller te propone otra hora: ${w}. Quedará confirmada cuando la aceptes.`, en: (w) => `The shop suggests another time: ${w}. It will be confirmed once you accept it.` },
  rejected: { es: (w) => `El taller no puede recibirte el ${w}. Puedes pedir otro horario.`, en: (w) => `The shop can’t see you on ${w}. You can request another time.` },
  withdrawn: { es: (w) => `Cancelamos tu solicitud para el ${w}.`, en: (w) => `We cancelled your request for ${w}.` },
  expired: { es: (w) => `Tu solicitud para el ${w} venció sin confirmarse. Puedes pedir otro horario.`, en: (w) => `Your request for ${w} expired without being confirmed. You can request another time.` },
  rescheduled: { es: (w) => `El taller cambió tu cita: ahora es el ${w}. Es tu horario de llegada; no garantiza atención inmediata.`, en: (w) => `The shop changed your appointment: it is now ${w}. This is your arrival time; it does not guarantee immediate service.` },
  cancelled: { es: (w) => `El taller canceló tu cita del ${w}. Puedes pedir otro horario.`, en: (w) => `The shop cancelled your appointment on ${w}. You can request another time.` },
  scheduled: { es: (w) => `El taller dejó tu cita programada para el ${w}. Todavía no está confirmada.`, en: (w) => `The shop left your appointment scheduled for ${w}. It is not confirmed yet.` },
  completed: { es: (w) => `El taller registró como atendida tu cita del ${w}.`, en: (w) => `The shop marked your appointment on ${w} as completed.` },
  no_show: { es: (w) => `El taller registró que no llegaste a tu cita del ${w}. Puedes pedir otro horario.`, en: (w) => `The shop recorded that you did not arrive for your appointment on ${w}. You can request another time.` },
};
export const formatWhen = (date: Date, timezone: string, lang: string) =>
  new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-MX", { timeZone: timezone, dateStyle: "full", timeStyle: "short" }).format(date);
/** «9:00 a.m.» ya trae punto: evita «a.m..» al cerrar la frase. */
const singleDot = (text: string) => text.replace(/\.\.(?=\s|$)/g, ".");
const timezoneOf = async (tx: Tx, organizationId: string) => (await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } })).timezone;

/** El permiso se revisa en cada aviso. appointment-whatsapp.ts lo vuelve a revisar antes de enviar. */
export const mayNotifyByWhatsapp = (r: Pick<AppointmentRequest, "whatsappConsentAt" | "whatsappRevokedAt">) => !!r.whatsappConsentAt && !r.whatsappRevokedAt;

/**
 * Aviso al cliente: queda en su conversación y, solo con su permiso, en la bandeja de salida (DomainEvent). De ahí lo envía
 * appointment-whatsapp.ts, si está encendido. La llave por solicitud, versión y tipo impide repetirlo. Sin teléfono ni nombre en el evento.
 */
async function notifyCustomer(tx: Tx, request: AppointmentRequest, kind: NoticeKind, startTime: Date, timezone: string, at: Date) {
  const lang = request.lang === "en" ? "en" : "es";
  const key = noticeKey(request, kind);
  if (request.conversationId && !(await tx.message.findFirst({ where: { conversationId: request.conversationId, externalId: key }, select: { id: true } }))) {
    const content = singleDot(NOTICE[kind][lang](formatWhen(startTime, timezone, lang)));
    await tx.message.create({ data: { conversationId: request.conversationId, role: "ASSISTANT", externalId: key, content, createdAt: at } });
    // El aviso de recibido no tapa la solicitud: en el Inbox sigue a la vista lo que pidió el cliente.
    if (kind !== "created") await tx.conversation.update({ where: { id: request.conversationId }, data: { lastMessageAt: at, lastMessagePreview: messagePreview(content), lastMessageRole: "ASSISTANT" } });
  }
  if (mayNotifyByWhatsapp(request)) {
    await emitDomainEvent(tx, { organizationId: request.organizationId, type: "appointment_request.customer_notice", subjectType: "AppointmentRequest", subjectId: request.id, occurredAt: at, payload: { kind, version: request.version, channel: "whatsapp" }, dedupeKey: key });
  }
}

/** Aviso al dueño: la campana y Citas leen la solicitud; aquí queda además en la bandeja de salida hacia n8n. */
async function notifyOwner(tx: Tx, request: AppointmentRequest, kind: "review" | "accepted" | "withdrawn", at: Date) {
  await emitDomainEvent(tx, { organizationId: request.organizationId, type: "appointment_request.owner_notice", subjectType: "AppointmentRequest", subjectId: request.id, occurredAt: at, payload: { kind, version: request.version, appointmentId: request.appointmentId }, dedupeKey: `appt:${request.id}:v${request.version}:owner:${kind}` });
}

const audit = (tx: Tx, request: AppointmentRequest, action: string, userId: string | null, metadata: Record<string, unknown>) =>
  tx.auditLog.create({ data: { organizationId: request.organizationId, userId, action: `appointment_request.${action}`, resource: "AppointmentRequest", resourceId: request.id, metadata: { appointmentId: request.appointmentId, version: request.version, ...metadata } as Prisma.InputJsonValue } });

async function writeFromCustomer(tx: Tx, conversationId: string, externalId: string, content: string, at: Date, metadata?: Prisma.InputJsonValue) {
  await tx.message.create({ data: { conversationId, role: "USER", externalId, content, createdAt: at, metadata } });
  await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: at, lastMessagePreview: messagePreview(content), lastMessageRole: "USER", unreadCount: { increment: 1 }, archivedAt: null } });
}

// ── Lo que ve el cliente ─────────────────────────────────────────────────────

export type CustomerRequestView = {
  id: string; version: number; startsAt: string; timezone: string; inReview: boolean;
  status: "pending" | "proposed" | "scheduled" | "confirmed" | "rejected" | "withdrawn" | "expired" | "cancelled" | "no_show" | "completed";
  /** El equipo le cambió la hora después de autorizarla. */
  moved: boolean;
  /** Sigue en pie: abierta, o confirmada y todavía por llegar. Mientras la haya no se puede pedir otra. */
  live: boolean;
};

const liveWhere = (now: Date): Prisma.AppointmentRequestWhereInput => ({
  OR: [
    { status: { in: ACTIVE }, appointment: { startTime: { gt: now } } },
    { status: "APPROVED", appointment: { startTime: { gt: now }, status: { in: ["SCHEDULED", "CONFIRMED"] } } },
  ],
});

/**
 * La solicitud vigente de esa sesión o, si no hay, la última. Lleva el estado real de su cita: si el equipo la reprogramó o
 * canceló, lo refleja. Funciona aunque las citas del chat estén apagadas.
 */
export async function getCustomerRequest(organizationId: string, requesterHandle: string, now = new Date(), db: Tx = prisma): Promise<CustomerRequestView | null> {
  const own = { organizationId, requesterHandle };
  const query = { orderBy: { createdAt: "desc" as const }, include: { appointment: { select: { startTime: true, status: true } } } };
  const current = await db.appointmentRequest.findFirst({ where: { ...own, ...liveWhere(now) }, ...query });
  const request = current ?? (await db.appointmentRequest.findFirst({ where: own, ...query }));
  if (!request) return null;
  const { startTime, status: appointment } = request.appointment;
  const status: CustomerRequestView["status"] =
    ACTIVE.includes(request.status) ? (startTime <= now ? "expired" : request.status === "PENDING" ? "pending" : "proposed")
    : request.status === "APPROVED" ? (appointment === "CANCELLED" ? "cancelled" : appointment === "NO_SHOW" ? "no_show" : appointment === "COMPLETED" ? "completed" : appointment === "SCHEDULED" ? "scheduled" : "confirmed")
    : request.status === "REJECTED" ? "rejected" : request.status === "WITHDRAWN" ? "withdrawn" : "expired";
  const moved = (status === "confirmed" || status === "scheduled") && !!request.conversationId && !!(await db.message.findFirst({ where: { conversationId: request.conversationId, externalId: noticeKey(request, "rescheduled") }, select: { id: true } }));
  return { id: request.id, version: request.version, status, moved, startsAt: startTime.toISOString(), timezone: await timezoneOf(db, organizationId), inReview: !!request.reviewNoticeAt, live: !!current };
}

/** Organización y sesión del chat, o error si las citas del chat no están encendidas y configuradas. */
export async function chatBookingContext() {
  if (!chatBookingEnabled()) throw new AppointmentRequestError("unavailable");
  return context();
}

/** ¿Se pueden pedir citas nuevas en el chat? Apagarlo no afecta a las que ya existen. */
export async function chatBookingAvailable(): Promise<boolean> {
  try { await chatBookingContext(); return true; } catch { return false; }
}

/** Para el texto del chat: ver la que ya tiene, llenar el formulario o ir a agendar.html. */
export async function chatAppointmentState(organizationId: string, requesterHandle: string): Promise<"status" | "form" | "off"> {
  if ((await getCustomerRequest(organizationId, requesterHandle))?.live) return "status";
  return (await chatBookingAvailable()) ? "form" : "off";
}

// ── Pedir ────────────────────────────────────────────────────────────────────

/** ¿Ese envío ya se guardó? Repetirlo no gasta topes. */
export async function hasAppointmentRequest(organizationId: string, requesterHandle: string, requestKey: string): Promise<boolean> {
  return !!(await prisma.appointmentRequest.findFirst({ where: { organizationId, requesterHandle, requestKey }, select: { id: true } }));
}

/** Aparta el horario y deja la solicitud por autorizar. Repetir el mismo envío devuelve la misma solicitud. */
export async function requestAppointment(raw: AppointmentRequestInput, now = new Date()): Promise<{ request: CustomerRequestView; contactVersion: number }> {
  const parsed = appointmentRequestSchema.safeParse(raw);
  const phone = parsed.success ? normalizeWhatsapp(parsed.data.phone) : null;
  if (!parsed.success || !phone) throw new AppointmentRequestError("invalid");
  const data = parsed.data;
  const { orgId, serviceId } = await chatBookingContext();
  const handle = chatHandle(data.sessionId);
  const payloadHash = createHash("sha256").update(JSON.stringify({ ...data, phone, lang: undefined, contactVersion: undefined })).digest("hex");
  const limit = (await getOrgLimits(orgId)).leads;

  const result = await serializable(async (tx) => {
    const repeated = await tx.appointmentRequest.findFirst({ where: { organizationId: orgId, requestKey: data.requestKey }, select: { requesterHandle: true, payloadHash: true } });
    if (repeated) {
      if (repeated.requesterHandle !== handle || repeated.payloadHash !== payloadHash) throw new AppointmentRequestError("request_conflict");
      return { created: false as const, contactVersion: (await contactHistory(tx, orgId, handle)).at(0)?.version ?? 0 };
    }
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inbox:${orgId}:webchat:${handle}`}))`;
    // Una a la vez por sesión: nadie aparta varios horarios, y una nueva no tapa la que ya está confirmada. Las que ya
    // vencieron no estorban aunque el reloj no las cierre aún.
    if (await tx.appointmentRequest.findFirst({ where: { organizationId: orgId, requesterHandle: handle, ...liveWhere(now) }, select: { id: true } })) throw new AppointmentRequestError("active_request");

    const current = (await contactHistory(tx, orgId, handle)).at(0);
    if (current && current.version !== data.contactVersion && (current.name !== data.name || current.phone !== phone)) {
      throw new AppointmentRequestError("contact_changed", { version: current.version, phoneEnding: current.phone.slice(-4) });
    }
    const contactVersion = (current?.version ?? 0) + 1;
    const consent = { contactForRequest: true as const, privacyVersion: WOLF_PRIVACY_VERSION, at: now.toISOString() };

    const recent = await tx.appointmentRequest.count({ where: { organizationId: orgId, createdAt: { gt: new Date(now.getTime() - 24 * HOUR) }, phoneKey: phoneKey(phone) } });
    if (recent >= MAX_REQUESTS_PER_PHONE) throw new AppointmentRequestError("phone_limit");

    const config = await arrivalConfiguration(tx, orgId, serviceId);
    const start = new Date(data.startsAt);
    const slots = await arrivalSlotsInTx(tx, orgId, config, localDateString(start, config.timezone), now);
    if (!slots.includes(start.toISOString())) throw new AppointmentRequestError("slot_unavailable");

    const found = await tx.conversation.findFirst({ where: { organizationId: orgId, channel: "webchat", contactHandle: handle, status: { in: ["OPEN", "ESCALATED"] } }, orderBy: { updatedAt: "desc" }, select: { id: true, leadId: true } });
    const conversation = found ?? (await tx.conversation.create({ data: { organizationId: orgId, channel: "webchat", contactHandle: handle, contactName: data.name, subject: CHAT_SUBJECT }, select: { id: true, leadId: true } }));

    if (limit !== null) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plancap:${orgId}:leads`}))`;
    const hasRoom = limit === null || (await tx.lead.count({ where: { organizationId: orgId, deletedAt: null } })) < limit;
    const lead = await upsertChatLead(tx, orgId, conversation.leadId, { sessionId: data.sessionId, name: data.name, phone, consent }, hasRoom, now);
    // Sin cupo no se aparta nada; el chat ofrece dejar el WhatsApp, que sí queda como pendiente.
    if (!lead) throw new AppointmentRequestError("capacity");

    // El contacto tiene otra cita en pie con otros datos: no se tocan, y la ficha dice quién pidió esta.
    if (lead.kept) await noteKeptContact(tx, conversation.id, `appt-${data.requestKey}`, lead.kept, data.name, phone, now);
    const shown = lead.kept ?? { name: data.name, phone };

    const vehicle = { marca: data.marca || null, modelo: data.modelo || null, placas: null };
    const car = [vehicle.marca, vehicle.modelo].filter(Boolean).join(" · ");
    const appointment = await tx.appointment.create({
      data: {
        organizationId: orgId, leadId: lead.id, serviceId: config.service.id, title: "Visita al taller · recepción",
        description: [ARRIVAL_NOTICE, data.notes, car, lead.kept && `La pidió: ${data.name}, ${phone}`].filter(Boolean).join("\n"),
        startTime: start, endTime: new Date(start.getTime() + config.service.durationMinutes * 60_000),
        status: "PENDING_APPROVAL", source: CHAT_APPOINTMENT_SOURCE, metadata: { vehicle },
      },
      select: { id: true },
    });
    const request = await tx.appointmentRequest.create({
      data: {
        organizationId: orgId, appointmentId: appointment.id, conversationId: conversation.id, requesterHandle: handle, requestKey: data.requestKey, payloadHash, phoneKey: phoneKey(phone), requesterName: data.name, requesterPhone: phone, lang: data.lang,
        reviewDueAt: new Date(now.getTime() + reviewHours() * HOUR), createdAt: now,
        ...(data.whatsappConsent ? { whatsappConsentAt: now, whatsappConsentVersion: STATUS_CONSENT_VERSION, whatsappConsentPhone: phone } : {}),
      },
    });
    await tx.conversation.update({ where: { id: conversation.id }, data: { contactName: shown.name, contactPhone: shown.phone, phoneKey: phoneKey(shown.phone), leadId: lead.id } });
    const asked = [`Pidió una cita para el ${formatWhen(start, config.timezone, "es")}. Falta autorizarla en Citas.`, `Nombre: ${data.name}. WhatsApp: ${phone}`, car && `Auto: ${car}`, data.notes && `Motivo: ${data.notes}`].filter(Boolean).join("\n").replace(/^.*$/m, singleDot);
    await writeFromCustomer(tx, conversation.id, `contact:appt-${data.requestKey}`, asked, now, { chatContact: { name: data.name, phone, consent, version: contactVersion } });
    await notifyCustomer(tx, request, "created", start, config.timezone, new Date(now.getTime() + 1));
    await notifyOwner(tx, request, "review", now);
    await audit(tx, request, "create", null, { startTime: start.toISOString(), whatsappConsent: data.whatsappConsent });
    return { created: true as const, conversationId: conversation.id, leadCreated: lead.created, contactVersion };
  });

  if (result.created) {
    if (result.leadCreated) await recordMetric(orgId, METRIC_KEYS.LEADS_CAPTURED, 1, now);
    await notifyInboundMessage(orgId, result.conversationId);
  }
  return { request: (await getCustomerRequest(orgId, handle, now))!, contactVersion: result.contactVersion };
}

// ── Decidir ──────────────────────────────────────────────────────────────────

export type AppointmentDecision = { type: "approve" } | { type: "reject" } | { type: "propose"; startsAt: string };
const OUTCOME = { approve: "APPROVED", reject: "REJECTED", propose: "PROPOSED" } as const;

/** Cambia solicitud y cita juntas, solo si nadie las movió desde que se leyeron. */
async function transition(tx: Tx, current: AppointmentRequest, to: AppointmentRequestStatus, appointment: Prisma.AppointmentUpdateManyMutationInput, extra: Prisma.AppointmentRequestUncheckedUpdateManyInput = {}): Promise<AppointmentRequest> {
  const moved = await tx.appointmentRequest.updateMany({ where: { id: current.id, organizationId: current.organizationId, version: current.version, status: current.status }, data: { status: to, version: current.version + 1, ...extra } });
  const held = await tx.appointment.updateMany({ where: { id: current.appointmentId, organizationId: current.organizationId, status: "PENDING_APPROVAL" }, data: appointment });
  if (moved.count !== 1 || held.count !== 1) throw new AppointmentRequestError("stale");
  return tx.appointmentRequest.findFirstOrThrow({ where: { id: current.id, organizationId: current.organizationId } });
}

/**
 * Decisión del negocio sobre la versión que vio quien decide. Repetir la misma decisión (doble toque) no hace nada más; si
 * otra persona se adelantó, falla con `stale`. Quien llama comprueba antes el permiso (`appointments:authorize`).
 */
export async function decideAppointmentRequest(input: { organizationId: string; requestId: string; expectedVersion: number; decision: AppointmentDecision; userId: string; now?: Date }): Promise<{ status: AppointmentRequestStatus; repeated: boolean }> {
  const { organizationId, requestId, expectedVersion, decision, userId, now = new Date() } = input;
  const proposal = decision.type === "propose" ? { start: new Date(decision.startsAt), ...(await context(organizationId)) } : null;
  if (proposal && Number.isNaN(proposal.start.getTime())) throw new AppointmentRequestError("invalid");

  const result = await serializable(async (tx) => {
    const request = await tx.appointmentRequest.findFirst({ where: { id: requestId, organizationId }, include: { appointment: { select: { startTime: true } } } });
    if (!request) throw new AppointmentRequestError("not_found");
    const { appointment, ...current } = request;
    if (current.version === expectedVersion + 1 && current.decidedById === userId && current.status === OUTCOME[decision.type] && (!proposal || appointment.startTime.getTime() === proposal.start.getTime())) {
      return { status: current.status, repeated: true };
    }
    // Con otra hora propuesta le toca al cliente: el negocio puede cambiarla o rechazar, pero no confirmarla por él.
    if (current.version !== expectedVersion || !ACTIVE.includes(current.status) || (decision.type === "approve" && current.status !== "PENDING")) throw new AppointmentRequestError("stale");
    if (appointment.startTime <= now) throw new AppointmentRequestError("past");

    const decided = { decidedAt: now, decidedById: userId };
    const timezone = await timezoneOf(tx, organizationId);
    let start = appointment.startTime;
    let updated: AppointmentRequest;
    if (proposal) {
      start = proposal.start;
      if (start.getTime() === appointment.startTime.getTime()) throw new AppointmentRequestError("invalid");
      const config = await arrivalConfiguration(tx, organizationId, proposal.serviceId);
      const slots = await arrivalSlotsInTx(tx, organizationId, config, localDateString(start, config.timezone), now, current.appointmentId);
      if (!slots.includes(start.toISOString())) throw new AppointmentRequestError("slot_unavailable");
      updated = await transition(tx, current, "PROPOSED", { startTime: start, endTime: new Date(start.getTime() + config.service.durationMinutes * 60_000) }, decided);
    } else {
      updated = await transition(tx, current, OUTCOME[decision.type], { status: decision.type === "approve" ? "CONFIRMED" : "CANCELLED" }, decided);
    }
    await notifyCustomer(tx, updated, decision.type === "approve" ? "approved" : decision.type === "reject" ? "rejected" : "proposed", start, timezone, now);
    await audit(tx, updated, decision.type, userId, { fromStart: appointment.startTime.toISOString(), toStart: start.toISOString() });
    return { status: updated.status, repeated: false };
  });
  if (result.status === "APPROVED" && !result.repeated) await recordMetric(organizationId, METRIC_KEYS.APPOINTMENTS_BOOKED, 1, now);
  return result;
}

/** El cliente acepta la hora propuesta (queda confirmada: el negocio ya la ofreció) o retira su solicitud. */
export async function respondToAppointmentRequest(input: { organizationId: string; requesterHandle: string; requestId: string; expectedVersion: number; accept: boolean; now?: Date }): Promise<CustomerRequestView> {
  const { organizationId, requesterHandle, requestId, expectedVersion, accept, now = new Date() } = input;
  const target = accept ? "APPROVED" : "WITHDRAWN";
  const confirmed = await serializable(async (tx) => {
    const request = await tx.appointmentRequest.findFirst({ where: { id: requestId, organizationId, requesterHandle }, include: { appointment: { select: { startTime: true } } } });
    if (!request) throw new AppointmentRequestError("not_found");
    const { appointment, ...current } = request;
    if (current.version === expectedVersion + 1 && current.status === target) return false;
    if (current.version !== expectedVersion || !ACTIVE.includes(current.status) || (accept && current.status !== "PROPOSED")) throw new AppointmentRequestError("stale");
    if (accept && appointment.startTime <= now) throw new AppointmentRequestError("past");
    const updated = await transition(tx, current, target, { status: accept ? "CONFIRMED" : "CANCELLED" });
    const timezone = await timezoneOf(tx, organizationId);
    if (updated.conversationId) await writeFromCustomer(tx, updated.conversationId, `appt:${updated.id}:v${updated.version}:answer`, `${accept ? "Aceptó la hora propuesta" : "Canceló su solicitud de cita"}: ${formatWhen(appointment.startTime, timezone, "es")}.`.replace(/\.\.$/, "."), now);
    await notifyCustomer(tx, updated, accept ? "approved" : "withdrawn", appointment.startTime, timezone, new Date(now.getTime() + 1));
    await notifyOwner(tx, updated, accept ? "accepted" : "withdrawn", now);
    await audit(tx, updated, accept ? "customer_accept" : "customer_withdraw", null, { startTime: appointment.startTime.toISOString() });
    return accept;
  });
  if (confirmed) await recordMetric(organizationId, METRIC_KEYS.APPOINTMENTS_BOOKED, 1, now);
  return (await getCustomerRequest(organizationId, requesterHandle, now))!;
}

/**
 * El equipo movió una cita ya autorizada o le cambió el estado con las acciones normales. Se llama en la misma transacción,
 * después del cambio: sube la versión (los avisos anteriores ya no salen) y lo deja en la conversación del cliente, según cómo
 * quedó la cita. Devuelve si hay que recordarle al equipo que le avise: el cliente solo lo ve si vuelve al chat. Una cita que
 * no vino del chat no hace nada.
 */
const STATUS_NOTICE = { SCHEDULED: "scheduled", CONFIRMED: "approved", CANCELLED: "cancelled", COMPLETED: "completed", NO_SHOW: "no_show" } as const;
export async function noteStaffChange(tx: Tx, input: { organizationId: string; appointmentId: string; change: "time" | "status"; userId: string; now?: Date }): Promise<boolean> {
  const { organizationId, appointmentId, change, userId, now = new Date() } = input;
  const request = await tx.appointmentRequest.findFirst({ where: { organizationId, appointmentId, status: "APPROVED" }, include: { appointment: { select: { startTime: true, status: true } } } });
  if (!request || request.appointment.status === "PENDING_APPROVAL") return false;
  const kind = change === "time" ? "rescheduled" : STATUS_NOTICE[request.appointment.status];
  // Versión nueva por cada cambio: así cada aviso tiene su llave, aunque la cita vuelva a una hora anterior.
  const updated = await tx.appointmentRequest.update({ where: { id: request.id }, data: { version: { increment: 1 } } });
  await notifyCustomer(tx, updated, kind, request.appointment.startTime, await timezoneOf(tx, organizationId), now);
  await audit(tx, updated, `staff_${kind}`, userId, { startTime: request.appointment.startTime.toISOString() });
  return kind !== "completed" && kind !== "no_show";
}

// ── Reloj ────────────────────────────────────────────────────────────────────

/**
 * Lo llama el tick existente (cada 5 min):
 * 1. Llegó la hora sin respuesta: la solicitud vence y la cita se cancela. Nunca se confirma por silencio.
 * 2. Pasaron X horas sin respuesta del negocio: el cliente recibe una sola vez «está en revisión»; sigue pendiente.
 */
export async function processAppointmentRequests(now = new Date(), opts: { organizationId?: string; limit?: number } = {}): Promise<{ expired: number; reviewed: number }> {
  const scope = opts.organizationId ? { organizationId: opts.organizationId } : {};
  const take = opts.limit ?? 100;
  const result = { expired: 0, reviewed: 0 };
  const include = { appointment: { select: { startTime: true } } };

  const overdue = await prisma.appointmentRequest.findMany({ where: { ...scope, status: { in: ACTIVE }, appointment: { startTime: { lte: now } } }, orderBy: { createdAt: "asc" }, take, include });
  for (const { appointment, ...current } of overdue) {
    try {
      await prisma.$transaction(async (tx) => {
        const updated = await transition(tx, current, "EXPIRED", { status: "CANCELLED" });
        await notifyCustomer(tx, updated, "expired", appointment.startTime, await timezoneOf(tx, current.organizationId), now);
        await audit(tx, updated, "expire", null, { startTime: appointment.startTime.toISOString(), waitingFor: current.status === "PENDING" ? "business" : "customer" });
      });
      result.expired++;
    } catch (error) {
      // Alguien decidió en ese instante: gana esa decisión. Cualquier otro fallo se registra y se reintenta en el siguiente ciclo.
      if (!(error instanceof AppointmentRequestError)) console.error("[appointments] request could not expire; the next tick retries", { requestId: current.id });
    }
  }

  const waiting = await prisma.appointmentRequest.findMany({ where: { ...scope, status: "PENDING", reviewNoticeAt: null, reviewDueAt: { lte: now }, appointment: { startTime: { gt: now } } }, orderBy: { reviewDueAt: "asc" }, take, include });
  for (const { appointment, ...current } of waiting) {
    try {
      const sent = await prisma.$transaction(async (tx) => {
        // No cambia la versión: quien tenga la ficha abierta todavía puede decidir.
        const claimed = await tx.appointmentRequest.updateMany({ where: { id: current.id, status: "PENDING", reviewNoticeAt: null }, data: { reviewNoticeAt: now } });
        if (!claimed.count) return false;
        await notifyCustomer(tx, current, "in_review", appointment.startTime, await timezoneOf(tx, current.organizationId), now);
        return true;
      });
      if (sent) result.reviewed++;
    } catch {
      console.error("[appointments] review notice failed; the next tick retries", { requestId: current.id });
    }
  }
  return result;
}

// ── Para el portal ───────────────────────────────────────────────────────────

export type StaffRequestView = { id: string; version: number; status: "PENDING" | "PROPOSED"; createdAt: string; inReview: boolean; whatsappAllowed: boolean; samePhone: boolean };

/** Solicitud abierta de una cita. `samePhone` avisa que ya hay otro contacto con ese teléfono (no se unen solos). */
export async function getStaffRequest(organizationId: string, appointmentId: string): Promise<StaffRequestView | null> {
  const request = await prisma.appointmentRequest.findFirst({ where: { organizationId, appointmentId, status: { in: ACTIVE } }, include: { appointment: { select: { leadId: true, lead: { select: { phoneKey: true } } } } } });
  if (!request) return null;
  const { leadId, lead } = request.appointment;
  const key = request.phoneKey ?? lead?.phoneKey;
  const samePhone = !!key && (await prisma.lead.count({ where: { organizationId, deletedAt: null, phoneKey: key, id: { not: leadId! } } })) > 0;
  return { id: request.id, version: request.version, status: request.status as "PENDING" | "PROPOSED", createdAt: request.createdAt.toISOString(), inReview: !!request.reviewNoticeAt, whatsappAllowed: mayNotifyByWhatsapp(request) && !(await isOptedOut(organizationId, request.whatsappConsentPhone)), samePhone };
}

/** Campana de quien puede decidir: lo que espera su respuesta, lo más próximo primero. Vuelve a contar como nuevo al pasar el plazo. */
export async function getAppointmentBellItems(organizationId: string, now = new Date()) {
  const waiting = await prisma.appointmentRequest.findMany({
    where: { organizationId, status: "PENDING", appointment: { startTime: { gt: now } } }, orderBy: { appointment: { startTime: "asc" } }, take: 5,
    select: { createdAt: true, reviewNoticeAt: true, appointmentId: true, requesterName: true, appointment: { select: { startTime: true, lead: { select: { name: true } } } }, organization: { select: { timezone: true } } },
  });
  const troubled = await customerNoticeTrouble(organizationId, {}, now);
  return [...waiting.map((r) => ({
    type: "appointment_request",
    label: "Cita por autorizar",
    detail: `${r.requesterName ?? r.appointment.lead?.name ?? "Sin nombre"} — ${new Intl.DateTimeFormat("es-MX", { timeZone: r.organization.timezone, dateStyle: "medium", timeStyle: "short" }).format(r.appointment.startTime)}`,
    href: `/portal/appointments/${r.appointmentId}`,
    at: r.reviewNoticeAt ?? r.createdAt,
  })), ...troubled.map((n) => ({
    type: "appointment_notice",
    label: n.trouble === "uncertain" ? "Aviso de cita sin confirmar" : "Aviso de cita que no salió",
    detail: `${n.name ?? "Sin nombre"} — escríbele por WhatsApp`,
    href: `/portal/appointments/${n.appointmentId}`,
    at: n.at,
  }))];
}

/** Pasado esto, un envío que sigue reservado es de un proceso que murió: no se sabe si salió. */
export const NOTICE_STALE_MS = 2 * 60_000;

/** Avisos al cliente que no salieron o que no se sabe si salieron, mientras sigan vigentes: la cita no ha cambiado ni pasado. */
export async function customerNoticeTrouble(organizationId: string, request: Prisma.AppointmentRequestWhereInput = {}, now = new Date()): Promise<{ trouble: "uncertain" | "rejected"; appointmentId: string; name: string | null; at: Date }[]> {
  const notices = await prisma.appointmentNotice.findMany({
    where: {
      organizationId, audience: "customer", claimedAt: { gt: new Date(now.getTime() - 48 * HOUR) }, request: { ...request, appointment: { startTime: { gt: now } } },
      OR: [{ status: { in: ["UNCERTAIN", "REJECTED"] } }, { status: "SENDING", claimedAt: { lt: new Date(now.getTime() - NOTICE_STALE_MS) } }],
    },
    orderBy: { claimedAt: "desc" }, take: 20,
    select: { status: true, version: true, claimedAt: true, request: { select: { version: true, appointmentId: true, requesterName: true } } },
  });
  return notices.filter((n) => n.version === n.request.version).slice(0, 5).map((n) => ({ trouble: n.status === "REJECTED" ? "rejected" as const : "uncertain" as const, appointmentId: n.request.appointmentId, name: n.request.requesterName, at: n.claimedAt }));
}

/** Horarios reales para proponer. No cuenta como ocupado el que ya aparta esta misma solicitud. */
export async function getProposalSlots(organizationId: string, requestId: string, day: string, now = new Date()): Promise<string[]> {
  const { serviceId } = await context(organizationId);
  return serializable(async (tx) => {
    const request = await tx.appointmentRequest.findFirst({ where: { id: requestId, organizationId, status: { in: ACTIVE } }, include: { appointment: { select: { startTime: true } } } });
    if (!request) throw new AppointmentRequestError("not_found");
    const slots = await arrivalSlotsInTx(tx, organizationId, await arrivalConfiguration(tx, organizationId, serviceId), day, now, request.appointmentId);
    return slots.filter((slot) => slot !== request.appointment.startTime.toISOString());
  });
}

/** Baja (BAJA / STOP): retira también el permiso ya dado para las citas de ese teléfono. La lista de bajas cubre las siguientes. */
export async function revokeStatusConsentByPhone(organizationId: string, phone: unknown, now = new Date(), db: Tx = prisma): Promise<number> {
  const normalized = typeof phone === "string" ? normalizeWhatsapp(phone) : null;
  const key = phoneKey(normalized);
  if (!key) return 0;
  const { count } = await db.appointmentRequest.updateMany({ where: { organizationId, whatsappRevokedAt: null, whatsappConsentPhone: { endsWith: key } }, data: { whatsappRevokedAt: now } });
  return count;
}
