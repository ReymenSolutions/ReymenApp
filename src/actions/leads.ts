"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { withPlanCapacity } from "@/lib/plan-limits";
import { phoneKey } from "@/lib/phone";
import { linkOrphanConversations, linkOrphanCustomers } from "@/lib/crm-link";
import { assertModuleEnabled } from "@/lib/modules";
import { findPotentialDuplicateLeads } from "@/lib/duplicate-detection";
import { recordMetric, METRIC_KEYS } from "@/lib/metrics";
import type { LeadStatus, UserRole } from "@prisma/client";
import { UserError } from "@/lib/user-error";
import { normalizeLine } from "@/lib/text";
import { customerFromWonLead } from "@/lib/workshop/customers";

const createLeadSchema = z.object({
  // Ronda 11: el nombre conserva sus espacios (los raros se vuelven espacio normal).
  name: z.string().transform((v) => normalizeLine(v)).pipe(z.string().min(1)),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().optional(),
  source: z.string().optional(),
  notes: z.string().optional(),
});

export async function createLead(formData: FormData) {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  if (!can(session.user.role as UserRole, "leads:create")) throw new UserError("No autorizado");

  const parsed = createLeadSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email") || undefined,
    phone: formData.get("phone") || undefined,
    source: formData.get("source") || "manual",
    notes: formData.get("notes") || undefined,
  });

  if (!parsed.success) throw new UserError("Datos inválidos");

  await assertModuleEnabled(session.user.organizationId, "CRM");
  const organizationId = session.user.organizationId;
  // El formulario pide avisar antes de guardar: si ya existe ese teléfono o correo no se crea nada hasta que la persona lo confirme.
  if (formData.get("checkDuplicates") === "1") {
    const found = await findPotentialDuplicateLeads(organizationId, parsed.data);
    if (found.length) return { success: false as const, leadId: "", duplicates: found.map((d) => ({ id: d.id, name: d.name, email: d.email, phone: d.phone })) };
  }
  const lead = await withPlanCapacity(organizationId, "leads", (tx) =>
    tx.lead.create({
      data: {
        ...parsed.data,
        email: parsed.data.email || null,
        phoneKey: phoneKey(parsed.data.phone),
        organizationId,
      },
    })
  );
  await linkOrphanConversations(session.user.organizationId, lead.id, lead.phone);
  await linkOrphanCustomers(session.user.organizationId, lead.id, lead.phone);

  await logAudit({
    organizationId: session.user.organizationId,
    userId: session.user.id,
    action: "lead.create",
    resource: "Lead",
    resourceId: lead.id,
    metadata: { name: lead.name, source: lead.source },
  });
  await recordMetric(session.user.organizationId, METRIC_KEYS.LEADS_CAPTURED);

  revalidatePath("/portal/leads");

  // Surfaced to the UI as a non-blocking "possible duplicate?" prompt —
  // creation always succeeds; this never blocks it. See mergeLeads() for
  // the controlled unification step.
  const duplicates = await findPotentialDuplicateLeads(session.user.organizationId, parsed.data, lead.id);

  return { success: true as const, leadId: lead.id, duplicates: duplicates.map((d) => ({ id: d.id, name: d.name, email: d.email, phone: d.phone })) };
}

/**
 * Cierre Reventa: corregir el nombre de un contacto. Conserva espacios internos y acentos (solo extremos y espacios
 * raros). Las tarjetas de Reventa ligadas a ese contacto y su apartado activo toman el nombre nuevo.
 */
export async function updateLeadName(leadId: string, rawName: string) {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  if (!can(session.user.role as UserRole, "leads:update_status")) throw new UserError("No autorizado");
  await assertModuleEnabled(session.user.organizationId, "CRM");
  const organizationId = session.user.organizationId;
  const name = normalizeLine(rawName).slice(0, 120);
  if (name.length < 1) throw new UserError("Escribe el nombre");
  const lead = await prisma.lead.findFirst({ where: { id: leadId, organizationId, deletedAt: null }, select: { id: true, name: true } });
  if (!lead) throw new UserError("Contacto no encontrado");
  if (lead.name === name) return { success: true };
  await prisma.$transaction([
    prisma.lead.update({ where: { id: lead.id }, data: { name } }),
    prisma.resaleInquiry.updateMany({ where: { organizationId, leadId: lead.id }, data: { contactName: name } }),
    prisma.resaleReservation.updateMany({ where: { organizationId, leadId: lead.id, status: "ACTIVO" }, data: { contactName: name } }),
  ]);
  await logAudit({ organizationId, userId: session.user.id, action: "lead.rename", resource: "Lead", resourceId: lead.id, metadata: { from: lead.name, to: name } });
  revalidatePath("/portal", "layout");
  return { success: true };
}

export async function updateLeadStatus(leadId: string, status: LeadStatus) {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  if (!can(session.user.role as UserRole, "leads:update_status")) throw new UserError("No autorizado");

  await assertModuleEnabled(session.user.organizationId, "CRM");

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId: session.user.organizationId },
  });

  if (!lead) throw new UserError("Lead no encontrado");

  await prisma.lead.update({
    where: { id: leadId },
    data: { status },
  });

  if (lead.status !== status) {
    await logAudit({
      organizationId: session.user.organizationId,
      userId: session.user.id,
      action: "lead.status_change",
      resource: "Lead",
      resourceId: leadId,
      metadata: { from: lead.status, to: status },
    });
  }
  if (status === "WON") await customerFromWonLead(session.user.organizationId, leadId, session.user.id);

  revalidatePath("/portal/leads");
  revalidatePath(`/portal/leads/${leadId}`);
  return { success: true };
}

export async function deleteLead(leadId: string) {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  if (!can(session.user.role as UserRole, "leads:delete")) throw new UserError("No autorizado");

  await assertModuleEnabled(session.user.organizationId, "CRM");

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId: session.user.organizationId },
  });

  if (!lead) throw new UserError("Lead no encontrado");

  // Soft delete
  await prisma.lead.update({
    where: { id: leadId },
    data: { deletedAt: new Date() },
  });

  await logAudit({
    organizationId: session.user.organizationId,
    userId: session.user.id,
    action: "lead.delete",
    resource: "Lead",
    resourceId: leadId,
  });

  revalidatePath("/portal/leads");
  return { success: true };
}

export async function updateLeadTags(leadId: string, tags: string[]) {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  await assertModuleEnabled(session.user.organizationId, "CRM");

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId: session.user.organizationId },
  });
  if (!lead) throw new UserError("Lead no encontrado");

  const cleaned = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
  await prisma.lead.update({ where: { id: leadId }, data: { tags: cleaned } });

  revalidatePath(`/portal/leads/${leadId}`);
  revalidatePath("/portal/leads");
  return { success: true };
}

/** Opts a lead in/out of automated follow-ups (see FollowUpRule) — never affects manual outreach. */
export async function setLeadDoNotContact(leadId: string, doNotContact: boolean) {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  await assertModuleEnabled(session.user.organizationId, "CRM");

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId: session.user.organizationId },
  });
  if (!lead) throw new UserError("Lead no encontrado");

  await prisma.lead.update({ where: { id: leadId }, data: { doNotContact } });

  await logAudit({
    organizationId: session.user.organizationId,
    userId: session.user.id,
    action: doNotContact ? "lead.opt_out" : "lead.opt_in",
    resource: "Lead",
    resourceId: leadId,
  });

  revalidatePath(`/portal/leads/${leadId}`);
  return { success: true };
}

/** Small search used by the "new opportunity" lead picker — not a list page, so a tight limit is fine. */
export async function searchLeads(query: string) {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  await assertModuleEnabled(session.user.organizationId, "CRM");

  if (!query.trim()) return [];

  return prisma.lead.findMany({
    where: {
      organizationId: session.user.organizationId,
      deletedAt: null,
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { email: { contains: query, mode: "insensitive" } },
        { phone: { contains: query, mode: "insensitive" } },
      ],
    },
    select: { id: true, name: true, email: true, phone: true },
    take: 10,
    orderBy: { createdAt: "desc" },
  });
}

export async function checkLeadDuplicates(leadId: string) {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  await assertModuleEnabled(session.user.organizationId, "CRM");

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId: session.user.organizationId },
  });
  if (!lead) throw new UserError("Lead no encontrado");

  const duplicates = await findPotentialDuplicateLeads(session.user.organizationId, lead, leadId);
  return duplicates.map((d) => ({ id: d.id, name: d.name, email: d.email, phone: d.phone, createdAt: d.createdAt }));
}

/**
 * Controlled unification: folds `duplicateLeadId` into `primaryLeadId`.
 * Moves the duplicate's opportunities, notes, appointments, conversations and
 * follow-up history onto the primary, merges tags, backfills the primary's
 * email/phone if it's missing one the duplicate has (never overwrites a value
 * the primary already has), keeps "do not contact" if either had it (an
 * opt-out must survive a merge), then soft-deletes the duplicate.
 */
function asRecord(value: unknown): Record<string, string | number | boolean> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, string | number | boolean>) : {};
}

export async function mergeLeads(primaryLeadId: string, duplicateLeadId: string) {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  if (!can(session.user.role as UserRole, "leads:delete")) throw new UserError("No autorizado");
  await assertModuleEnabled(session.user.organizationId, "CRM");
  if (primaryLeadId === duplicateLeadId) throw new UserError("No puedes fusionar un lead consigo mismo");

  const orgId = session.user.organizationId;
  const [primary, duplicate] = await Promise.all([
    prisma.lead.findFirst({ where: { id: primaryLeadId, organizationId: orgId, deletedAt: null } }),
    prisma.lead.findFirst({ where: { id: duplicateLeadId, organizationId: orgId, deletedAt: null } }),
  ]);
  if (!primary || !duplicate) throw new UserError("Lead no encontrado");

  await prisma.$transaction([
    prisma.opportunity.updateMany({ where: { leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    prisma.note.updateMany({ where: { leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    prisma.appointment.updateMany({ where: { leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    prisma.conversation.updateMany({ where: { leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    prisma.followUpLog.updateMany({ where: { leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    prisma.customer.updateMany({ where: { leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    // Las solicitudes del taller también: si no, quedaban en un contacto borrado y desaparecían de su ficha.
    prisma.workshopLeadRequest.updateMany({ where: { organizationId: orgId, leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    // Tareas y lo de Reventa (interesados, apartados, ventas) también pasan al contacto que se conserva:
    // si no, «Ver contacto» abría el contacto fusionado (borrado) y daba 404.
    prisma.task.updateMany({ where: { organizationId: orgId, leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    prisma.resaleInquiry.updateMany({ where: { organizationId: orgId, leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    prisma.resaleReservation.updateMany({ where: { organizationId: orgId, leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    prisma.resaleSale.updateMany({ where: { organizationId: orgId, leadId: duplicateLeadId }, data: { leadId: primaryLeadId } }),
    prisma.lead.update({
      where: { id: primaryLeadId },
      data: {
        tags: Array.from(new Set([...primary.tags, ...duplicate.tags])),
        email: primary.email ?? duplicate.email,
        phone: primary.phone ?? duplicate.phone,
        phoneKey: primary.phoneKey ?? duplicate.phoneKey,
        doNotContact: primary.doNotContact || duplicate.doNotContact,
        // La nota de la ficha del duplicado también es historial: se agrega sin borrar la que ya había.
        notes: [...new Set([primary.notes, duplicate.notes].map((note) => note?.trim()).filter(Boolean))].join("\n\n") || null,
        // Campos personalizados: los del contacto que se conserva mandan; los vacíos se completan con los del duplicado.
        customFields: { ...asRecord(duplicate.customFields), ...asRecord(primary.customFields) },
      },
    }),
    prisma.lead.update({ where: { id: duplicateLeadId }, data: { deletedAt: new Date() } }),
  ]);

  await logAudit({
    organizationId: orgId,
    userId: session.user.id,
    action: "lead.merge",
    resource: "Lead",
    resourceId: primaryLeadId,
    metadata: { mergedFromId: duplicateLeadId, mergedFromName: duplicate.name },
  });

  revalidatePath("/portal/leads");
  revalidatePath("/portal/leads/duplicates");
  revalidatePath(`/portal/leads/${primaryLeadId}`);
  return { success: true };
}
