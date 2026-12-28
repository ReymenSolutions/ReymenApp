import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/user-error";
import type { Actor } from "./inventory";

/**
 * Fase 2 — feed de catálogo para Meta (Commerce Manager «fuente de datos programada»). CSV con los campos
 * mínimos de la spec §7.4: id, título, descripción, precio aprobado, disponibilidad, estado, marca, imagen y
 * enlace (destino de conversación). Al agotarse o apartarse queda «out of stock» en la siguiente lectura.
 * Nunca incluye costo, piso ni escalones. Marketplace personal no se actualiza por esta vía.
 */
const META_CONDITION: Record<string, string> = {
  NUEVO_CON_ETIQUETA: "new", NUEVO_SIN_ETIQUETA: "new", USADO_EXCELENTE: "used", USADO_BUENO: "used", CON_DEFECTO: "used", DESCONOCIDO: "used",
};

function csvCell(v: string | null | undefined) {
  const s = (v ?? "").replace(/\r?\n/g, " ").trim();
  // Evita inyección de fórmulas si alguien abre el CSV en una hoja de cálculo.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function rotateCatalogToken(a: Actor, contactUrl: string | null) {
  const url = contactUrl?.trim() || null;
  if (url) {
    try {
      const u = new URL(url);
      if (u.protocol !== "https:") throw new Error();
    } catch { throw new UserError("El enlace de contacto debe empezar con https://"); }
  }
  const token = randomBytes(24).toString("base64url");
  const s = await prisma.resaleSettings.upsert({ where: { organizationId: a.orgId }, create: { organizationId: a.orgId, catalogFeedToken: token, catalogContactUrl: url }, update: { catalogFeedToken: token, catalogContactUrl: url } });
  await prisma.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.catalog.token.rotate", resource: "ResaleSettings", resourceId: s.id } });
  return token;
}

export async function disableCatalogFeed(a: Actor) {
  await prisma.resaleSettings.updateMany({ where: { organizationId: a.orgId }, data: { catalogFeedToken: null } });
  await prisma.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.catalog.disable", resource: "ResaleSettings", resourceId: a.orgId } });
}

export async function buildCatalogCsv(token: string, baseUrl: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const settings = await prisma.resaleSettings.findUnique({ where: { catalogFeedToken: token } });
  if (!settings) return null;
  const products = await prisma.resaleProduct.findMany({
    where: { organizationId: settings.organizationId, deletedAt: null, prices: { some: { supersededAt: null } } },
    include: { prices: { where: { supersededAt: null }, take: 1 }, photos: { where: { isCover: true }, take: 1, select: { id: true } } },
    orderBy: { createdAt: "asc" },
    take: 2000,
  });
  const head = ["id", "title", "description", "availability", "condition", "price", "link", "image_link", "brand"].join(",");
  const rows = products.map((p) => {
    const available = p.status === "DISPONIBLE" && p.quantityOnHand - p.quantityReserved > 0;
    const desc = [p.description, p.accessories && `Incluye: ${p.accessories}`, p.defects && `Detalles: ${p.defects}`].filter(Boolean).join(". ") || p.title;
    const image = p.photos[0] ? `${baseUrl}/api/resale/feed/${token}/photos/${p.photos[0].id}` : "";
    return [p.sku, [p.title, p.variant].filter(Boolean).join(" "), desc, available ? "in stock" : "out of stock", META_CONDITION[p.condition], `${p.prices[0].listPrice.toFixed(2)} MXN`, settings.catalogContactUrl ?? baseUrl, image, p.brand ?? ""].map(csvCell).join(",");
  });
  return [head, ...rows].join("\n") + "\n";
}

export async function catalogPhoto(token: string, photoId: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const settings = await prisma.resaleSettings.findUnique({ where: { catalogFeedToken: token }, select: { organizationId: true } });
  if (!settings) return null;
  // Solo la foto de portada de un producto con precio aprobado y no borrado.
  return prisma.resaleProductPhoto.findFirst({
    where: { id: photoId, organizationId: settings.organizationId, isCover: true, product: { deletedAt: null, prices: { some: { supersededAt: null } } } },
    select: { bytes: true, contentType: true },
  });
}
