import type { Prisma, PrismaClient } from "@prisma/client";

/** Citas que pidió un cliente en línea y nadie ha confirmado: las agendadas solas en el sitio o la tarjeta y las del chat por autorizar. */
export const webAppointmentsWhere = (organizationId: string, now: Date): Prisma.AppointmentWhereInput => ({
  organizationId, startTime: { gte: now },
  OR: [{ status: "SCHEDULED", source: { in: ["wolf_web", "wolf_smartcard"] } }, { status: "PENDING_APPROVAL" }],
});

export type WebAppointment = { id: string; startsAt: string; createdAt: string; origin: "web" | "smartcard" | "chat"; needsDecision: boolean; name: string; phone: string | null; leadId: string | null; detail: string };

export async function listWebAppointments(db: PrismaClient, organizationId: string, now: Date, take = 20): Promise<WebAppointment[]> {
  const rows = await db.appointment.findMany({ where: webAppointmentsWhere(organizationId, now), orderBy: [{ startTime: "asc" }, { id: "asc" }], take,
    select: { id: true, startTime: true, createdAt: true, source: true, status: true, title: true, metadata: true, lead: { select: { id: true, name: true, phone: true } } } });
  return rows.map((row) => {
    const meta = (row.metadata ?? {}) as { vehicle?: { marca?: string | null; modelo?: string | null; placas?: string | null }; notes?: string | null; servicioFalla?: string | null };
    const car = [meta.vehicle?.marca, meta.vehicle?.modelo, meta.vehicle?.placas].filter(Boolean).join(" ");
    return { id: row.id, startsAt: row.startTime.toISOString(), createdAt: row.createdAt.toISOString(), origin: row.source === "wolf_smartcard" ? "smartcard" : row.source === "wolf_web" ? "web" : "chat",
      needsDecision: row.status === "PENDING_APPROVAL", name: row.lead?.name ?? row.title, phone: row.lead?.phone ?? null, leadId: row.lead?.id ?? null,
      detail: [car, meta.servicioFalla ?? meta.notes].filter(Boolean).join(". ") };
  });
}
