import type { Prisma } from "@prisma/client";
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
import { normalizeLine } from "@/lib/text";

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
  const name = normalizeLine(c.name);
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
export async function syncInquiryToCrm(organizationId: string, userId: string | null, inquiryId: string, phase: InquiryPhase, opts: { amount?: number | null; lossReason?: string } = {}) {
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
    let existing = opportunityId ? await prisma.opportunity.findFirst({ where: { id: opportunityId, organizationId } }) : null;
    if (!existing) {
      // Una sola oportunidad abierta por contacto y producto: si ya hay una de Reventa para este producto (de otra fila
      // de la misma persona), se reutiliza en vez de crear otra.
      const title = `Reventa: ${inq.product.title}`.slice(0, 200);
      const candidate = await prisma.opportunity.findFirst({ where: { organizationId, leadId: inq.leadId, title, tags: { has: "reventa" }, closedAt: null }, orderBy: { createdAt: "desc" } });
      // Una oportunidad sigue a una sola interesada (índice único, ronda 6): solo se reutiliza si nadie más la usa.
      const usedElsewhere = candidate ? await prisma.resaleInquiry.findFirst({ where: { organizationId, opportunityId: candidate.id, id: { not: inq.id } }, select: { id: true } }) : null;
      if (candidate && !usedElsewhere) {
        existing = candidate;
        opportunityId = candidate.id;
        await prisma.resaleInquiry.update({ where: { id: inq.id }, data: { opportunityId } });
      }
    }
    if (!existing) {
      const opp = await prisma.opportunity.create({
        data: { organizationId, leadId: inq.leadId, pipelineStageId: stage.id, title: `Reventa: ${inq.product.title}`.slice(0, 200), amount, ownerId: userId, tags: ["reventa"], closedAt: closing ? new Date() : null },
      });
      opportunityId = opp.id;
      await prisma.resaleInquiry.update({ where: { id: inq.id }, data: { opportunityId } });
      await logAudit({ organizationId, userId, action: "opportunity.create", resource: "Opportunity", resourceId: opp.id, metadata: { title: opp.title, toStageName: stage.name, via: "reventa" } });
    } else {
      await prisma.opportunity.update({ where: { id: existing.id }, data: { pipelineStageId: stage.id, ...(amount !== null ? { amount } : {}), closedAt: closing ? new Date() : null, ...(target === "LOST" && opts.lossReason ? { lossReason: opts.lossReason } : {}) } });
      // Ronda 8: el cambio de etapa queda en el historial del contacto (también al regresar, p. ej. al liberar).
      if (existing.pipelineStageId !== stage.id) {
        const from = await prisma.pipelineStage.findFirst({ where: { id: existing.pipelineStageId }, select: { name: true } });
        await logAudit({ organizationId, userId, action: "opportunity.stage_change", resource: "Opportunity", resourceId: existing.id, metadata: { fromStageName: from?.name ?? null, toStageName: stage.name, via: "reventa", phase } });
      }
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
  const lead = await prisma.lead.findFirst({ where: { id: leadId, organizationId }, select: { status: true } });
  if (!lead || lead.status === status) return;
  await prisma.lead.update({ where: { id: leadId }, data: { status } });
  // Ronda 8: el regreso de etapa (liberar, deshacer) también queda en el historial del contacto.
  await logAudit({ organizationId, action: "lead.status_change", resource: "Lead", resourceId: leadId, metadata: { from: lead.status, to: status, via: "reventa" } });
}

type InquiryStatusName = "INTERESADO" | "OFERTO" | "APARTADO" | "VENDIDO" | "NO_COMPRO";

/**
 * Datos viejos (antes de la ronda 4): la misma persona podía quedar en dos filas del mismo producto, con dos
 * oportunidades abiertas. Se juntan en una sola fila: ofertas, apartados, ventas y respuestas pasan a la que se
 * conserva, la oportunidad repetida se borra (sus tareas pasan a la que queda) y el estado es el real.
 */
export async function mergeDuplicateInquiries(organizationId: string, userId: string | null, productId: string) {
  const rows = await prisma.resaleInquiry.findMany({ where: { organizationId, productId, OR: [{ leadId: { not: null } }, { contactPhoneKey: { not: null } }] }, orderBy: { lastActivityAt: "desc" } });
  // Misma persona = mismo contacto del CRM o, sin contacto, mismo teléfono normalizado.
  const byLead = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = r.leadId ? `lead:${r.leadId}` : `pk:${r.contactPhoneKey}`;
    byLead.set(k, [...(byLead.get(k) ?? []), r]);
  }
  let merged = 0;
  for (const group of byLead.values()) {
    if (group.length < 2) continue;
    const active = await prisma.resaleReservation.findFirst({ where: { organizationId, productId, status: "ACTIVO", inquiryId: { in: group.map((g) => g.id) } }, select: { inquiryId: true } });
    const keep = group.find((g) => g.id === active?.inquiryId) ?? group[0];
    const others = group.filter((g) => g.id !== keep.id);
    const otherIds = others.map((o) => o.id);
    try {
      await prisma.$transaction(async (tx) => {
        await tx.resaleOffer.updateMany({ where: { organizationId, inquiryId: { in: otherIds } }, data: { inquiryId: keep.id } });
        await tx.resaleReservation.updateMany({ where: { organizationId, inquiryId: { in: otherIds } }, data: { inquiryId: keep.id } });
        await tx.resaleSale.updateMany({ where: { organizationId, inquiryId: { in: otherIds } }, data: { inquiryId: keep.id } });
        await tx.resaleSuggestedReply.updateMany({ where: { organizationId, inquiryId: { in: otherIds } }, data: { inquiryId: keep.id } });
        let keepOpp = keep.opportunityId;
        for (const o of others) {
          if (!o.opportunityId || o.opportunityId === keepOpp) continue;
          if (!keepOpp) { keepOpp = o.opportunityId; continue; }
          await tx.task.updateMany({ where: { organizationId, opportunityId: o.opportunityId }, data: { opportunityId: keepOpp } });
          await tx.opportunity.deleteMany({ where: { id: o.opportunityId, organizationId, tags: { has: "reventa" } } });
        }
        // Estado real: apartado activo > compró (venta vigente) > ofreció > preguntó; «no compró» solo si todas lo eran.
        const statuses = group.map((g) => g.status as InquiryStatusName);
        const hasSale = (await tx.resaleSale.count({ where: { organizationId, inquiryId: keep.id, status: "CONFIRMADA" } })) > 0;
        const hasOffer = (await tx.resaleOffer.count({ where: { organizationId, inquiryId: keep.id } })) > 0;
        const status: InquiryStatusName = active ? "APARTADO" : hasSale ? "VENDIDO" : statuses.every((x) => x === "NO_COMPRO") ? "NO_COMPRO" : hasOffer ? "OFERTO" : "INTERESADO";
        // Primero se borran las repetidas (liberan su teléfono en el índice único) y luego se completa la que queda.
        await tx.resaleInquiry.deleteMany({ where: { id: { in: otherIds }, organizationId } });
        const phone = keep.contactPhoneKey ?? others.find((o) => o.contactPhoneKey)?.contactPhoneKey ?? null;
        await tx.resaleInquiry.update({ where: { id: keep.id }, data: { status, opportunityId: keepOpp, contactPhoneKey: phone, lastActivityAt: group.reduce((d, g) => (g.lastActivityAt > d ? g.lastActivityAt : d), keep.lastActivityAt) } });
        await tx.auditLog.create({ data: { organizationId, userId, action: "resale.inquiry.merge_duplicates", resource: "ResaleInquiry", resourceId: keep.id, metadata: { merged: otherIds, statuses } } });
      });
      merged += others.length;
    } catch {
      console.error("[resale] merge duplicate inquiries failed");
    }
  }
  return merged;
}

/**
 * Datos viejos: la oportunidad del CRM puede haberse quedado en otra etapa (p. ej. «Propuesta» con el producto ya
 * disponible y sin apartado). Se compara cada interesado con su oportunidad y se corrige lo que no coincida.
 * Un «apartado» sin apartado activo regresa a «ofreció» o «interesado».
 */
export async function reconcileInquiryCrm(organizationId: string, userId: string | null, where: { productId?: string; inquiryIds?: string[] }) {
  if (!(await hasModule(organizationId, "CRM"))) return 0;
  const rows = await prisma.resaleInquiry.findMany({
    where: { organizationId, leadId: { not: null }, ...(where.productId ? { productId: where.productId } : {}), ...(where.inquiryIds ? { id: { in: where.inquiryIds } } : {}) },
    select: { id: true, status: true, opportunityId: true },
    take: 300,
  });
  if (!rows.length) return 0;
  const opps = await prisma.opportunity.findMany({ where: { organizationId, id: { in: rows.map((r) => r.opportunityId).filter((x): x is string => Boolean(x)) } }, select: { id: true, pipelineStageId: true } });
  const stageOf = new Map(opps.map((o) => [o.id, o.pipelineStageId]));
  const expected = new Map<LeadStatus, string | null>();
  const expectedStage = async (st: LeadStatus) => {
    if (!expected.has(st)) expected.set(st, (await stageForStatus(organizationId, st))?.id ?? null);
    return expected.get(st)!;
  };
  let fixed = 0;
  for (const r of rows) {
    let status = r.status as InquiryStatusName;
    if (status === "APARTADO") {
      const holding = await prisma.resaleReservation.count({ where: { organizationId, inquiryId: r.id, status: "ACTIVO" } });
      if (!holding) {
        status = (await prisma.resaleOffer.count({ where: { organizationId, inquiryId: r.id } })) > 0 ? "OFERTO" : "INTERESADO";
        await prisma.resaleInquiry.update({ where: { id: r.id }, data: { status } });
      }
    }
    const want = await expectedStage(PHASE_STATUS[status]);
    if (!want) continue;
    if (r.opportunityId && stageOf.get(r.opportunityId) === want) continue;
    await syncInquiryToCrm(organizationId, userId, r.id, status);
    fixed++;
  }
  return fixed;
}

/** Tarea ligada al contacto (y a su oportunidad) para que aparezca en su ficha del CRM. */
export async function createLeadTask(organizationId: string, userId: string | null, t: { leadId: string | null; opportunityId?: string | null; title: string; description?: string; dueAt: Date; priority?: "NORMAL" | "HIGH" }, db: Prisma.TransactionClient = prisma) {
  try {
    // Una sola tarea por asunto: si ya existe (p. ej. «cobrar y entregar» de un apartado liberado), se reabre.
    if (t.leadId) {
      const existing = await db.task.findFirst({ where: { organizationId, leadId: t.leadId, title: t.title.slice(0, 200) }, orderBy: { createdAt: "desc" }, select: { id: true } });
      if (existing) {
        await db.task.update({ where: { id: existing.id }, data: { status: "OPEN", completedAt: null, completedById: null, dueAt: t.dueAt, description: t.description?.slice(0, 2000), priority: t.priority ?? "NORMAL", opportunityId: t.opportunityId ?? null } });
        return existing.id;
      }
    }
    const task = await db.task.create({
      data: { organizationId, title: t.title.slice(0, 200), description: t.description?.slice(0, 2000), type: "OTHER", priority: t.priority ?? "NORMAL", dueAt: t.dueAt, leadId: t.leadId, opportunityId: t.opportunityId ?? null, assigneeId: userId, createdById: userId },
      select: { id: true },
    });
    return task.id;
  } catch (error) {
    if (db !== prisma) throw error;
    return null;
  }
}

export async function completeTasks(organizationId: string, taskIds: (string | null | undefined)[], userId: string | null, db: Prisma.TransactionClient = prisma) {
  const ids = taskIds.filter((x): x is string => Boolean(x));
  if (!ids.length) return;
  await db.task.updateMany({ where: { organizationId, id: { in: ids }, status: "OPEN" }, data: { status: "DONE", completedAt: new Date(), completedById: userId } });
}

/** Ofertas debajo del piso que siguen esperando respuesta: se marcan atendidas y se cierran sus tareas. */
export async function resolveEscalatedOffers(organizationId: string, userId: string | null, where: { productId?: string; inquiryId?: string; offerId?: string }, status: "RECHAZADA" | "ACEPTADA" | "EXPIRADA" = "RECHAZADA", db: Prisma.TransactionClient = prisma) {
  const offers = await db.resaleOffer.findMany({ where: { organizationId, status: "ESCALADA", ...(where.offerId ? { id: where.offerId } : {}), ...(where.productId ? { productId: where.productId } : {}), ...(where.inquiryId ? { inquiryId: where.inquiryId } : {}) }, select: { id: true, taskId: true } });
  if (!offers.length) return 0;
  await db.resaleOffer.updateMany({ where: { id: { in: offers.map((o) => o.id) } }, data: { status } });
  await completeTasks(organizationId, offers.map((o) => o.taskId), userId, db);
  return offers.length;
}

