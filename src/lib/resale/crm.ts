// Solo servidor. Adaptador Reventa → CRM: si la organización tiene el módulo CRM, cada interesado de Reventa
// queda ligado a un Lead del CRM existente (mismo camino que el CRM: tope del plan, llave de teléfono, enlace de
// conversaciones y clientes, auditoría y métrica). Sin CRM no hace nada: Reventa sigue funcionando sola.
// El CRM no recibe costos, pisos ni ganancias: solo el contacto y una nota de lo que preguntó o compró.

import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/modules";
import { withPlanCapacity } from "@/lib/plan-limits";
import { phoneKey } from "@/lib/phone";
import { linkOrphanConversations, linkOrphanCustomers } from "@/lib/crm-link";
import { logAudit } from "@/lib/audit";
import { recordMetric, METRIC_KEYS } from "@/lib/metrics";
import { getDefaultPipeline } from "@/lib/pipelines";
import { syncLeadStatusFromOpportunity } from "@/lib/lead-status-sync";
import type { LeadStatus } from "@prisma/client";

export const RESALE_LEAD_SOURCE = "reventa";

export type InquiryContact = { name?: string | null; phone?: string | null; email?: string | null };

/**
 * Devuelve el id del Lead (reutilizado o creado) o null si no aplica: sin módulo CRM, sin nombre, o si el plan
 * ya no admite más leads (el interesado se guarda igual en Reventa, sin enlace).
 * Duplicados: se reutiliza el Lead con el mismo teléfono o correo. Sin teléfono ni correo (común en Marketplace),
 * se reutiliza un Lead de Reventa con el mismo nombre y sin teléfono, para no crear uno por cada pregunta.
 */
export async function ensureLeadForInquiry(organizationId: string, userId: string | null, c: InquiryContact): Promise<{ leadId: string; created: boolean } | null> {
  if (!(await hasModule(organizationId, "CRM"))) return null;
  const name = c.name?.trim();
  if (!name) return null;
  const key = phoneKey(c.phone);
  const email = c.email?.trim().toLowerCase() || null;
  const existing = await prisma.lead.findFirst({
    where: key || email
      ? { organizationId, deletedAt: null, OR: [...(key ? [{ phoneKey: key }] : []), ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : [])] }
      : { organizationId, deletedAt: null, source: RESALE_LEAD_SOURCE, phoneKey: null, email: null, name: { equals: name, mode: "insensitive" as const } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (existing) return { leadId: existing.id, created: false };
  let lead: { id: string; name: string; phone: string | null; source: string | null };
  try {
    lead = await withPlanCapacity(organizationId, "leads", (tx) =>
      tx.lead.create({
        data: { organizationId, name: name.slice(0, 120), phone: c.phone?.trim() || null, phoneKey: key, email, source: RESALE_LEAD_SOURCE, tags: ["reventa"] },
        select: { id: true, name: true, phone: true, source: true },
      }),
    );
  } catch {
    // Tope de leads del plan u otro error del CRM: no se bloquea la operación de Reventa.
    return null;
  }
  await linkOrphanConversations(organizationId, lead.id, lead.phone);
  await linkOrphanCustomers(organizationId, lead.id, lead.phone);
  await logAudit({ organizationId, userId, action: "lead.create", resource: "Lead", resourceId: lead.id, metadata: { name: lead.name, source: lead.source, via: "reventa" } });
  await recordMetric(organizationId, METRIC_KEYS.LEADS_CAPTURED);
  return { leadId: lead.id, created: true };
}

/** El contacto vigente: si se fusionó en el CRM, el que se conservó (sigue la cadena); si se borró, null. */
async function activeLeadId(organizationId: string, leadId: string): Promise<string | null> {
  let id = leadId;
  for (let i = 0; i < 5; i++) {
    const lead = await prisma.lead.findFirst({ where: { id, organizationId }, select: { deletedAt: true } });
    if (!lead) return null;
    if (!lead.deletedAt) return id;
    const merge = await prisma.auditLog.findFirst({ where: { organizationId, action: "lead.merge", metadata: { path: ["mergedFromId"], equals: id } }, orderBy: { createdAt: "desc" }, select: { resourceId: true } });
    if (!merge?.resourceId) return null;
    id = merge.resourceId;
  }
  return null;
}

/**
 * Repara interesados cuyo contacto ya no existe en el CRM (fusionado o borrado antes de la ronda 3). Fusionado:
 * se liga al contacto que se conservó. Borrado: se vuelve a ligar (o crear) con su nombre y teléfono. Así «Ver
 * contacto» nunca abre un 404. Devuelve el mapa inquiryId → leadId vigente.
 */
export async function healInquiryLeads(organizationId: string, userId: string | null, inquiries: { id: string; leadId: string | null; contactName: string | null }[]) {
  const result = new Map<string, string | null>();
  if (!inquiries.some((q) => q.leadId) || !(await hasModule(organizationId, "CRM"))) {
    for (const q of inquiries) result.set(q.id, q.leadId);
    return result;
  }
  const ids = [...new Set(inquiries.map((q) => q.leadId).filter((x): x is string => Boolean(x)))];
  const active = new Set((await prisma.lead.findMany({ where: { id: { in: ids }, organizationId, deletedAt: null }, select: { id: true } })).map((l) => l.id));
  for (const q of inquiries) {
    if (!q.leadId || active.has(q.leadId)) { result.set(q.id, q.leadId); continue; }
    let target = await activeLeadId(organizationId, q.leadId);
    if (!target) {
      const old = await prisma.lead.findFirst({ where: { id: q.leadId, organizationId }, select: { name: true, phone: true, email: true } });
      target = (await ensureLeadForInquiry(organizationId, userId, { name: q.contactName ?? old?.name, phone: old?.phone, email: old?.email }))?.leadId ?? null;
    }
    if (target && target !== q.leadId) {
      try {
        await prisma.$transaction([
          prisma.resaleInquiry.updateMany({ where: { id: q.id, organizationId }, data: { leadId: target } }),
          prisma.resaleReservation.updateMany({ where: { organizationId, inquiryId: q.id, leadId: q.leadId }, data: { leadId: target } }),
          prisma.resaleSale.updateMany({ where: { organizationId, inquiryId: q.id, leadId: q.leadId }, data: { leadId: target } }),
        ]);
      } catch {
        console.error("[resale] heal lead link failed");
      }
    }
    result.set(q.id, target);
  }
  return result;
}

/** Nota en el historial del Lead (qué preguntó, apartó o compró). Nunca incluye costo, piso ni ganancia. */
export async function addResaleNote(organizationId: string, leadId: string | null | undefined, userId: string | null, content: string) {
  if (!leadId) return;
  try {
    const text = content.slice(0, 1000);
    // Sin notas repetidas seguidas: si la última nota del contacto es la misma (doble toque, misma pregunta),
    // no se vuelve a escribir. Un segundo apartado después de liberar sí deja su nota.
    const last = await prisma.note.findFirst({ where: { organizationId, leadId }, orderBy: { createdAt: "desc" }, select: { content: true, createdAt: true } });
    if (last && last.content === text && Date.now() - last.createdAt.getTime() < 12 * 3_600_000) return;
    await prisma.note.create({ data: { organizationId, leadId, authorId: userId, content: text } });
  } catch {
    console.error("[resale] CRM note failed");
  }
}

// ───────────── Avance del CRM con Reventa (revisión 11-dic) ─────────────
// Interesado → Contactado · Ofertó → Calificado · Apartado → Propuesta · Vendido → Ganado · No compró → Perdido.
// Se usa la etapa del embudo principal que lleva a ese estado; el estado del contacto lo sincroniza la misma regla del CRM.

export type InquiryPhase = "INTERESADO" | "OFERTO" | "APARTADO" | "VENDIDO" | "NO_COMPRO" | "REABIERTO";
const PHASE_STATUS: Record<InquiryPhase, LeadStatus> = { INTERESADO: "CONTACTED", OFERTO: "QUALIFIED", APARTADO: "PROPOSAL", VENDIDO: "WON", NO_COMPRO: "LOST", REABIERTO: "PROPOSAL" };
const OPEN_ORDER: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL"];

async function stageForStatus(organizationId: string, target: LeadStatus) {
  const pipeline = await getDefaultPipeline(organizationId);
  if (!pipeline) return null;
  const stages = await prisma.pipelineStage.findMany({ where: { pipelineId: pipeline.id }, orderBy: { order: "asc" } });
  if (target === "WON") return stages.find((s) => s.isWon) ?? null;
  if (target === "LOST") return stages.find((s) => s.isLost) ?? null;
  const exact = stages.find((s) => s.leadStatus === target && !s.isWon && !s.isLost);
  if (exact) return exact;
  // Embudo personalizado sin estados: se elige por posición entre las etapas abiertas.
  const open = stages.filter((s) => !s.isWon && !s.isLost);
  if (!open.length) return null;
  const rank = Math.max(0, OPEN_ORDER.indexOf(target));
  return open[Math.min(open.length - 1, Math.round((rank / (OPEN_ORDER.length - 1)) * (open.length - 1)))];
}

/** Mueve (o crea) la oportunidad del interesado a la etapa de la fase. Nunca rompe la operación de Reventa. */
export async function syncInquiryToCrm(organizationId: string, userId: string | null, inquiryId: string, phase: InquiryPhase, opts: { amount?: number | null } = {}) {
  try {
    if (!(await hasModule(organizationId, "CRM"))) return;
    const inq = await prisma.resaleInquiry.findFirst({ where: { id: inquiryId, organizationId }, include: { product: { select: { title: true, prices: { where: { supersededAt: null }, select: { listPrice: true }, take: 1 } } } } });
    if (!inq?.leadId) return;
    const target = PHASE_STATUS[phase];
    const stage = await stageForStatus(organizationId, target);
    if (!stage) return;
    const closing = target === "WON" || target === "LOST";
    const amount = opts.amount ?? (inq.product.prices[0] ? Number(inq.product.prices[0].listPrice) : null);
    let opportunityId = inq.opportunityId;
    const existing = opportunityId ? await prisma.opportunity.findFirst({ where: { id: opportunityId, organizationId } }) : null;
    if (!existing) {
      const opp = await prisma.opportunity.create({
        data: { organizationId, leadId: inq.leadId, pipelineStageId: stage.id, title: `Reventa: ${inq.product.title}`.slice(0, 200), amount, ownerId: userId, tags: ["reventa"], closedAt: closing ? new Date() : null },
      });
      opportunityId = opp.id;
      await prisma.resaleInquiry.update({ where: { id: inq.id }, data: { opportunityId } });
    } else {
      await prisma.opportunity.update({ where: { id: existing.id }, data: { pipelineStageId: stage.id, ...(amount !== null ? { amount } : {}), closedAt: closing ? new Date() : null } });
    }
    await syncLeadStatusFromOpportunity({ organizationId, opportunityId: opportunityId!, userId });
    await alignLeadStatus(organizationId, inq.leadId);
  } catch {
    console.error("[resale] CRM sync failed");
  }
}

/**
 * El estado del contacto cuenta la misma historia que sus oportunidades: ganado si alguna está ganada; si no, la
 * etapa abierta más avanzada; si todas están perdidas, perdido. Así, al liberar un apartado, contacto y
 * oportunidad regresan juntos a «Contactado» (la regla general del CRM solo avanza, nunca regresa).
 */
async function alignLeadStatus(organizationId: string, leadId: string) {
  const opps = await prisma.opportunity.findMany({ where: { organizationId, leadId }, select: { pipelineStage: { select: { order: true, isWon: true, isLost: true, leadStatus: true } } } });
  if (!opps.length) return;
  const stages = opps.map((o) => o.pipelineStage);
  let status: LeadStatus | null = null;
  if (stages.some((s) => s.isWon)) status = "WON";
  else {
    const open = stages.filter((s) => !s.isLost).sort((x, y) => y.order - x.order);
    status = open.length ? open[0].leadStatus ?? null : "LOST";
  }
  if (!status) return;
  await prisma.lead.updateMany({ where: { id: leadId, organizationId, status: { not: status } }, data: { status } });
}

/** Tarea ligada al contacto (y a su oportunidad) para que aparezca en su ficha del CRM. */
export async function createLeadTask(organizationId: string, userId: string | null, t: { leadId: string | null; opportunityId?: string | null; title: string; description?: string; dueAt: Date; priority?: "NORMAL" | "HIGH" }) {
  try {
    // Una sola tarea por asunto: si ya existe (p. ej. «cobrar y entregar» de un apartado liberado), se reabre.
    if (t.leadId) {
      const existing = await prisma.task.findFirst({ where: { organizationId, leadId: t.leadId, title: t.title.slice(0, 200) }, orderBy: { createdAt: "desc" }, select: { id: true } });
      if (existing) {
        await prisma.task.update({ where: { id: existing.id }, data: { status: "OPEN", completedAt: null, completedById: null, dueAt: t.dueAt, description: t.description?.slice(0, 2000), priority: t.priority ?? "NORMAL", opportunityId: t.opportunityId ?? null } });
        return existing.id;
      }
    }
    const task = await prisma.task.create({
      data: { organizationId, title: t.title.slice(0, 200), description: t.description?.slice(0, 2000), type: "OTHER", priority: t.priority ?? "NORMAL", dueAt: t.dueAt, leadId: t.leadId, opportunityId: t.opportunityId ?? null, assigneeId: userId, createdById: userId },
      select: { id: true },
    });
    return task.id;
  } catch {
    return null;
  }
}

export async function completeTasks(organizationId: string, taskIds: (string | null | undefined)[], userId: string | null) {
  const ids = taskIds.filter((x): x is string => Boolean(x));
  if (!ids.length) return;
  await prisma.task.updateMany({ where: { organizationId, id: { in: ids }, status: "OPEN" }, data: { status: "DONE", completedAt: new Date(), completedById: userId } });
}

/** Ofertas debajo del piso que siguen esperando respuesta: se marcan atendidas y se cierran sus tareas. */
export async function resolveEscalatedOffers(organizationId: string, userId: string | null, where: { productId?: string; inquiryId?: string; offerId?: string }, status: "RECHAZADA" | "ACEPTADA" | "EXPIRADA" = "RECHAZADA") {
  const offers = await prisma.resaleOffer.findMany({ where: { organizationId, status: "ESCALADA", ...(where.offerId ? { id: where.offerId } : {}), ...(where.productId ? { productId: where.productId } : {}), ...(where.inquiryId ? { inquiryId: where.inquiryId } : {}) }, select: { id: true, taskId: true } });
  if (!offers.length) return 0;
  await prisma.resaleOffer.updateMany({ where: { id: { in: offers.map((o) => o.id) } }, data: { status } });
  await completeTasks(organizationId, offers.map((o) => o.taskId), userId);
  return offers.length;
}

