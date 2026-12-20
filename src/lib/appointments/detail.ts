import { prisma } from '@/lib/prisma';

/** Return only public-facing appointment fields, scoped to the authenticated organization. */
export async function getAppointmentDetail(organizationId: string, id: string) {
  const appointment = await prisma.appointment.findFirst({
    where: { id, organizationId },
    select: { id: true, title: true, description: true, startTime: true, endTime: true, status: true, source: true, leadId: true, metadata: true, request: { select: { requesterName: true, requesterPhone: true, whatsappConsentPhone: true } } },
  });
  if (!appointment) return null;
  const contact = appointment.leadId ? await prisma.lead.findFirst({
    where: { id: appointment.leadId, organizationId, deletedAt: null },
    select: { id: true, name: true, phone: true, email: true },
  }) : null;
  // A quién escribirle por ESTA cita: quien la pidió en el chat, que puede no ser el contacto guardado.
  const phone = appointment.request?.requesterPhone ?? appointment.request?.whatsappConsentPhone;
  const requester = phone ? { name: appointment.request?.requesterName ?? contact?.name ?? null, phone } : null;
  const metadata = appointment.metadata;
  const vehicle = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata.vehicle : null;
  const fields = vehicle && typeof vehicle === 'object' && !Array.isArray(vehicle) ? vehicle : {};
  const text = (key: string) => typeof fields[key] === 'string' ? fields[key] as string : null;
  const { id: appointmentId, title, description, startTime, endTime, status, source } = appointment;
  return { id: appointmentId, title, description, startTime, endTime, status, source, contact, requester, vehicle: { marca: text('marca'), modelo: text('modelo'), placas: text('placas') } };
}
