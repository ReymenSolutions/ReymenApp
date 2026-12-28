"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { UserRole } from "@prisma/client";
import { auth } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/modules";
import { can } from "@/lib/permissions";
import { UserError } from "@/lib/user-error";
import { AppointmentRequestError, decideAppointmentRequest, getProposalSlots } from "@/lib/workshop/appointment-requests";

const decisionSchema = z.object({
  requestId: z.string().min(1).max(64),
  /** Versión que tenía a la vista quien decide: si cambió, no se aplica. */
  version: z.number().int().min(1),
  decision: z.discriminatedUnion("type", [
    z.object({ type: z.literal("approve") }),
    z.object({ type: z.literal("reject") }),
    z.object({ type: z.literal("propose"), startsAt: z.string().datetime({ offset: true }) }),
  ]),
});
const slotsSchema = z.object({ requestId: z.string().min(1).max(64), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** La organización y el permiso salen de la sesión, nunca de lo que mande la pantalla. */
async function authorizer() {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  await assertModuleEnabled(session.user.organizationId, "CRM");
  if (!can(session.user.role as UserRole, "appointments:authorize")) throw new UserError("Sin permisos");
  return { organizationId: session.user.organizationId, userId: session.user.id };
}

function explain(error: unknown): never {
  if (!(error instanceof AppointmentRequestError)) throw error;
  switch (error.code) {
    case "stale": throw new UserError("Esta solicitud ya cambió. Revisa cómo quedó antes de decidir.");
    case "past": throw new UserError("La hora de esta cita ya pasó; no se puede confirmar.");
    case "slot_unavailable": case "date_invalid": case "invalid": throw new UserError("Ese horario ya no está disponible. Elige otro.");
    case "not_found": throw new UserError("Cita no encontrada");
    default: throw new UserError("Las citas del taller no están configuradas. Revisa Citas → Configurar.");
  }
}

export async function decideAppointment(input: z.infer<typeof decisionSchema>) {
  const { organizationId, userId } = await authorizer();
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) throw new UserError("Datos inválidos");
  const { requestId, version, decision } = parsed.data;
  const result = await decideAppointmentRequest({ organizationId, userId, requestId, expectedVersion: version, decision }).catch(explain);
  revalidatePath("/portal/appointments");
  return { success: true, status: result.status };
}

/** Horarios libres de ese día para proponer al cliente. */
export async function getAppointmentProposalSlots(input: z.infer<typeof slotsSchema>): Promise<string[]> {
  const { organizationId } = await authorizer();
  const parsed = slotsSchema.safeParse(input);
  if (!parsed.success) throw new UserError("Datos inválidos");
  return getProposalSlots(organizationId, parsed.data.requestId, parsed.data.day).catch(explain);
}
