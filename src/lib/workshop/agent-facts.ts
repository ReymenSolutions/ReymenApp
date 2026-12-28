import { prisma } from "@/lib/prisma";
import { localDateString } from "@/lib/business-day";
import { workshopBusiness, workshopClosedDays } from "./business";
import { mxn } from "./format";

/**
 * Datos vivos del taller para la IA: se leen de Talleres y Citas en cada respuesta, así un cambio de precio, teléfono u
 * horario llega sin volver a escribirlo en las reglas del negocio. "" si el negocio no tiene Talleres.
 */
export async function workshopFacts(organizationId: string, now = new Date()): Promise<string> {
  const active = await prisma.organizationModule.findFirst({ where: { organizationId, module: "WORKSHOP", status: "ACTIVE" }, select: { id: true } });
  if (!active) return "";
  const [business, closed, services] = await Promise.all([
    workshopBusiness(organizationId), workshopClosedDays(prisma, organizationId, now),
    prisma.workshopService.findMany({ where: { organizationId, active: true }, select: { nameEs: true, precioVentaNeto: true, duracionMin: true }, orderBy: { nameEs: "asc" }, take: 60 }),
  ]);
  const today = localDateString(now, business.timezone);
  const upcoming = closed.filter((day) => day >= today).slice(0, 6);
  return [
    "CURRENT WORKSHOP DATA (live system of record; if other instructions disagree on price, hours, phone or address, this wins)",
    business.phone && `Phone and WhatsApp: ${business.phone}`, business.address && `Address: ${business.address}`,
    business.hours && `Weekly hours: ${business.hours} (${business.timezone})`, upcoming.length > 0 && `Closed on: ${upcoming.join(", ")}`,
    ...(services.length ? ["Services (prices before 16% VAT). Never state a price for the ones marked as price to be set; offer a quote instead:",
      ...services.map((s) => `- ${s.nameEs}: ${s.precioVentaNeto === null ? "price to be set" : mxn(s.precioVentaNeto)}${s.duracionMin ? `, about ${s.duracionMin} min` : ""}`)] : []),
  ].filter(Boolean).join("\n");
}
