"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/modules";
import { lockProduct, readResaleProductRevision, ResaleRevisionConflict } from "@/lib/resale/revisions";
import { UserError } from "@/lib/user-error";
import * as inv from "@/lib/resale/inventory";
import { prisma } from "@/lib/prisma";
import { markListingUpdated, registerMarketplaceListing, reopenListingReminder } from "@/lib/resale/marketplace";
import { isTestEnv } from "@/lib/app-env";
import { disableCatalogFeed, rotateCatalogToken } from "@/lib/resale/catalog-feed";
import { generateListingDescription, saveListingDescription } from "@/lib/resale/description";
import { readPriceFromLink } from "@/lib/resale/link-price";
import { canManageResale } from "@/lib/resale/context";
import { recentSalesSummary } from "@/lib/resale/summary";
import { checkRateLimit } from "@/lib/rate-limit";
import { REPLY_INTENTS } from "@/lib/resale/reply-context";
import { createInquiry, replyForCopy, ResaleContactConflict, markOfferAttended, setInquiryStatus, suggestReplies, type ReplyIntent, type ContactChoice } from "@/lib/resale/replies";

/**
 * Acciones de Reymen Reventa. Toda acción valida sesión, rol y módulo RESALE, y opera solo sobre la
 * organización de la sesión (los servicios filtran por organizationId).
 */
async function actor(): Promise<inv.Actor> {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId || !canManageResale(session.user.role)) throw new UserError("No autorizado");
  await assertModuleEnabled(orgId, "RESALE");
  return { orgId, userId: session.user.id };
}

// Cierre: una acción de Reventa (apartar, vender, deshacer, ofertas…) cambia también el CRM (contacto, etapas,
// tareas) e Inicio. Se refresca todo el portal para que ninguna pantalla quede con datos viejos.
const refresh = (productId?: string) => {
  revalidatePath("/portal", "layout");
  revalidatePath("/portal/reventa");
  if (productId) revalidatePath(`/portal/reventa/producto/${productId}`);
};

async function versioned<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ResaleRevisionConflict) return { conflict: error.current };
    throw error;
  }
}

const revision = z.number().int().min(0);
const id = z.string().min(1).max(40);
const conditions = ["NUEVO_CON_ETIQUETA", "NUEVO_SIN_ETIQUETA", "USADO_EXCELENTE", "USADO_BUENO", "CON_DEFECTO", "DESCONOCIDO"] as const;
const channels = ["FACEBOOK_MARKETPLACE", "FACEBOOK_PAGE", "INSTAGRAM", "WHATSAPP", "MERCADO_FISICO", "WEB"] as const;
const opt = (max: number) => z.string().max(max).nullish();

const productInput = z.object({
  title: z.string().max(140),
  brand: opt(80),
  model: opt(80),
  variant: opt(120),
  category: opt(80),
  categoryKind: z.enum(["MODA_MARCA", "ESTABLE"]).optional(),
  condition: z.enum(conditions).optional(),
  description: opt(2000),
  defects: opt(1000),
  accessories: opt(1000),
  quantity: z.number().int().min(0).max(9999).optional(),
  unitCost: opt(20),
  extraCosts: opt(20),
  minProfitMxn: opt(20),
  identificationConfirmed: z.boolean().optional(),
  locationLabel: opt(80),
  expectedQuantity: z.number().int().min(0).max(9999).optional(),
});

const parse = <T>(schema: z.ZodType<T>, v: unknown): T => {
  const r = schema.safeParse(v);
  if (!r.success) throw new UserError("Revisa los datos");
  return r.data;
};

/**
 * Ronda 11: antes de crear se buscan productos con el mismo nombre. Si hay, NO se crea: se devuelven para que ella
 * elija «Ver el que ya tengo», «Es otro, crearlo» (confirmDuplicate) o «Cancelar». `createKey` evita dos productos
 * por doble toque o reintento.
 */
export async function createResaleProduct(input: z.input<typeof productInput> & { confirmDuplicate?: boolean; createKey?: string | null }) {
  const a = await actor();
  const data = parse(productInput, input);
  const createKey = parse(z.string().max(80).nullish(), input.createKey);
  if (createKey) {
    const same = await prisma.resaleProduct.findFirst({ where: { organizationId: a.orgId, createKey }, select: { id: true, sku: true, version: true, deletedAt: true } });
    if (same?.deletedAt) throw new UserError("Ese borrador ya se borró. Empieza un alta nueva.");
    if (same) return { id: same.id, sku: same.sku, version: same.version, duplicates: [] };
  }
  const dupes = await inv.findSameTitleProducts(a.orgId, data.title);
  if (dupes.length && input.confirmDuplicate !== true) {
    return { id: null, sku: null, version: null, duplicates: dupes.map((d) => ({ id: d.id, sku: d.sku, title: d.title, status: d.status, photoId: d.photos[0]?.id ?? null, listPrice: d.prices[0]?.listPrice.toString() ?? null, floorPrice: d.prices[0]?.floorPrice.toString() ?? null, quantityOnHand: d.quantityOnHand })) };
  }
  const p = await inv.createProduct(a, { ...data, createKey });
  if (dupes.length) await prisma.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.product.duplicate_confirmed", resource: "ResaleProduct", resourceId: p.id, metadata: { sameTitleAs: dupes.map((d) => d.id) } } });
  refresh();
  return { id: p.id, sku: p.sku, version: p.version, duplicates: [] };
}

/** Ronda 9: ¿ya hay un producto con este mismo nombre? (aviso de posible duplicado en el alta). */
export async function findSameTitleResaleProducts(title: string) {
  const a = await actor();
  const rows = await inv.findSameTitleProducts(a.orgId, parse(z.string().max(140), title));
  return rows.map((r) => ({ id: r.id, sku: r.sku, title: r.title, status: r.status, quantityOnHand: r.quantityOnHand, photoId: r.photos[0]?.id ?? null, listPrice: r.prices[0]?.listPrice.toString() ?? null, floorPrice: r.prices[0]?.floorPrice.toString() ?? null }));
}

export async function isResaleDraftAvailable(productId: string) {
  const a = await actor();
  return prisma.resaleProduct.findFirst({
    where: { id: parse(id, productId), organizationId: a.orgId, deletedAt: null },
    select: { version: true },
  });
}

export async function updateResaleProduct(productId: string, input: Partial<z.input<typeof productInput>>, version: number) {
  const a = await actor();
  return versioned(async () => {
    const r = await inv.updateProduct(a, parse(id, productId), parse(productInput.partial(), input), parse(revision, version));
    refresh(productId);
    // Piso recalculado (o que no se pudo aplicar porque quedaría arriba del precio): la pantalla lo dice.
    return { floorChange: r.floorChange, product: { id: r.id, version: r.version, title: r.title, status: r.status, quantityOnHand: r.quantityOnHand, quantityReserved: r.quantityReserved }, approved: r.price ? { listPrice: r.price.listPrice.toString(), floorPrice: r.price.floorPrice.toString() } : null };
  });
}

export async function pauseResaleProduct(productId: string, paused: boolean, version: number) {
  const a = await actor();
  return versioned(async () => {
    await inv.setProductPaused(a, parse(id, productId), paused, parse(revision, version));
    refresh(productId);
    return { ok: true as const };
  });
}

export async function deleteResaleProduct(productId: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    await inv.deleteProduct(a, parse(id, productId), parse(revision, version));
    refresh();
    return { ok: true as const };
  });
}

export async function shrinkResaleProduct(productId: string, quantity: number, reason: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    await inv.recordShrinkage(a, parse(id, productId), quantity, parse(z.string().max(300), reason), parse(revision, version));
    refresh(productId);
    return { ok: true as const };
  });
}

const evidenceInput = z.object({
  sourceType: z.enum(["TIENDA_OFICIAL", "RETAIL", "MARKETPLACE_VENDIDO", "MARKETPLACE_PUBLICADO", "PROVEEDOR", "USUARIO"]),
  sourceName: z.string().max(120),
  sourceUrl: opt(1000),
  observedPrice: z.string().max(20),
  shippingCost: opt(20),
  condition: z.enum(conditions),
  isSoldPrice: z.boolean().optional(),
  differences: z.array(z.string().max(30)).max(8).optional(),
  notes: opt(500),
});

export async function researchResalePrice(productId: string, evidence: z.input<typeof evidenceInput>[]) {
  const a = await actor();
  const { calc } = await inv.researchPrice(a, parse(id, productId), parse(z.array(evidenceInput).min(1).max(20), evidence));
  refresh(productId);
  const s = (d: { toString(): string } | null) => (d ? d.toString() : null);
  return {
    confidence: calc.confidence,
    flags: calc.flags,
    newPriceReference: s(calc.newPriceReference),
    marketCeiling: s(calc.marketCeiling),
    profitableFloor: s(calc.profitableFloor),
    suggestedListPrice: s(calc.suggestedListPrice),
    suggestedFloorPrice: s(calc.suggestedFloorPrice),
    steps: calc.negotiationSteps.map(String),
    costTotal: s(calc.costTotal),
  };
}

/** Lee el precio publicado en la página que pegó la usuaria, para que lo confirme. No guarda nada. */
export async function readResalePriceFromLink(url: string) {
  const a = await actor();
  const rate = await checkRateLimit(`resale-link-price:${a.orgId}`, { limit: 40, windowMs: 3_600_000 });
  if (!rate.allowed) throw new UserError("Espera un momento antes de leer otro enlace");
  return readPriceFromLink(parse(z.string().max(1000), url));
}

const approvalInput = z.object({
  version: revision,
  listPrice: z.string().max(20),
  floorPrice: z.string().max(20),
  steps: z.array(z.string().max(20)).max(5).optional(),
  overrideReason: opt(500),
  scarcity: z.object({ reason: z.enum(["AGOTADO_EN_TIENDA", "EDICION_LIMITADA", "VARIANTE_DIFICIL", "OTRO"]), source: z.string().max(200), checkedOn: z.string().max(10), explanation: z.string().max(500) }).nullish(),
  confirmedManual: z.boolean().optional(),
  belowMinProfitConfirmed: z.boolean().optional(),
});

export async function approveResalePrice(productId: string, input: z.input<typeof approvalInput>) {
  const a = await actor();
  return versioned(async () => {
    const { price, product } = await inv.approvePrice(a, parse(id, productId), parse(approvalInput, input));
    refresh(productId);
    return { id: price.id, version: product.version, listPrice: price.listPrice.toString(), floorPrice: price.floorPrice.toString() };
  });
}

const reserveInput = z.object({
  version: revision,
  inquiryVersion: revision.optional(),
  productId: id,
  quantity: z.number().int().min(1).max(999).optional(),
  contactName: opt(120),
  inquiryId: id.nullish(),
  agreedPrice: opt(20),
  deposit: opt(20),
  belowFloorConfirmed: z.boolean().optional(),
  hours: z.number().int().min(1).max(168).optional(),
  idempotencyKey: z.string().max(80),
}).refine((input) => !input.inquiryId || input.inquiryVersion !== undefined);

export async function reserveResaleProduct(input: z.input<typeof reserveInput>) {
  const a = await actor();
  return versioned(async () => {
    const r = await inv.reserveProduct(a, parse(reserveInput, input));
    refresh(input.productId);
    return { id: r.reservation.id, expiresAt: r.reservation.expiresAt.toISOString(), agreedPrice: r.reservation.agreedPrice?.toString() ?? null };
  });
}

export async function releaseResaleReservation(reservationId: string, productId: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    await inv.releaseReservation(a, parse(id, reservationId), inv.RELEASED_BY_HAND, new Date(), parse(revision, version));
    refresh(productId);
    return { ok: true as const };
  });
}

const saleInput = z.object({
  version: revision,
  inquiryVersion: revision.optional(),
  productId: id,
  quantity: z.number().int().min(1).max(999).optional(),
  unitPrice: z.string().max(20),
  channel: z.enum(channels),
  paymentMethod: z.enum(["EFECTIVO", "TRANSFERENCIA", "TARJETA", "OTRO"]),
  paymentStatus: z.enum(["PENDIENTE", "PAGADO"]).optional(),
  reservationId: id.nullish(),
  inquiryId: id.nullish(),
  belowFloorConfirmed: z.boolean().optional(),
  lossConfirmed: z.boolean().optional(),
  idempotencyKey: z.string().max(80),
}).refine((input) => !input.inquiryId || input.inquiryVersion !== undefined);

export async function recordResaleSale(input: z.input<typeof saleInput>) {
  const a = await actor();
  return versioned(async () => {
    const r = await inv.recordSale(a, parse(saleInput, input));
    refresh(input.productId);
    return { id: r.sale.id, version: r.sale.version, folio: r.sale.folio, total: r.sale.total.toString(), profit: r.sale.grossProfit.toString(), marketplaceTaskId: r.marketplaceTaskId, duplicate: r.duplicate };
  });
}

export async function cancelResaleSale(saleId: string, reason: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    const sale = await inv.cancelSale(a, parse(id, saleId), parse(z.string().max(300), reason), new Date(), parse(revision, version));
    const totals = await recentSalesSummary(a.orgId);
    refresh();
    return { id: sale.id, status: sale.status, products: sale.items.map((item) => item.product), totals };
  });
}

export async function markResaleSalePaid(saleId: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    await inv.markSalePaid(a, parse(id, saleId), parse(revision, version));
    refresh();
    return { ok: true as const };
  });
}

export async function linkResaleMarketplace(productId: string, url: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    await registerMarketplaceListing(a, parse(id, productId), parse(z.string().max(1000), url), parse(revision, version));
    refresh(productId);
    return { ok: true as const };
  });
}

export async function reopenResaleListingReminder(listingId: string, productId: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    await reopenListingReminder(a, parse(id, listingId), parse(revision, version));
    refresh(productId);
    return { ok: true as const };
  });
}

export async function undoResaleShrink(productId: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    await inv.undoShrinkage(a, parse(id, productId), parse(revision, version));
    refresh(productId);
    return { ok: true as const };
  });
}

/** Solo en el ambiente de prueba (REYMEN_ENV=test): vence un apartado ya, para probar qué pasa al vencer. */
export async function simulateResaleHoldExpiry(reservationId: string, productId: string, version: number) {
  if (!isTestEnv()) throw new UserError("Solo disponible en el ambiente de prueba");
  const a = await actor();
  return versioned(async () => {
    const pid = parse(id, productId);
    const rid = parse(id, reservationId);
    await prisma.$transaction(async (tx) => {
      await lockProduct(tx, a.orgId, pid, parse(revision, version));
      const r = await tx.resaleReservation.updateMany({
        where: { id: rid, organizationId: a.orgId, productId: pid, status: "ACTIVO" },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      if (!r.count) throw new UserError("Apartado no encontrado");
    });
    await inv.expireReservations(new Date(), { organizationId: a.orgId });
    await prisma.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.reservation.simulated_expiry", resource: "ResaleReservation", resourceId: rid } });
    refresh(pid);
    return { ok: true as const };
  });
}

export async function updateResaleListing(listingId: string, productId: string, status: "ACTIVA" | "VENDIDA" | "PAUSADA" | "ELIMINADA", version: number) {
  const a = await actor();
  return versioned(async () => {
    await markListingUpdated(a, parse(id, listingId), parse(z.enum(["ACTIVA", "VENDIDA", "PAUSADA", "ELIMINADA"]), status), parse(revision, version));
    refresh(productId);
    return { ok: true as const };
  });
}

export async function createResaleInquiry(input: { productId: string; contactName?: string | null; contactPhone?: string | null; channel?: (typeof channels)[number]; note?: string | null; contactChoice?: ContactChoice; version: number }) {
  const a = await actor();
  const v = parse(z.object({ productId: id, version: revision, contactName: opt(120), contactPhone: opt(30), channel: z.enum(channels).optional(), note: opt(1000), contactChoice: z.object({ id, name: z.string().max(300), decision: z.enum(["use", "rename"]) }).optional() }), input);
  try {
    const inquiry = await createInquiry(a, v);
    refresh(v.productId);
    return { id: inquiry.id, version: inquiry.version, reused: inquiry.reused, contactName: inquiry.contactName };
  } catch (e) {
    if (e instanceof ResaleContactConflict) return { conflict: e.contact };
    if (e instanceof ResaleRevisionConflict) return { revisionConflict: e.current };
    throw e;
  }
}

export async function setResaleInquiryStatus(inquiryId: string, productId: string, status: "INTERESADO" | "NO_COMPRO", version: number) {
  const a = await actor();
  return versioned(async () => {
    await setInquiryStatus(a, parse(id, inquiryId), parse(z.enum(["INTERESADO", "NO_COMPRO"]), status), { productId: parse(id, productId), version: parse(revision, version) });
    refresh(productId);
    return { ok: true as const };
  });
}

/** La usuaria ya contestó una oferta escalada: se quita la alerta y se completa su tarea. */
export async function markResaleOfferAttended(offerId: string, productId: string, inquiryId: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    await markOfferAttended(a, parse(id, offerId), { productId: parse(id, productId), inquiryId: parse(id, inquiryId), version: parse(revision, version) });
    refresh(productId);
    return { ok: true as const };
  });
}

export async function suggestResaleReplies(input: { productId: string; intent: ReplyIntent; inquiryId?: string | null; customerOffer?: string | null; useListPrice?: boolean; reuseSavedOffer?: boolean; reservationId?: string | null; version?: number; inquiryVersion?: number }) {
  const a = await actor();
  return versioned(async () => {
    const v = parse(z.object({
      productId: id, intent: z.enum(REPLY_INTENTS), inquiryId: id.nullish(), customerOffer: opt(20),
      useListPrice: z.boolean().optional(), reuseSavedOffer: z.boolean().optional(), reservationId: id.nullish(),
      version: revision.optional(), inquiryVersion: revision.optional(),
    })
      .refine((data) => data.intent !== "OFERTA" || (data.version !== undefined && (!data.inquiryId || data.inquiryVersion !== undefined)))
      .refine((data) => !data.reuseSavedOffer || (data.intent === "OFERTA" && data.inquiryId && !data.customerOffer)), input);
    const r = await suggestReplies(a, v);
    refresh(v.productId);
    return r;
  });
}

export async function saveResaleSettings(input: { minProfitMxn: string | null; reservationHours: number }) {
  const a = await actor();
  const v = parse(z.object({ minProfitMxn: z.string().max(20).nullable(), reservationHours: z.number().int() }), input);
  await inv.saveResaleSettings(a, v);
  refresh();
}

export async function rotateResaleCatalogToken(contactUrl: string | null) {
  const a = await actor();
  const token = await rotateCatalogToken(a, parse(z.string().max(500).nullable(), contactUrl));
  refresh();
  return { token };
}

export async function disableResaleCatalogFeed() {
  const a = await actor();
  await disableCatalogFeed(a);
  refresh();
}

/** «Generar descripción»: texto breve y llamativo con producto y precio publicado (sin costo ni piso). */
export async function generateResaleDescription(productId: string, variant = 0, saveIfEmpty = false, version?: number) {
  const a = await actor();
  return versioned(async () => {
    const r = await generateListingDescription(a, parse(id, productId), { variant: parse(z.number().int().min(0).max(1000), variant), saveIfEmpty: parse(z.boolean(), saveIfEmpty), version: saveIfEmpty ? parse(revision, version) : undefined });
    if (r.saved) refresh(productId);
    return r;
  });
}

/** Guarda la descripción para publicar (la generada que ella eligió o la que escribió). */
export async function saveResaleListingDescription(productId: string, text: string, version: number) {
  const a = await actor();
  return versioned(async () => {
    const r = await saveListingDescription(a, parse(id, productId), parse(z.string().max(2000), text), parse(revision, version));
    refresh(productId);
    return r;
  });
}


export async function readResaleReplyForCopy(replyId: string) {
  const a = await actor();
  return versioned(async () => ({ text: await replyForCopy(a, parse(id, replyId)) }));
}

export async function reviewResaleProduct(productId: string) {
  const a = await actor();
  const current = await prisma.$transaction((tx) => readResaleProductRevision(tx, a.orgId, parse(id, productId)));
  refresh(current.id);
  return current;
}
