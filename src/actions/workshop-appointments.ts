"use server";

import { syncAppointmentTask } from "@/lib/workshop/auto-tasks";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { assertModuleEnabled } from "@/lib/modules";
import { UserError } from "@/lib/user-error";
import { logAudit } from "@/lib/audit";
import { recordMetric, METRIC_KEYS } from "@/lib/metrics";
import { localDateString } from "@/lib/business-day";
import { ensureCustomerContact } from "@/lib/customer-contacts";
import { ArrivalBookingError, arrivalConfiguration, arrivalSlotsInTx } from "@/lib/workshop/arrival-booking";
import type { PhoneOwner } from "@/lib/workshop/customers";
import { createWorkshopVehicle } from "./workshop";

async function requireAgenda() {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) throw new UserError("No autorizado");
  await assertModuleEnabled(orgId, "CRM");
  await assertModuleEnabled(orgId, "WORKSHOP");
  return { orgId, userId: session.user.id };
}

function explain(error: unknown): never {
  if (error instanceof ArrivalBookingError) {
    if (error.code === "not_configured") throw new UserError("Configura el servicio y el horario semanal en Citas → Configurar");
    if (error.code === "date_invalid") throw new UserError("Elige una fecha dentro de los próximos 30 días");
    throw new UserError("Ese horario acaba de ocuparse. Elige otro.");
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") throw new UserError("Ese horario acaba de ocuparse. Elige otro.");
  throw error;
}

const duration = z.number().int().min(5).max(600).optional();

/** Los mismos horarios que ofrece el sitio: horario semanal, días cerrados y citas ya tomadas. */
export async function getWorkshopSlots(serviceId: string, day: string, durationMinutes?: number): Promise<string[]> {
  const { orgId } = await requireAgenda();
  if (!duration.safeParse(durationMinutes).success) throw new UserError("La duración va de 5 minutos a 10 horas");
  try {
    return await prisma.$transaction(async (tx) => arrivalSlotsInTx(tx, orgId, await arrivalConfiguration(tx, orgId, serviceId), day, new Date(), undefined, durationMinutes));
  } catch (error) { return explain(error); }
}

const input = z.object({
  serviceId: z.string().min(1),
  /** Servicio del catálogo de Talleres, el mismo de las cotizaciones. Sin él es una visita normal. */
  catalogServiceId: z.string().min(1).optional(),
  durationMinutes: duration,
  startsAt: z.string().datetime({ offset: true }),
  reason: z.string().trim().max(1500).optional(),
  vehicleId: z.string().min(1).optional(),
  // Auto nuevo, de un cliente conocido o nuevo: queda dado de alta en el taller.
  vehicle: z.object({
    phoneConfirmed: z.boolean().optional(), customerId: z.string(), newCustomer: z.object({ name: z.string(), phone: z.string() }).optional(),
    marca: z.string(), modelo: z.string(), anio: z.string(), placas: z.string().optional(),
  }).optional(),
}).refine((v) => !!v.vehicleId !== !!v.vehicle);

/** `vehicleId` vuelve siempre: si la hora se ocupó, el auto recién creado no se da de alta otra vez al reintentar. */
export async function createWorkshopAppointment(raw: z.input<typeof input>): Promise<{ id: string } | { error: string; vehicleId: string } | { owner: PhoneOwner }> {
  const { orgId, userId } = await requireAgenda();
  const parsed = input.safeParse(raw);
  if (!parsed.success) throw new UserError("Elige cliente, auto y horario");
  const d = parsed.data;
  let vehicleId = d.vehicleId;
  if (!vehicleId) {
    const created = await createWorkshopVehicle(d.vehicle!);
    if (created.owner) return { owner: created.owner };
    vehicleId = created.id;
  }
  try {
    const vehicle = await prisma.workshopVehicle.findFirst({ where: { id: vehicleId, organizationId: orgId }, select: { id: true, marca: true, modelo: true, placas: true, customerId: true } });
    if (!vehicle) throw new UserError("Vehículo no encontrado");
    const catalog = d.catalogServiceId ? await prisma.workshopService.findFirst({ where: { id: d.catalogServiceId, organizationId: orgId, active: true }, select: { id: true, nameEs: true, duracionMin: true } }) : null;
    if (d.catalogServiceId && !catalog) throw new UserError("Ese servicio ya no está en el catálogo. Elige otro.");
    const contact = await ensureCustomerContact(orgId, vehicle.customerId, { manual: true, userId });
    const appointment = await prisma.$transaction(async (tx) => {
      const config = await arrivalConfiguration(tx, orgId, d.serviceId);
      const start = new Date(d.startsAt), minutes = d.durationMinutes ?? catalog?.duracionMin ?? config.service.durationMinutes;
      if (!(await arrivalSlotsInTx(tx, orgId, config, localDateString(start, config.timezone), new Date(), undefined, minutes)).includes(start.toISOString())) throw new ArrivalBookingError("slot_unavailable");
      return tx.appointment.create({
        data: {
          organizationId: orgId, leadId: contact?.leadId, serviceId: config.service.id, title: catalog?.nameEs ?? config.service.name, description: d.reason || null,
          startTime: start, endTime: new Date(start.getTime() + minutes * 60_000), source: "manual",
          metadata: { ...(catalog ? { workshopService: { id: catalog.id, name: catalog.nameEs, minutes } } : {}), customerId: vehicle.customerId, vehicle: { id: vehicle.id, marca: vehicle.marca, modelo: vehicle.modelo, placas: vehicle.placas } },
        }, select: { id: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await logAudit({ organizationId: orgId, userId, action: "workshop.appointment.create", resource: "Appointment", resourceId: appointment.id, metadata: { vehicleId } });
    await syncAppointmentTask(orgId, appointment.id);
    await recordMetric(orgId, METRIC_KEYS.APPOINTMENTS_BOOKED);
    revalidatePath("/portal/appointments");
    return appointment;
  } catch (error) {
    try { explain(error); } catch (known) {
      if (known instanceof UserError) return { error: known.message, vehicleId };
      throw known;
    }
  }
}
