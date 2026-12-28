import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/modules";
import { normalizePhoneMx } from "@/lib/customers";
import { phoneKey } from "@/lib/phone";
import { normalizeLine, searchKey } from "@/lib/text";
import { logAudit } from "@/lib/audit";

type Tx = Prisma.TransactionClient;
export type WorkshopCustomer = { id: string; name: string | null; phone: string; created: boolean };

/**
 * Cliente del taller por teléfono: si ya existe se reutiliza sin cambiarle el nombre; si no, se crea ligado a su contacto
 * del CRM. Es la misma tabla que leen Vehículos, Cotizaciones y Órdenes. Null = el teléfono no alcanza para identificar.
 */
export async function ensureWorkshopCustomer(tx: Tx, organizationId: string, input: { name: string; phone: string | null; leadId?: string }): Promise<WorkshopCustomer | null> {
  const key = phoneKey(input.phone);
  const phone = normalizePhoneMx(input.phone) ?? input.phone?.trim();
  if (!key || key.length < 10 || !phone) return null;
  // Dos altas a la vez del mismo teléfono: la segunda espera y reutiliza la primera.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`workshop-customer:${organizationId}:${key}`}))`;
  const select = { id: true, name: true, phone: true, leadId: true } as const;
  const existing = await tx.customer.findUnique({ where: { organizationId_phoneKey: { organizationId, phoneKey: key } }, select });
  const leadId = input.leadId ?? (await tx.lead.findFirst({ where: { organizationId, phoneKey: key, deletedAt: null }, select: { id: true }, orderBy: { createdAt: "asc" } }))?.id ?? null;
  if (existing) {
    const linked = existing.leadId ? await tx.lead.findFirst({ where: { id: existing.leadId, organizationId, deletedAt: null }, select: { id: true } }) : null;
    if (!linked && leadId) await tx.customer.update({ where: { id: existing.id }, data: { leadId } });
    return { id: existing.id, name: existing.name, phone: existing.phone, created: false };
  }
  const created = await tx.customer.create({ data: { organizationId, name: normalizeLine(input.name) || null, phone, phoneKey: key, leadId, consentAccepted: false }, select });
  return { id: created.id, name: created.name, phone: created.phone, created: true };
}

export type PhoneOwner = { name: string | null; phone: string; customer: boolean; vehicles: string[] };
/** De quién es ya ese teléfono en el negocio: primero el cliente del taller y, si no hay, el contacto del CRM. Null = es nuevo. */
export async function phoneOwner(tx: Tx, organizationId: string, phone: string | null | undefined): Promise<PhoneOwner | null> {
  const key = phoneKey(phone);
  if (!key || key.length < 10) return null;
  const customer = await tx.customer.findUnique({ where: { organizationId_phoneKey: { organizationId, phoneKey: key } }, select: { name: true, phone: true, workshopVehicles: { select: { marca: true, modelo: true, anio: true, placas: true }, orderBy: { createdAt: "desc" }, take: 3 } } });
  if (customer) return { name: customer.name, phone: customer.phone, customer: true, vehicles: customer.workshopVehicles.map((v) => [v.marca, v.modelo, v.anio, v.placas].filter(Boolean).join(" ")) };
  const lead = await tx.lead.findFirst({ where: { organizationId, phoneKey: key, deletedAt: null }, select: { name: true, phone: true }, orderBy: { createdAt: "asc" } });
  return lead ? { name: lead.name, phone: lead.phone ?? phone!, customer: false, vehicles: [] } : null;
}

const nameKey = (name: string | null) => { const key = searchKey(name ?? ""); return key.replace(/[^\p{L}\p{N}]+/gu, " ").trim() || key; };
/** «PRUEBA-MUSE» y «Prueba Muse» son la misma persona: no cuentan mayúsculas, acentos ni signos. */
export const sameName = (a: string | null, b: string | null) => nameKey(a) === nameKey(b);

/** Contacto vigente con ese teléfono: primero el del mismo nombre y, si no, el más antiguo. */
export async function phoneContact(tx: Tx, organizationId: string, name: string, phone: string) {
  const key = phoneKey(phone);
  if (!key || key.length < 10) return null;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`web-contact:${organizationId}:${key}`}))`;
  const rows = await tx.lead.findMany({ where: { organizationId, phoneKey: key, deletedAt: null }, select: { id: true, name: true, phone: true }, orderBy: { createdAt: "asc" } });
  return rows.find((row) => sameName(row.name, name)) ?? rows[0] ?? null;
}

/**
 * Quien ya es contacto y vuelve a llenar un formulario del sitio (mismo teléfono y mismo nombre) usa su misma ficha. Con otro
 * nombre se crea aparte, porque el teléfono no está verificado, y el equipo lo ve en «posibles duplicados».
 */
export async function sameWebContact(tx: Tx, organizationId: string, name: string, phone: string): Promise<{ id: string; metadata: Prisma.JsonValue } | null> {
  const key = phoneKey(phone);
  if (!key) return null;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`web-contact:${organizationId}:${key}`}))`;
  const rows = await tx.lead.findMany({ where: { organizationId, phoneKey: key, deletedAt: null }, select: { id: true, name: true, metadata: true }, orderBy: { createdAt: "asc" } });
  return rows.find((row) => sameName(row.name, name)) ?? null;
}

/** Un contacto ganado pasa a ser cliente del taller. Sin módulo Talleres o sin teléfono completo no hace nada. */
export async function customerFromWonLead(organizationId: string, leadId: string, userId: string | null): Promise<WorkshopCustomer | null> {
  if (!(await hasModule(organizationId, "WORKSHOP"))) return null;
  const lead = await prisma.lead.findFirst({ where: { id: leadId, organizationId, deletedAt: null }, select: { name: true, phone: true } });
  if (!lead) return null;
  const customer = await prisma.$transaction((tx) => ensureWorkshopCustomer(tx, organizationId, { ...lead, leadId }));
  if (customer?.created) await logAudit({ organizationId, userId, action: "workshop.customer.from_lead", resource: "Customer", resourceId: customer.id, metadata: { leadId } });
  return customer;
}
