import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { closedDaysFor } from "./holidays";
export { spacedPhone } from "@/lib/phone";

/** El que publica tallerwolf.com. Se usa mientras el taller no guarde otro en Configuración. */
export const WOLF_PUBLIC_PHONE = "8711079931";

/** La que publica tallerwolf.com. Igual que el teléfono: se usa mientras Configuración no tenga otra. */
export const WOLF_PUBLIC_ADDRESS = "Burocratas 515, Col. Burócratas del Estado, 64380 Monterrey, N.L.";

/** Teléfono del negocio: lo que diga Configuración manda en todas las pantallas que lo muestran. */
export async function workshopPhone(organizationId: string): Promise<string | null> {
  const row = await prisma.workshopSettings.findUnique({ where: { organizationId }, select: { telefono: true } });
  return row?.telefono ?? (organizationId === process.env.WORKSHOP_WOLF_ORG_ID ? WOLF_PUBLIC_PHONE : null);
}

const DAYS = { es: ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"], en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] };
const clock = (minute: number) => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`;

/** `hoursOnly`: sin el nombre de los días. «Lun a Vie 9:00 a 19:00 · Sáb 9:00 a 15:00», del mismo horario semanal que abre las citas. Null = sin horario guardado. */
export function weeklyHours(rules: { dayOfWeek: number; startMinute: number; endMinute: number }[], lang: "es" | "en" = "es", hoursOnly = false): string | null {
  const to = lang === "es" ? "a" : "to", and = lang === "es" ? "y" : "and";
  // La semana empieza en lunes; los días seguidos con el mismo horario se juntan.
  const groups: { from: number; to: number; text: string }[] = [];
  for (const [position, day] of [1, 2, 3, 4, 5, 6, 0].entries()) {
    const text = rules.filter((r) => r.dayOfWeek === day).sort((a, b) => a.startMinute - b.startMinute).map((r) => `${clock(r.startMinute)} ${to} ${clock(r.endMinute)}`).join(` ${and} `);
    const last = groups.at(-1);
    if (!text) continue;
    if (last && last.text === text && last.to === position - 1) last.to = position;
    else groups.push({ from: position, to: position, text });
  }
  const name = (position: number) => DAYS[lang][(position + 1) % 7];
  return groups.map((g) => hoursOnly ? g.text : `${g.from === g.to ? name(g.from) : `${name(g.from)} ${to} ${name(g.to)}`} ${g.text}`).join(" · ") || null;
}

export type WorkshopBusiness = { phone: string | null; address: string | null; hours: string | null; timezone: string };
/** Teléfono, dirección, horario y zona del taller: una sola lectura para el PDF, Configuración y la tarjeta. */
export async function workshopBusiness(organizationId: string, lang: "es" | "en" = "es"): Promise<WorkshopBusiness> {
  const [phone, settings, rules, org] = await Promise.all([
    workshopPhone(organizationId),
    prisma.workshopSettings.findUnique({ where: { organizationId }, select: { direccion: true } }),
    prisma.availabilityRule.findMany({ where: { organizationId, isActive: true }, select: { dayOfWeek: true, startMinute: true, endMinute: true } }),
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } }),
  ]);
  return { phone, address: settings?.direccion ?? (organizationId === process.env.WORKSHOP_WOLF_ORG_ID ? WOLF_PUBLIC_ADDRESS : null), hours: weeklyHours(rules, lang), timezone: org.timezone };
}

/** Días sin horarios: los leen por igual el sitio, el chat, las citas internas y la disponibilidad general. */
export async function workshopClosedDays(db: Prisma.TransactionClient | typeof prisma, organizationId: string, now = new Date()): Promise<string[]> {
  const row = await db.workshopSettings.findUnique({ where: { organizationId }, select: { diasCerrados: true, festivosAbiertos: true } });
  // Un negocio sin Talleres no hereda el calendario del taller.
  const workshop = await db.organizationModule.findFirst({ where: { organizationId, module: "WORKSHOP", status: "ACTIVE" }, select: { id: true } });
  if (!workshop) return row?.diasCerrados ?? [];
  return closedDaysFor(now.getUTCFullYear(), row?.diasCerrados ?? [], row?.festivosAbiertos ?? []);
}
