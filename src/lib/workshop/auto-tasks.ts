import type { TaskPriority, TaskType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/modules";

// Seguimientos que el CRM abre y cierra solo. El id sale de lo que los provoca: repetir el aviso nunca crea otra tarea.
type AutoTask = { id: string; organizationId: string; title: string; description?: string; type: TaskType; priority?: TaskPriority; dueAt: Date; leadId?: string | null; assigneeId?: string | null };

async function openTask({ id, organizationId, ...task }: AutoTask, moves = false) {
  const owner = task.assigneeId ?? (await prisma.user.findFirst({ where: { organizationId, isActive: true, role: "OWNER" }, orderBy: { createdAt: "asc" }, select: { id: true } }))?.id ?? null;
  const data = { ...task, assigneeId: owner, remindAt: task.dueAt };
  const existing = await prisma.task.findFirst({ where: { id, organizationId }, select: { status: true } });
  if (existing?.status === "OPEN") {
    // La misma tarea, con el dato al día (una cita que se movió). La hora solo cambia si cambió lo que la provoca.
    if (moves) await prisma.task.update({ where: { id }, data: { title: task.title, dueAt: task.dueAt, remindAt: task.dueAt } });
    return;
  }
  await prisma.task.upsert({ where: { id }, create: { id, organizationId, ...data }, update: { ...data, status: "OPEN", completedAt: null, completedById: null, reminderSentAt: null } });
}
const closeTask = (id: string, organizationId: string) => prisma.task.updateMany({ where: { id, organizationId, status: "OPEN" }, data: { status: "DONE", completedAt: new Date() } });

/** Un seguimiento que no se pudo abrir o cerrar no debe tirar lo que ya se guardó. */
async function quietly(what: string, run: () => Promise<unknown>) {
  try { await run(); } catch (error) { console.error(`[auto-tasks] ${what}`, error instanceof Error ? error.name : "error"); }
}

const escalationId = (conversationId: string) => `escalada-${conversationId}`;
/** Una conversación pasó a una persona: queda una tarea para hoy, ligada al contacto si ya existe. */
export const taskForEscalation = (organizationId: string, conversationId: string) => quietly("escalada", async () => {
  if (!(await hasModule(organizationId, "WORKSHOP"))) return;
  const c = await prisma.conversation.findFirst({ where: { id: conversationId, organizationId, status: "ESCALATED" }, select: { contactName: true, contactPhone: true, leadId: true, assignedToId: true } });
  if (!c) return;
  await openTask({ id: escalationId(conversationId), organizationId, title: `Contestar a ${c.contactName ?? c.contactPhone ?? "un visitante del sitio"}`, description: `El asistente pasó esta conversación a una persona. Ábrela en Mensajes: /portal/conversations/${conversationId}`, type: "WHATSAPP", priority: "HIGH", dueAt: new Date(Date.now() + 60 * 60_000), leadId: c.leadId, assigneeId: c.assignedToId });
});
export const closeEscalationTask = (organizationId: string, conversationId: string) => quietly("escalada", () => closeTask(escalationId(conversationId), organizationId));

/** Días que se esperan antes de preguntar por una cotización enviada. */
const QUOTE_FOLLOW_UP_DAYS = 2;
const quoteTaskId = (quoteId: string) => `cotizacion-${quoteId}`;
export const taskForSentQuote = (organizationId: string, quoteId: string) => quietly("cotización", async () => {
  const q = await prisma.workshopQuote.findFirst({ where: { id: quoteId, organizationId, estado: "ENVIADA" }, select: { folio: true, servicioTitulo: true, creadoPorId: true, customer: { select: { name: true, phone: true, leadId: true } } } });
  if (!q) return;
  await openTask({ id: quoteTaskId(quoteId), organizationId, title: `Preguntar a ${q.customer.name ?? q.customer.phone} por la cotización ${q.folio}`, description: `${q.servicioTitulo}. Se cierra sola cuando la cotización se autoriza o se cierra.`, type: "WHATSAPP", dueAt: new Date(Date.now() + QUOTE_FOLLOW_UP_DAYS * 86_400_000), leadId: q.customer.leadId, assigneeId: q.creadoPorId });
});
export const closeQuoteTask = (organizationId: string, quoteId: string) => quietly("cotización", () => closeTask(quoteTaskId(quoteId), organizationId));

const CREDIT_FOLLOW_UP_DAYS = 7;
/** Deja los seguimientos de una orden como está ahora: avisar que el auto está listo y cobrar lo que quedó a crédito. */
export const syncOrderTasks = (organizationId: string, orderId: string) => quietly("orden", async () => {
  const ready = `orden-lista-${orderId}`, credit = `orden-saldo-${orderId}`;
  const o = await prisma.workshopWorkOrder.findFirst({ where: { id: orderId, organizationId }, select: { folio: true, estado: true, saldo: true, customer: { select: { name: true, phone: true, leadId: true } }, vehicle: { select: { marca: true, modelo: true } } } });
  if (!o) return;
  const who = o.customer.name ?? o.customer.phone, car = `${o.vehicle.marca} ${o.vehicle.modelo}`;
  const base = { organizationId, type: "CALL" as const, leadId: o.customer.leadId };
  if (o.estado === "LISTA_PARA_ENTREGA") await openTask({ ...base, id: ready, title: `Avisar a ${who} que su ${car} está listo`, description: `Orden ${o.folio}. Se cierra sola al entregar.`, priority: "HIGH", dueAt: new Date() });
  else await closeTask(ready, organizationId);
  if (o.estado === "ENTREGADA" && o.saldo.gt(0)) await openTask({ ...base, id: credit, title: `Cobrar a ${who} el saldo de ${o.folio}`, description: `Se entregó el ${car} con saldo pendiente. Se cierra sola cuando se paga todo.`, dueAt: new Date(Date.now() + CREDIT_FOLLOW_UP_DAYS * 86_400_000) });
  else await closeTask(credit, organizationId);
});

/** La cita en pie deja una tarea para recordársela al cliente un día antes; si se mueve, la tarea se mueve; si se cancela, se cierra. */
export const syncAppointmentTask = (organizationId: string, appointmentId: string) => quietly("cita", async () => {
  if (!(await hasModule(organizationId, "WORKSHOP"))) return;
  const id = `cita-${appointmentId}`, now = Date.now();
  const a = await prisma.appointment.findFirst({ where: { id: appointmentId, organizationId }, select: { status: true, startTime: true, leadId: true, lead: { select: { name: true } }, organization: { select: { timezone: true } } } });
  if (!a || !["SCHEDULED", "CONFIRMED"].includes(a.status) || a.startTime.getTime() <= now) return void (await closeTask(id, organizationId));
  const when = a.startTime.toLocaleString("es-MX", { timeZone: a.organization.timezone, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  await openTask({ id, organizationId, type: "CALL", leadId: a.leadId, title: `Recordar su cita a ${a.lead?.name ?? "un cliente"}: ${when}`, description: "Se cierra sola si la cita se cancela o ya pasó.", dueAt: new Date(Math.max(now, a.startTime.getTime() - 86_400_000)) }, true);
});
