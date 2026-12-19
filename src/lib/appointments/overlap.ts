export const BLOCKING_APPOINTMENT_STATUSES = ["SCHEDULED", "CONFIRMED"] as const;
export const MAX_APPOINTMENT_BUFFER_MS = 24 * 60 * 60 * 1000;
export function appointmentOverlaps(existing: { startTime: Date; endTime: Date; service: { bufferMinutes: number } | null }, start: Date, bufferedEnd: Date) {
  return existing.startTime < bufferedEnd && existing.endTime.getTime() + (existing.service?.bufferMinutes ?? 0) * 60_000 > start.getTime();
}
