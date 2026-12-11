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

/** Nota en el historial del Lead (qué preguntó, apartó o compró). Nunca incluye costo, piso ni ganancia. */
export async function addResaleNote(organizationId: string, leadId: string | null | undefined, userId: string | null, content: string) {
  if (!leadId) return;
  try {
    await prisma.note.create({ data: { organizationId, leadId, authorId: userId, content: content.slice(0, 1000) } });
  } catch {
    console.error("[resale] CRM note failed");
  }
}
