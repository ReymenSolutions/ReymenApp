import { prisma } from "@/lib/prisma";
import { collapseRepeatedWords } from "./labels";
import { lockProduct } from "./revisions";
import { UserError } from "@/lib/user-error";
import { validateCustomerMessage } from "./validator";
import type { Actor } from "./inventory";

/**
 * Marketplace asistido (spec §9). Facebook no ofrece API para publicar en Marketplace personal: Reymen prepara
 * el texto para copiar, guarda el enlace de la publicación y crea tareas cuando hay que marcarla a mano.
 * Nada de scraping, bots ni contraseñas de Facebook.
 */
export function parseMarketplaceUrl(raw: string): { externalId: string; url: string } | null {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (!(host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.com" || host.endsWith(".fb.com"))) return null;
  const m = url.pathname.match(/\/marketplace\/item\/(\d{5,25})/);
  if (!m) return null;
  return { externalId: m[1], url: `https://www.facebook.com/marketplace/item/${m[1]}/` };
}

const CONDITION_TEXT: Record<string, { es: string; en: string }> = {
  NUEVO_CON_ETIQUETA: { es: "Nuevo con etiqueta", en: "New with tags" },
  NUEVO_SIN_ETIQUETA: { es: "Nuevo sin etiqueta", en: "New without tags" },
  USADO_EXCELENTE: { es: "Usado en excelente estado", en: "Used, excellent condition" },
  USADO_BUENO: { es: "Usado en buen estado", en: "Used, good condition" },
  CON_DEFECTO: { es: "Con detalle (ver descripción)", en: "With flaws (see description)" },
  DESCONOCIDO: { es: "", en: "" },
};

export type ListingSource = {
  title: string;
  brand: string | null;
  model: string | null;
  variant: string | null;
  condition: string;
  description: string | null;
  defects: string | null;
  accessories: string | null;
  locationLabel?: string | null;
};

/** El precio se añade al publicar. Los campos libres se revisan antes de ofrecerlos para copiar. */
export function listingBodyAllowed(text: string, item: Pick<ListingSource, "title" | "brand" | "model" | "variant">) {
  // Measurements remain in the copied text. Ignore their numbers only when looking for money.
  const forValidation = text.replace(/\b\d+(?:[.,]\d+)?\s*(?:mm|cm|m|ml|l|kg|g|pulgadas?)\b/gi,
    (measurement, offset: number) => /\$\s*$/.test(text.slice(0, offset)) ? measurement : " ");
  const result = validateCustomerMessage(forValidation, {
    productStatus: "DISPONIBLE", available: 1, approved: { listPrice: 0, floorPrice: 0, steps: [] },
    productText: [item.title, item.brand, item.model, item.variant].filter((part) => part && !part.includes("$")),
  });
  return result.ok && result.amounts.length === 0;
}

/**
 * Texto de publicación hecho SOLO con datos confirmados y el precio publicado aprobado. Nunca incluye costo,
 * piso, ganancia ni escalones (spec §5 reglas). No inventa autenticidad ni envío.
 */
export function buildListingText(p: ListingSource, listPrice: string | null) {
  // Marca y color/talla solo si no vienen ya en el nombre (evita «Bolsa café café»).
  const has = (x: string | null) => Boolean(x && p.title.toLowerCase().includes(x.trim().toLowerCase()));
  const rawTitle = [p.brand && !has(p.brand) ? p.brand : null, p.title, p.variant && !has(p.variant) ? p.variant : null].filter(Boolean).join(" ");
  const titleAllowed = listingBodyAllowed(rawTitle, p);
  const title = titleAllowed ? collapseRepeatedWords(rawTitle).slice(0, 99) : "Artículo en venta";
  const lines: string[] = [];
  const cond = CONDITION_TEXT[p.condition]?.es;
  if (cond) lines.push(cond + ".");
  let omitted = !titleAllowed;
  for (const part of [p.description, p.accessories && `Incluye: ${p.accessories}`, p.defects && `Detalles: ${p.defects}`]) {
    if (!part?.trim()) continue;
    if (listingBodyAllowed(part, p)) lines.push(part);
    else omitted = true;
  }
  if (listPrice) lines.push(`Precio: $${Number(listPrice).toLocaleString("es-MX", { maximumFractionDigits: 2 })}`);
  lines.push("Pregunta por disponibilidad.");
  return { title, description: lines.join("\n"), omitted };
}

export async function registerMarketplaceListing(a: Actor, productId: string, rawUrl: string, version?: number) {
  const parsed = parseMarketplaceUrl(rawUrl);
  if (!parsed) throw new UserError("Pega el enlace de la publicación de Marketplace (facebook.com/marketplace/item/…)");
  return prisma.$transaction(async (tx) => {
    const p = await lockProduct(tx, a.orgId, productId, version);
    if (p.quantityOnHand <= 0) throw new UserError("Este producto ya no tiene piezas. Si te llegaron más, súmalas en «Corregir datos».");
    const price = await tx.resaleApprovedPrice.findFirst({ where: { organizationId: a.orgId, productId, supersededAt: null } });
    const dup = await tx.resaleChannelListing.findFirst({ where: { organizationId: a.orgId, channel: "FACEBOOK_MARKETPLACE", externalId: parsed.externalId } });
    if (dup && dup.productId !== productId) throw new UserError("Ese enlace ya está ligado a otro producto");
    const listing = dup
      ? await tx.resaleChannelListing.update({ where: { id: dup.id }, data: { externalUrl: parsed.url, status: "ACTIVA", lastCheckedAt: new Date(), publishedPrice: price?.listPrice ?? dup.publishedPrice, needsManualUpdate: false } })
      : await tx.resaleChannelListing.create({
          data: { organizationId: a.orgId, productId, channel: "FACEBOOK_MARKETPLACE", externalId: parsed.externalId, externalUrl: parsed.url, publishedPrice: price?.listPrice ?? null, status: "ACTIVA", syncMode: "ASISTIDA", lastCheckedAt: new Date() },
        });
    await tx.resaleProduct.update({ where: { id: p.id }, data: { updatedAt: new Date() } });
    await tx.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.marketplace.link", resource: "ResaleChannelListing", resourceId: listing.id, metadata: { productId, externalId: parsed.externalId } } });
    return listing;
  });
}

/** La usuaria confirma que ya actualizó la publicación a mano (vendida, pausada o con nuevo precio). */
/** Ronda 13: «Ya la marqué vendida» por error → vuelve el aviso y la tarea para marcarla en Facebook. */
export async function reopenListingReminder(a: Actor, listingId: string, version?: number) {
  return prisma.$transaction(async (tx) => {
    const ref = await tx.resaleChannelListing.findFirst({ where: { id: listingId, organizationId: a.orgId }, select: { productId: true } });
    if (!ref) throw new UserError("Publicación no encontrada");
    const p = await lockProduct(tx, a.orgId, ref.productId, version);
    const l = await tx.resaleChannelListing.findUniqueOrThrow({ where: { id: listingId } });
    await tx.resaleChannelListing.update({ where: { id: l.id }, data: { status: "ACTIVA", needsManualUpdate: true } });
    await tx.task.updateMany({ where: { organizationId: a.orgId, status: "DONE", title: `Marca vendida en Marketplace: ${p.title}`.slice(0, 200) }, data: { status: "OPEN", completedAt: null, completedById: null } });
    await tx.resaleProduct.update({ where: { id: p.id }, data: { updatedAt: new Date() } });
    await tx.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.marketplace.reminder_reopen", resource: "ResaleChannelListing", resourceId: l.id } });
  });
}

export async function markListingUpdated(a: Actor, listingId: string, status: "ACTIVA" | "VENDIDA" | "PAUSADA" | "ELIMINADA", version?: number) {
  return prisma.$transaction(async (tx) => {
    const ref = await tx.resaleChannelListing.findFirst({ where: { id: listingId, organizationId: a.orgId }, select: { productId: true } });
    if (!ref) throw new UserError("Publicación no encontrada");
    const p = await lockProduct(tx, a.orgId, ref.productId, version);
    const l = await tx.resaleChannelListing.findUniqueOrThrow({ where: { id: listingId } });
    const price = await tx.resaleApprovedPrice.findFirst({ where: { organizationId: a.orgId, productId: l.productId, supersededAt: null } });
    await tx.resaleChannelListing.update({ where: { id: l.id }, data: { status, needsManualUpdate: false, lastCheckedAt: new Date(), publishedPrice: status === "ACTIVA" ? price?.listPrice ?? l.publishedPrice : l.publishedPrice } });
    const doneTitle = status === "ACTIVA" ? `Reactiva en Marketplace: ${p.title}` : `Marca vendida en Marketplace: ${p.title}`;
    await tx.task.updateMany({ where: { organizationId: a.orgId, status: "OPEN", title: doneTitle.slice(0, 200) }, data: { status: "DONE", completedAt: new Date(), completedById: a.userId } });
    await tx.resaleProduct.update({ where: { id: p.id }, data: { updatedAt: new Date() } });
    await tx.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.marketplace.update", resource: "ResaleChannelListing", resourceId: l.id, metadata: { status } } });
  });
}
