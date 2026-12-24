import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
export { spacedPhone } from "@/lib/phone";

/** El que publica tallerwolf.com. Se usa mientras el taller no guarde otro en Configuración. */
export const WOLF_PUBLIC_PHONE = "8711079931";

/** Teléfono del negocio: lo que diga Configuración manda en todas las pantallas que lo muestran. */
export async function workshopPhone(organizationId: string): Promise<string | null> {
  const row = await prisma.workshopSettings.findUnique({ where: { organizationId }, select: { telefono: true } });
  return row?.telefono ?? (organizationId === process.env.WORKSHOP_WOLF_ORG_ID ? WOLF_PUBLIC_PHONE : null);
}

export async function workshopClosedDays(db: Prisma.TransactionClient | typeof prisma, organizationId: string): Promise<string[]> {
  return (await db.workshopSettings.findUnique({ where: { organizationId }, select: { diasCerrados: true } }))?.diasCerrados ?? [];
}
