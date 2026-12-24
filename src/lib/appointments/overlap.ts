/** Estados que ocupan un horario. Una solicitud sin autorizar lo aparta, aunque no sea una cita en firme. */
export const BLOCKING_APPOINTMENT_STATUSES = ["PENDING_APPROVAL", "SCHEDULED", "CONFIRMED"] as const;
export const MAX_APPOINTMENT_BUFFER_MS = 24 * 60 * 60 * 1000;
export function appointmentOverlaps(existing: { startTime: Date; endTime: Date; service: { bufferMinutes: number } | null }, start: Date, bufferedEnd: Date) {
  return existing.startTime < bufferedEnd && existing.endTime.getTime() + (existing.service?.bufferMinutes ?? 0) * 60_000 > start.getTime();
}
