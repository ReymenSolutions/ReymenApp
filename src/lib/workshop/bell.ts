import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/modules";
import type { BellKind } from "./bell-kinds";
import { collectionAlertsWhere } from "./collection-reminders";
import { mxn, plural } from "./format";
import { boardWhere } from "./panel-board";
import { webAppointmentsWhere } from "./web-appointments";

export type BellItem = { type: string; label: string; detail: string; href: string; at: Date };
const DAY = 86_400_000;

/** Un renglón por tipo de aviso, con cuántos hay: la misma cosa nunca sale dos veces. */
export async function getWorkshopBellItems(organizationId: string, role: UserRole, now = new Date()): Promise<BellItem[]> {
  if (!["OWNER", "ADMIN", "SUPER_ADMIN", "MANAGER"].includes(role) || !(await hasModule(organizationId, "WORKSHOP"))) return [];
  const money = role !== "MANAGER", where = boardWhere(organizationId, now), recent = { gte: new Date(now.getTime() - 3 * DAY) };
  const off = new Set((await prisma.workshopSettings.findUnique({ where: { organizationId }, select: { avisosApagados: true } }))?.avisosApagados ?? []);
  const base = "/portal/workshop?tab=";
  const car = { select: { marca: true, modelo: true } } as const;
  const [requests, requestCount, appointments, appointmentCount, cancelled, approved, notices, payments, sent, ready, overdue, failures] = await Promise.all([
    prisma.workshopLeadRequest.findFirst({ where: where.request, orderBy: { createdAt: "desc" }, select: { createdAt: true, marca: true, modelo: true, lead: { select: { name: true } } } }),
    prisma.workshopLeadRequest.count({ where: where.request }),
    // Las del chat por autorizar ya tienen su propio aviso.
    prisma.appointment.findFirst({ where: { AND: [webAppointmentsWhere(organizationId, now), { status: "SCHEDULED" }] }, orderBy: { createdAt: "desc" }, select: { createdAt: true, title: true, lead: { select: { name: true } } } }),
    prisma.appointment.count({ where: { AND: [webAppointmentsWhere(organizationId, now), { status: "SCHEDULED" }] } }),
    prisma.appointment.findMany({ where: { organizationId, status: "CANCELLED", updatedAt: recent }, orderBy: { updatedAt: "desc" }, take: 20, select: { id: true, updatedAt: true, title: true, lead: { select: { name: true } } } }),
    prisma.workshopQuote.findMany({ where: { organizationId, estado: "APROBADA", cerradaEn: null, workOrder: { is: null } }, orderBy: { aprobadaEn: "desc" }, take: 20, select: { id: true, folio: true, aprobadaEn: true, updatedAt: true, customer: { select: { name: true } } } }),
    money ? prisma.workshopPaymentNotice.findMany({ where: { organizationId, reviewedAt: null }, orderBy: { createdAt: "desc" }, take: 20, select: { createdAt: true, amount: true } }) : [],
    money ? prisma.workshopCashMovement.findMany({ where: { organizationId, tipo: "INGRESO", workOrderId: { not: null }, fecha: { gte: new Date(now.getTime() - DAY) } }, orderBy: { fecha: "desc" }, take: 50, select: { fecha: true, monto: true, workOrder: { select: { id: true, folio: true } } } }) : [],
    prisma.workshopQuote.findMany({ where: { organizationId, estado: "ENVIADA", cerradaEn: null, enviadaEn: { not: null } }, orderBy: { enviadaEn: "asc" }, take: 200, select: { enviadaEn: true, vigenciaDias: true, folio: true } }),
    prisma.workshopWorkOrder.findMany({ where: { organizationId, estado: "LISTA_PARA_ENTREGA" }, orderBy: { listaEn: "desc" }, take: 20, select: { folio: true, listaEn: true, updatedAt: true, vehicle: car } }),
    money ? prisma.workshopWorkOrder.findMany({ where: collectionAlertsWhere(organizationId, now), take: 20, orderBy: { listaEn: "asc" }, select: { folio: true, saldo: true, listaEn: true, updatedAt: true } }) : [],
    prisma.auditLog.findMany({ where: { organizationId, action: SITE_FAILURE, createdAt: recent }, orderBy: { createdAt: "desc" }, take: 20, select: { createdAt: true } }),
  ]);
  const expiring = sent.map((q) => ({ ...q, ends: q.enviadaEn!.getTime() + q.vigenciaDias * DAY })).filter((q) => q.ends >= now.getTime() && q.ends <= now.getTime() + 2 * DAY);
  const items: ({ kind: BellKind } & Omit<BellItem, "type">)[] = [];
  if (failures.length) items.push({ kind: "site", label: "El sitio no pudo guardar un envío", detail: `${plural(failures.length, "falla", "fallas")} en los últimos 3 días. Revisa Talleres → Configuración`, href: base + "settings#sitio-web", at: failures[0].createdAt });
  if (requests) items.push({ kind: "request", label: requestCount === 1 ? "Solicitud del sitio por cotizar" : `${requestCount} solicitudes del sitio por cotizar`, detail: `${requests.lead.name}, ${requests.marca} ${requests.modelo}`, href: base + "quotes&view=pending", at: requests.createdAt });
  if (appointments) items.push({ kind: "appointment", label: appointmentCount === 1 ? "Cita en línea por confirmar" : `${appointmentCount} citas en línea por confirmar`, detail: appointments.lead?.name ?? appointments.title, href: base + "quotes&view=pending#citas-sitio", at: appointments.createdAt });
  if (cancelled.length) items.push({ kind: "cancelled", label: cancelled.length === 1 ? "Cita cancelada" : `${cancelled.length} citas canceladas`, detail: cancelled[0].lead?.name ?? cancelled[0].title, href: cancelled.length === 1 ? `/portal/appointments/${cancelled[0].id}` : "/portal/appointments", at: cancelled[0].updatedAt });
  if (approved.length) items.push({ kind: "approved", label: approved.length === 1 ? "Cotización autorizada sin orden" : `${approved.length} cotizaciones autorizadas sin orden`, detail: `${approved[0].folio ?? ""} ${approved[0].customer.name ?? ""}`.trim(), href: base + (money ? "panel&do=autorizar" : "quotes&view=mine"), at: approved[0].aprobadaEn ?? approved[0].updatedAt });
  if (notices.length) items.push({ kind: "payment", label: notices.length === 1 ? "Pago avisado por revisar" : `${notices.length} pagos avisados por revisar`, detail: mxn(notices[0].amount), href: base + "panel&do=cobrar", at: notices[0].createdAt });
  else if (payments.length) items.push({ kind: "payment", label: payments.length === 1 ? "Pago registrado" : `${payments.length} pagos registrados en 24 horas`, detail: `${mxn(payments[0].monto)}, ${payments[0].workOrder?.folio ?? ""}`, href: payments.length === 1 && payments[0].workOrder ? `${base}orders&orderId=${payments[0].workOrder.id}` : base + "cash", at: payments[0].fecha });
  if (overdue.length) items.push({ kind: "overdue", label: overdue.length === 1 ? "Saldo atrasado" : `${overdue.length} saldos atrasados`, detail: `${overdue[0].folio}, ${mxn(overdue[0].saldo)}`, href: base + "panel&do=cobrar", at: overdue[0].listaEn ?? overdue[0].updatedAt });
  if (ready.length) items.push({ kind: "ready", label: ready.length === 1 ? "Auto listo para entregar" : `${ready.length} autos listos para entregar`, detail: `${ready[0].folio}, ${[ready[0].vehicle.marca, ready[0].vehicle.modelo].filter(Boolean).join(" ")}`, href: base + (money ? "panel&do=cobrar" : "orders"), at: ready[0].listaEn ?? ready[0].updatedAt });
  if (expiring.length) items.push({ kind: "expiring", label: expiring.length === 1 ? "Cotización por vencer" : `${expiring.length} cotizaciones por vencer`, detail: expiring[0].folio ?? "", href: base + "quotes&view=mine&status=expiring", at: new Date(expiring[0].ends - 2 * DAY) });
  return items.filter((item) => !off.has(item.kind)).map(({ kind, ...item }) => ({ type: `workshop_${kind}`, ...item }));
}

const SITE_FAILURE = "workshop.site.failed";
/** Un formulario del sitio llegó bien y no se pudo guardar: queda constancia y avisa en la campana, sin datos de la persona. */
export async function recordSiteFailure(organizationId: string | undefined, form: "cotizar" | "agendar" | "chat") {
  if (!organizationId) return;
  try { await prisma.auditLog.create({ data: { organizationId, action: SITE_FAILURE, resource: "Site", metadata: { form } } }); }
  catch { console.error("[workshop/site] tampoco se pudo guardar el aviso de falla", { form }); }
}

export type SiteStatus = { url: string | null; on: boolean; request: Date | null; appointment: Date | null; chat: Date | null; failures: number };
/** Qué ha llegado del sitio y si algo falló en los últimos 7 días. Null = este negocio no tiene sitio conectado. */
export async function siteStatus(organizationId: string, now = new Date()): Promise<SiteStatus | null> {
  if (organizationId !== process.env.WORKSHOP_WOLF_ORG_ID) return null;
  const [request, appointment, chat, failures] = await Promise.all([
    prisma.workshopLeadRequest.findFirst({ where: { organizationId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.appointment.findFirst({ where: { organizationId, source: { in: ["wolf_web", "wolf_smartcard", "wolf_chat"] } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.message.findFirst({ where: { role: "USER", conversation: { organizationId, channel: "webchat" } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.auditLog.count({ where: { organizationId, action: SITE_FAILURE, createdAt: { gte: new Date(now.getTime() - 7 * DAY) } } }),
  ]);
  let url: string | null = null;
  try { url = process.env.WORKSHOP_WOLF_SITE_ORIGIN ? new URL(process.env.WORKSHOP_WOLF_SITE_ORIGIN).origin : null; } catch { /* dirección mal escrita: se muestra como faltante */ }
  return { url, on: process.env.WORKSHOP_WOLF_LANDING_ENABLED === "true", request: request?.createdAt ?? null, appointment: appointment?.createdAt ?? null, chat: chat?.createdAt ?? null, failures };
}
