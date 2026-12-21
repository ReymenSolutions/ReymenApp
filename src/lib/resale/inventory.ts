import { Prisma, type ResaleChannel, type ResalePaymentMethod, type ResalePaymentStatus, type ResaleProductStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lockInquiry, lockProduct, lockSale, ResaleRevisionConflict } from "./revisions";
import { UserError } from "@/lib/user-error";
import { checkApproval, dec, ladderBetween, profitAt, suggestPrice, type Condition, type Evidence, type PricingResult } from "./pricing";
import { addResaleNote, completeTasks, createLeadTask, resolveEscalatedOffers, syncInquiryToCrm } from "./crm";
import { validCheckedOn, validExplanation, validSource } from "./evidence";
import { endSentence, fmtDateTime, fmtMoney } from "./labels";
import { normalizeLine, normalizeMultiline } from "@/lib/text";

/** Motivo cuando ella libera un apartado a mano («No vino: liberar»). */
export const RELEASED_BY_HAND = "lo liberaste tú porque no vino";

/**
 * Inventario, apartados y ventas de Reymen Reventa (spec §7). Reglas:
 * - Stock nunca negativo; apartado ≤ existencia (CHECK en BD + UPDATE condicional).
 * - Cada cambio de stock deja un ResaleMovement y AuditLog en la misma transacción.
 * - Venta y apartado son idempotentes por llave; dos intentos sobre la última pieza → una sola venta.
 * - Un producto sin precio aprobado vigente no se ofrece ni se aparta.
 */
type Tx = Prisma.TransactionClient;
export type Actor = { orgId: string; userId: string | null };

const money = (v: Prisma.Decimal.Value | null | undefined, label = "monto"): Prisma.Decimal | null => {
  if (v === null || v === undefined || (typeof v === "string" && !v.trim())) return null;
  let d: Prisma.Decimal;
  try { d = dec(typeof v === "string" ? v.replace(/[$,\s]/g, "") : v); } catch { throw new UserError(`Revisa el ${label}`); }
  if (!d.isFinite() || d.lt(0) || d.decimalPlaces() > 2 || d.gt(9_999_999_999.99)) throw new UserError(`Revisa el ${label}`);
  return d;
};
export const parseMoney = money;

async function audit(tx: Tx, a: Actor, action: string, resource: string, resourceId: string, metadata?: Prisma.InputJsonValue) {
  await tx.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action, resource, resourceId, metadata } });
}

async function nextCounter(tx: Tx, orgId: string, key: string): Promise<number> {
  const [row] = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "ResaleCounter" ("id", "organizationId", "key", "value") VALUES (${`rc_${orgId}_${key}`}, ${orgId}, ${key}, 1)
    ON CONFLICT ("organizationId", "key") DO UPDATE SET "value" = "ResaleCounter"."value" + 1
    RETURNING "value"`;
  return row.value;
}

export async function getResaleSettings(orgId: string, db: Tx = prisma) {
  const s = await db.resaleSettings.findUnique({ where: { organizationId: orgId } });
  return s ?? { organizationId: orgId, minProfitMxn: null, reservationHours: 24, evidenceDaysFashion: 14, evidenceDaysStable: 30, ceilingFactors: null };
}

export async function saveResaleSettings(a: Actor, input: { minProfitMxn: string | null; reservationHours: number }) {
  const minProfitMxn = money(input.minProfitMxn, "ganancia mínima");
  const hours = Math.trunc(input.reservationHours);
  if (!Number.isFinite(hours) || hours < 1 || hours > 168) throw new UserError("El apartado debe durar entre 1 y 168 horas");
  return prisma.$transaction(async (tx) => {
    const s = await tx.resaleSettings.upsert({
      where: { organizationId: a.orgId },
      create: { organizationId: a.orgId, minProfitMxn, reservationHours: hours },
      update: { minProfitMxn, reservationHours: hours },
    });
    await audit(tx, a, "resale.settings.update", "ResaleSettings", s.id, { minProfitMxn: minProfitMxn?.toString() ?? null, reservationHours: hours });
    return s;
  });
}

/** Estado derivado del stock y del precio. PAUSADO y MERMA son decisiones humanas y se respetan. */
export function deriveStatus(p: { status: ResaleProductStatus; quantityOnHand: number; quantityReserved: number; identificationConfirmed: boolean }, hasPrice: boolean): ResaleProductStatus {
  if (p.status === "PAUSADO") return p.status;
  // Ronda 9: «perdido / dañado» solo mientras no haya piezas; si vuelven a sumarse, se recalcula.
  if (p.status === "MERMA" && p.quantityOnHand <= 0) return p.status;
  if (!hasPrice) return p.identificationConfirmed ? "PRECIO_PENDIENTE" : "BORRADOR";
  if (p.quantityOnHand <= 0) return "AGOTADO";
  if (p.quantityOnHand - p.quantityReserved <= 0) return "APARTADO";
  return "DISPONIBLE";
}

async function currentPrice(tx: Tx | typeof prisma, orgId: string, productId: string) {
  return tx.resaleApprovedPrice.findFirst({ where: { organizationId: orgId, productId, supersededAt: null }, orderBy: { approvedAt: "desc" } });
}

async function refreshStatus(tx: Tx, orgId: string, productId: string) {
  const p = await tx.resaleProduct.findFirstOrThrow({ where: { id: productId, organizationId: orgId } });
  const price = await currentPrice(tx, orgId, productId);
  const status = deriveStatus(p, Boolean(price));
  return status !== p.status ? tx.resaleProduct.update({ where: { id: p.id }, data: { status } }) : p;
}

// ───────────────────────────── Productos ─────────────────────────────

export type ProductInput = {
  title: string;
  /** Piezas que ella veía al editar: si cambiaron (se vendió/apartó algo), no se pisa el inventario (cierre). */
  expectedQuantity?: number;
  /** Llave del alta (idempotencia): el mismo intento devuelve el mismo producto. */
  createKey?: string | null;
  brand?: string | null;
  model?: string | null;
  variant?: string | null;
  category?: string | null;
  categoryKind?: "MODA_MARCA" | "ESTABLE";
  condition?: Condition;
  description?: string | null;
  defects?: string | null;
  accessories?: string | null;
  quantity?: number;
  unitCost?: string | null;
  extraCosts?: string | null;
  /** Ganancia mínima de esta pieza; vacío = usa la general. */
  minProfitMxn?: string | null;
  identificationConfirmed?: boolean;
  locationLabel?: string | null;
};

// Ronda 11: todo texto libre pasa por el mismo normalizador (espacios raros → espacio normal; nunca quita los
// espacios entre palabras; conserva acentos y saltos de línea).
const clean = (s: string | null | undefined, max: number) => {
  const v = normalizeMultiline(s);
  return v ? v.slice(0, max) : null;
};

const normalizeCreateKey = (input: ProductInput) =>
  input.createKey && /^[A-Za-z0-9_-]{8,80}$/.test(input.createKey) ? input.createKey : null;

async function findCreationRetry(tx: Tx, orgId: string, createKey: string | null) {
  // El chequeo y el alta quedan serializados por tienda, incluso si dos solicitudes tienen llaves distintas.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"resale-create:" + orgId}))`;
  const same = createKey ? await tx.resaleProduct.findUnique({
    where: { organizationId_createKey: { organizationId: orgId, createKey } },
  }) : null;
  if (same?.deletedAt) throw new UserError("Ese borrador ya se borró. Empieza un alta nueva.");
  return same;
}

async function insertProduct(tx: Tx, a: Actor, input: ProductInput, createKey: string | null, photoHashes: string[]) {
  const title = normalizeLine(input.title).slice(0, 140) || null;
  if (!title || title.length < 2) throw new UserError("Escribe qué es el producto");
  const qty = Math.trunc(input.quantity ?? 1);
  if (!Number.isFinite(qty) || qty < 0 || qty > 9999) throw new UserError("Revisa la cantidad");
  const unitCost = money(input.unitCost, "costo");
  const extraCosts = money(input.extraCosts, "gasto extra") ?? dec(0);
  const minProfitMxn = money(input.minProfitMxn, "ganancia mínima");
  const n = await nextCounter(tx, a.orgId, "sku");
  const sku = `RV-${String(n).padStart(4, "0")}`;
  const confirmed = Boolean(input.identificationConfirmed);
  const product = await tx.resaleProduct.create({
    data: {
      organizationId: a.orgId,
      sku,
      title,
      createKey,
      initialPhotoHashes: photoHashes,
      brand: clean(input.brand, 80),
      model: clean(input.model, 80),
      variant: clean(input.variant, 120),
      category: clean(input.category, 80),
      categoryKind: input.categoryKind ?? "ESTABLE",
      condition: input.condition ?? "DESCONOCIDO",
      description: clean(input.description, 2000),
      defects: clean(input.defects, 1000),
      accessories: clean(input.accessories, 1000),
      quantityOnHand: qty,
      unitCost,
      extraCosts,
      minProfitMxn,
      identificationConfirmed: confirmed,
      locationLabel: clean(input.locationLabel, 80),
      status: confirmed ? "PRECIO_PENDIENTE" : "BORRADOR",
      createdById: a.userId,
    },
  });
  if (qty > 0) await tx.resaleMovement.create({ data: { organizationId: a.orgId, productId: product.id, type: "ALTA", onHandDelta: qty, actorId: a.userId } });
  await audit(tx, a, "resale.product.create", "ResaleProduct", product.id, { sku, quantity: qty });
  return product;
}

export async function createProduct(a: Actor, input: ProductInput) {
  return prisma.$transaction(async (tx) => {
    const createKey = normalizeCreateKey(input);
    return await findCreationRetry(tx, a.orgId, createKey) ?? insertProduct(tx, a, input, createKey, []);
  });
}

/** Nombre para comparar duplicados (no se guarda así): minúsculas, sin acentos y con espacios normalizados. */
export const titleKey = (s: string) => normalizeLine(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

async function sameTitleRows(db: Tx, orgId: string, title: string) {
  const key = titleKey(title);
  if (key.length < 2) return [];
  const rows = await db.resaleProduct.findMany({
    where: { organizationId: orgId, deletedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, title: true },
  });
  return rows.filter((r) => titleKey(r.title) === key);
}

async function duplicateCards(db: Tx, orgId: string, ids: string[]) {
  if (!ids.length) return [];
  const cards = await db.resaleProduct.findMany({
    where: { id: { in: ids }, organizationId: orgId, deletedAt: null },
    select: { id: true, sku: true, title: true, status: true, quantityOnHand: true, photos: { select: { id: true }, orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }], take: 1 }, prices: { where: { supersededAt: null }, select: { listPrice: true, floorPrice: true }, take: 1 } },
  });
  const byId = new Map(cards.map((card) => [card.id, card]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export async function findSameTitleProducts(orgId: string, title: string) {
  const rows = await sameTitleRows(prisma, orgId, title);
  return duplicateCards(prisma, orgId, rows.slice(0, 5).map((r) => r.id));
}

async function exactDuplicateIds(tx: Tx, orgId: string, titleIds: string[], unitCost: Prisma.Decimal | null, hashes: string[]) {
  if (!unitCost || !hashes.length || !titleIds.length) return [];
  const sameCost = await tx.resaleProduct.findMany({
    where: { organizationId: orgId, deletedAt: null, id: { in: titleIds }, unitCost },
    select: { id: true, initialPhotoHashes: true },
  });
  const exact = new Set(sameCost.filter((p) => p.initialPhotoHashes.some((hash) => hashes.includes(hash))).map((p) => p.id));
  const checkStored = sameCost.filter((p) => !exact.has(p.id)).map((p) => p.id);
  if (checkStored.length) {
    // Las fotos guardadas antes de este cambio se comparan con el JPEG que genera la misma normalización.
    const stored = await tx.$queryRaw<{ productId: string }[]>`
      SELECT DISTINCT "productId" FROM "ResaleProductPhoto"
      WHERE "organizationId" = ${orgId} AND "productId" IN (${Prisma.join(checkStored)})
        AND encode(sha256("bytes"), 'hex') IN (${Prisma.join(hashes)})`;
    for (const photo of stored) exact.add(photo.productId);
  }
  return titleIds.filter((id) => exact.has(id));
}

export async function createProductWithDuplicateCheck(a: Actor, input: ProductInput, options: {
  photoHashes: string[]; confirmSameTitle: boolean; confirmedExactIds: string[];
}) {
  return prisma.$transaction(async (tx) => {
    const createKey = normalizeCreateKey(input);
    const retry = await findCreationRetry(tx, a.orgId, createKey);
    if (retry) return { product: retry, duplicates: [], exact: false };
    const same = (await sameTitleRows(tx, a.orgId, input.title)).map((p) => p.id);
    const exact = await exactDuplicateIds(tx, a.orgId, same, money(input.unitCost, "costo"), options.photoHashes);
    const unconfirmed = exact.filter((id) => !options.confirmedExactIds.includes(id));
    if (unconfirmed.length || (!options.confirmSameTitle && same.length)) {
      const candidates = unconfirmed.length ? unconfirmed : same;
      return { product: null, duplicates: await duplicateCards(tx, a.orgId, candidates.slice(0, 5)), exact: unconfirmed.length > 0 };
    }
    const product = await insertProduct(tx, a, input, createKey, options.photoHashes);
    if (same.length) {
      await audit(tx, a, "resale.product.duplicate_confirmed", "ResaleProduct", product.id, { sameTitleAs: same.slice(0, 5), exact });
    }
    return { product, duplicates: [], exact: false };
  });
}

export async function updateProduct(a: Actor, productId: string, input: Partial<ProductInput>, version?: number) {
  return prisma.$transaction(async (tx) => {
    const p = await lockProduct(tx, a.orgId, productId, version);
    const data: Prisma.ResaleProductUpdateInput = {};
    if (input.title !== undefined) {
      const t = normalizeLine(input.title).slice(0, 140);
      if (!t || t.length < 2) throw new UserError("Escribe qué es el producto");
      data.title = t;
    }
    for (const [k, max] of [["brand", 80], ["model", 80], ["variant", 120], ["category", 80], ["description", 2000], ["defects", 1000], ["accessories", 1000], ["locationLabel", 80]] as const) {
      if (input[k] !== undefined) (data as Record<string, unknown>)[k] = clean(input[k], max);
    }
    if (input.categoryKind) data.categoryKind = input.categoryKind;
    if (input.condition) data.condition = input.condition;
    if (input.unitCost !== undefined) data.unitCost = money(input.unitCost, "costo");
    if (input.extraCosts !== undefined) data.extraCosts = money(input.extraCosts, "gasto extra") ?? dec(0);
    if (input.minProfitMxn !== undefined) data.minProfitMxn = money(input.minProfitMxn, "ganancia mínima");
    if (input.identificationConfirmed !== undefined) data.identificationConfirmed = input.identificationConfirmed;
    let delta = 0;
    if (input.quantity !== undefined) {
      if (input.expectedQuantity !== undefined && input.expectedQuantity !== p.quantityOnHand) {
        throw new UserError(`Las piezas cambiaron mientras editabas (ahora hay ${p.quantityOnHand}). Revisa la cantidad y vuelve a guardar.`);
      }
      const qty = Math.trunc(input.quantity);
      if (!Number.isFinite(qty) || qty < p.quantityReserved || qty > 9999) throw new UserError(`La cantidad no puede ser menor a lo apartado (${p.quantityReserved})`);
      delta = qty - p.quantityOnHand;
      data.quantityOnHand = qty;
    }
    await tx.resaleProduct.update({ where: { id: p.id }, data });
    if (delta !== 0) await tx.resaleMovement.create({ data: { organizationId: a.orgId, productId: p.id, type: "AJUSTE", onHandDelta: delta, actorId: a.userId } });
    // Cambiar estado, variante o accesorios invalida la investigación de precio vigente (spec §6.4).
    const materialChange = (input.condition && input.condition !== p.condition) || (input.variant !== undefined && clean(input.variant, 120) !== p.variant);
    if (materialChange) await tx.resalePriceResearch.updateMany({ where: { organizationId: a.orgId, productId: p.id, status: "COMPLETA" }, data: { status: "VENCIDA" } });
    await audit(tx, a, "resale.product.update", "ResaleProduct", p.id, { fields: Object.keys(data), quantityDelta: delta, researchInvalidated: Boolean(materialChange) });
    const updated = await refreshStatus(tx, a.orgId, p.id);
    const costChanged = p.unitCost?.toString() !== updated.unitCost?.toString() || !p.extraCosts.eq(updated.extraCosts);
    const minChanged = p.minProfitMxn?.toString() !== updated.minProfitMxn?.toString();
    const floorChange = costChanged || minChanged ? await recalcFloor(tx, a, p) : null;
    const price = await currentPrice(tx, a.orgId, p.id);
    if (costChanged || minChanged) {
      const cost = updated.unitCost?.plus(updated.extraCosts);
      await audit(tx, a, "resale.price.inputs_changed", "ResaleProduct", p.id, {
        reason: "Corrección de costo, gastos o ganancia mínima",
        priceId: floorChange?.applied ? price?.id ?? null : null,
        previousMinProfit: p.minProfitMxn?.toString() ?? null,
        minProfit: updated.minProfitMxn?.toString() ?? null,
        list: price?.listPrice.toString() ?? null,
        floor: price?.floorPrice.toString() ?? null,
        profitAtList: price && cost ? price.listPrice.minus(cost).toString() : null,
        profitAtFloor: price && cost ? price.floorPrice.minus(cost).toString() : null,
      });
    }
    return { ...updated, price, floorChange };
  });
}

export type FloorChange = { from: string; to: string; applied: boolean; listPrice: string };

/**
 * Ronda 8: el piso es costo + gastos + ganancia mínima. Al editar alguno de esos datos, el precio aprobado vigente
 * se ajusta solo: si el piso era el automático anterior, pasa al nuevo; si quedó debajo del nuevo, sube. Un piso que
 * ella puso más alto a propósito se respeta. Si el nuevo piso quedaría arriba del precio publicado, no se cambia y
 * se avisa (ella decide el precio).
 */
async function recalcFloor(tx: Tx, a: Actor, before: { id: string; unitCost: Prisma.Decimal | null; extraCosts: Prisma.Decimal; minProfitMxn: Prisma.Decimal | null }): Promise<FloorChange | null> {
  const fresh = await tx.resaleProduct.findFirstOrThrow({ where: { id: before.id } });
  if (!fresh.unitCost || fresh.quantityOnHand <= 0) return null;
  const price = await currentPrice(tx, a.orgId, fresh.id);
  if (!price) return null;
  const settings = await getResaleSettings(a.orgId, tx);
  const general = settings.minProfitMxn ? dec(settings.minProfitMxn) : dec(0);
  const auto = fresh.unitCost.plus(fresh.extraCosts).plus(fresh.minProfitMxn ?? general);
  const oldAuto = before.unitCost ? before.unitCost.plus(before.extraCosts).plus(before.minProfitMxn ?? general) : null;
  const wasAuto = oldAuto !== null && price.floorPrice.eq(oldAuto);
  if (price.floorPrice.eq(auto) || (!wasAuto && price.floorPrice.gt(auto))) return null;
  const change: FloorChange = { from: price.floorPrice.toString(), to: auto.toString(), applied: false, listPrice: price.listPrice.toString() };
  if (auto.gt(price.listPrice)) return change;
  const now = new Date();
  await tx.resaleApprovedPrice.update({ where: { id: price.id }, data: { supersededAt: now, validUntil: now } });
  const next = await tx.resaleApprovedPrice.create({
    data: {
      organizationId: a.orgId, productId: fresh.id, listPrice: price.listPrice, floorPrice: auto,
      negotiationSteps: ladderBetween(price.listPrice, auto).map((s) => s.toString()),
      validFrom: now, approvedById: a.userId, approvedAt: now, researchId: price.researchId, isManual: price.isManual,
      overrideReason: "Piso recalculado: costo + gastos + ganancia mínima", brokenRules: [],
    },
  });
  await audit(tx, a, "resale.price.floor_recalc", "ResaleProduct", fresh.id, { priceId: next.id, from: change.from, to: change.to });
  return { ...change, applied: true };
}

export async function setProductPaused(a: Actor, productId: string, paused: boolean, version?: number) {
  return prisma.$transaction(async (tx) => {
    const p = await lockProduct(tx, a.orgId, productId, version);
    if (paused && p.status === "PAUSADO") return p;
    await tx.resaleProduct.update({ where: { id: p.id }, data: { status: paused ? "PAUSADO" : "BORRADOR" } });
    if (!paused) {
      // Al reanudar se recalcula desde stock y precio.
      const fresh = await tx.resaleProduct.findFirstOrThrow({ where: { id: p.id } });
      const price = await currentPrice(tx, a.orgId, p.id);
      await tx.resaleProduct.update({ where: { id: p.id }, data: { status: deriveStatus({ ...fresh, status: "DISPONIBLE" }, Boolean(price)) } });
    }
    await audit(tx, a, paused ? "resale.product.pause" : "resale.product.resume", "ResaleProduct", p.id);
    return tx.resaleProduct.findFirstOrThrow({ where: { id: p.id } });
  });
}

export async function deleteProduct(a: Actor, productId: string, version?: number) {
  return prisma.$transaction(async (tx) => {
    const p = await lockProduct(tx, a.orgId, productId, version);
    if (p.quantityReserved > 0) throw new UserError("Libera los apartados antes de borrar el producto");
    await tx.resaleProduct.update({ where: { id: p.id }, data: { deletedAt: new Date(), status: "PAUSADO" } });
    // Ronda 8: las interesadas abiertas pasan a «no compró»; sus contactos se quedan en el CRM.
    const open = await tx.resaleInquiry.findMany({ where: { organizationId: a.orgId, productId: p.id, status: { in: ["INTERESADO", "OFERTO"] } }, select: { id: true, leadId: true } });
    if (open.length) await tx.resaleInquiry.updateMany({ where: { id: { in: open.map((o) => o.id) } }, data: { status: "NO_COMPRO", lastActivityAt: new Date() } });
    await audit(tx, a, "resale.product.delete", "ResaleProduct", p.id, { sku: p.sku, closedInquiries: open.map((o) => o.id) });
    return { title: p.title, open };
  }).then(async (r) => {
    for (const o of r.open) {
      await addResaleNote(a.orgId, o.leadId, a.userId, `Reventa: «${r.title}» se borró del inventario.`);
      // El motivo se ve en el CRM: así una oportunidad «Perdido» de un producto borrado (p. ej. duplicado) se entiende.
      await syncInquiryToCrm(a.orgId, a.userId, o.id, "NO_COMPRO", { lossReason: "Producto borrado del inventario de Reventa" });
    }
    return { closed: r.open.length };
  });
}

// ───────────────────────────── Precio ─────────────────────────────

export type EvidenceInput = {
  sourceType: Evidence["sourceType"];
  sourceName: string;
  sourceUrl?: string | null;
  observedPrice: string;
  shippingCost?: string | null;
  condition: Condition;
  variant?: string | null;
  observedAt?: Date;
  isSoldPrice?: boolean;
  differences?: string[];
  notes?: string | null;
};

function safeUrl(u: string | null | undefined): string | null {
  const v = u?.trim();
  if (!v) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
    return url.toString().slice(0, 1000);
  } catch { throw new UserError("Revisa el enlace de la fuente"); }
}

/**
 * Registra evidencia capturada por la usuaria (no hay scraping ni búsqueda automática en Fase 1) y calcula la
 * sugerencia con el motor determinístico. Guarda la investigación con fecha y vencimiento.
 */
export async function researchPrice(a: Actor, productId: string, evidence: EvidenceInput[], now = new Date()) {
  if (evidence.length > 20) throw new UserError("Máximo 20 fuentes por investigación");
  const settings = await getResaleSettings(a.orgId);
  return prisma.$transaction(async (tx) => {
    const p = await tx.resaleProduct.findFirst({ where: { id: productId, organizationId: a.orgId, deletedAt: null } });
    if (!p) throw new UserError("Producto no encontrado");
    const rows = evidence.map((e) => {
      const observedPrice = money(e.observedPrice, "precio de la fuente");
      if (!observedPrice || observedPrice.lte(0)) throw new UserError("Cada fuente necesita un precio");
      const sourceName = clean(e.sourceName, 120);
      if (!sourceName) throw new UserError("Escribe de dónde sacaste el precio");
      const observedAt = e.observedAt ?? now;
      if (observedAt.getTime() > now.getTime() + 60_000) throw new UserError("La fecha de la fuente no puede ser futura");
      return {
        sourceType: e.sourceType,
        sourceName,
        sourceUrl: safeUrl(e.sourceUrl),
        observedPrice,
        shippingCost: money(e.shippingCost, "envío"),
        condition: e.condition,
        variant: clean(e.variant, 120),
        observedAt,
        isSoldPrice: Boolean(e.isSoldPrice),
        differences: (e.differences ?? []).slice(0, 8),
        notes: clean(e.notes, 500),
      };
    });
    const calc = suggestPrice({
      unitCost: p.unitCost,
      extraCosts: p.extraCosts,
      condition: p.condition as Condition,
      categoryKind: p.categoryKind,
      identificationConfirmed: p.identificationConfirmed,
      identificationConfidence: p.identificationConfidence ? Number(p.identificationConfidence) : null,
      evidence: rows,
      settings: { minProfitMxn: p.minProfitMxn ?? settings.minProfitMxn, evidenceDaysFashion: settings.evidenceDaysFashion, evidenceDaysStable: settings.evidenceDaysStable, ceilingFactors: settings.ceilingFactors as Record<string, number> | null },
      now,
    });
    await tx.resalePriceResearch.updateMany({ where: { organizationId: a.orgId, productId: p.id, status: "COMPLETA" }, data: { status: "VENCIDA" } });
    const research = await tx.resalePriceResearch.create({
      data: {
        organizationId: a.orgId,
        productId: p.id,
        status: calc.confidence === "INSUFICIENTE" ? "INSUFICIENTE" : "COMPLETA",
        identifiedVariant: p.variant,
        identificationConfidence: p.identificationConfidence,
        newPriceReference: calc.newPriceReference,
        marketCeiling: calc.marketCeiling,
        suggestedListPrice: calc.suggestedListPrice,
        suggestedFloorPrice: calc.suggestedFloorPrice,
        confidence: calc.confidence,
        flags: calc.flags,
        researchedAt: now,
        expiresAt: calc.expiresAt,
        createdById: a.userId,
        evidence: { create: rows.map((r) => ({ ...r, organizationId: a.orgId })) },
      },
    });
    await audit(tx, a, "resale.price.research", "ResaleProduct", p.id, { researchId: research.id, confidence: calc.confidence, flags: calc.flags, sources: rows.length });
    return { research, calc };
  });
}

/** Recalcula la sugerencia de la investigación vigente sin escribir (para la pantalla de aprobación). */
export async function currentCalculation(orgId: string, productId: string, now = new Date(), db: Tx = prisma): Promise<{ research: { id: string } | null; calc: PricingResult }> {
  const [p, settings] = await Promise.all([
    db.resaleProduct.findFirst({ where: { id: productId, organizationId: orgId, deletedAt: null } }),
    getResaleSettings(orgId, db),
  ]);
  if (!p) throw new UserError("Producto no encontrado");
  const research = await db.resalePriceResearch.findFirst({ where: { organizationId: orgId, productId, status: { in: ["COMPLETA", "INSUFICIENTE"] } }, orderBy: { researchedAt: "desc" }, include: { evidence: true } });
  const calc = suggestPrice({
    unitCost: p.unitCost,
    extraCosts: p.extraCosts,
    condition: p.condition as Condition,
    categoryKind: p.categoryKind,
    identificationConfirmed: p.identificationConfirmed,
    identificationConfidence: p.identificationConfidence ? Number(p.identificationConfidence) : null,
    evidence: (research?.evidence ?? []).map((e) => ({ ...e, condition: e.condition as Condition })),
    settings: { minProfitMxn: p.minProfitMxn ?? settings.minProfitMxn, evidenceDaysFashion: settings.evidenceDaysFashion, evidenceDaysStable: settings.evidenceDaysStable, ceilingFactors: settings.ceilingFactors as Record<string, number> | null },
    now,
  });
  return { research: research ? { id: research.id } : null, calc };
}

export const SCARCITY_REASONS = {
  AGOTADO_EN_TIENDA: "Agotado en tienda",
  EDICION_LIMITADA: "Edición limitada o descontinuado",
  VARIANTE_DIFICIL: "Color o talla difícil de conseguir",
  OTRO: "Otro motivo",
} as const;
export type Scarcity = { reason: keyof typeof SCARCITY_REASONS; source: string; checkedOn: string; explanation: string };

export type ApprovalInput = {
  listPrice: string;
  floorPrice: string;
  steps?: string[];
  overrideReason?: string | null;
  /** Obligatorio para publicar arriba del precio de nueva: motivo, fuente, fecha y explicación (se audita). */
  scarcity?: Scarcity | null;
  confirmedManual?: boolean;
  /** Piso debajo de costo + gastos + ganancia mínima: solo con confirmación explícita (ronda 8). */
  belowMinProfitConfirmed?: boolean;
  version?: number;
};

/** Valida la evidencia de escasez; texto libre suelto no basta (revisión 11-dic). */
function scarcityNote(s: Scarcity | null | undefined, now: Date): string | null {
  if (!s) return null;
  if (!(s.reason in SCARCITY_REASONS)) throw new UserError("Elige por qué vale más que nuevo");
  const source = clean(s.source, 200);
  if (!source || !validSource(source)) throw new UserError("Escribe dónde lo comprobaste (tienda o enlace)");
  if (!validCheckedOn(s.checkedOn, now)) throw new UserError("La fecha en que lo revisaste debe ser de los últimos 30 días");
  const explanation = clean(s.explanation, 500);
  if (!explanation || !validExplanation(explanation)) throw new UserError("Explica en una frase por qué alguien pagaría más que nuevo");
  return `${SCARCITY_REASONS[s.reason]} · Fuente: ${source} · Revisado: ${s.checkedOn} · ${explanation}`;
}

/** Aprobación humana. Conserva historial: el precio anterior queda con supersededAt y el motivo en auditoría. */
export async function approvePrice(a: Actor, productId: string, input: ApprovalInput, now = new Date()) {
  const listPrice = money(input.listPrice, "precio publicado");
  const floorPrice = money(input.floorPrice, "precio piso");
  if (!listPrice || !floorPrice) throw new UserError("Escribe precio publicado y piso");
  let steps = (input.steps ?? []).map((s) => money(s, "escalón")).filter((s): s is Prisma.Decimal => Boolean(s));
  // Sin escalones capturados se agrega uno intermedio: así una contraoferta nunca salta directo al precio completo.
  if (!steps.length && floorPrice.lte(listPrice)) steps = ladderBetween(listPrice, floorPrice);
  return prisma.$transaction(async (tx) => {
    const source = await lockProduct(tx, a.orgId, productId, input.version);
    if (source.quantityOnHand <= 0) throw new UserError("Este producto ya no tiene piezas. Si te llegaron más, súmalas en «Corregir datos».");
    const { research, calc } = await currentCalculation(a.orgId, productId, now, tx);
    const scarcity = scarcityNote(input.scarcity, now);
    const check = checkApproval({ listPrice, floorPrice, steps, overrideReason: input.overrideReason, scarcityNote: scarcity, confirmedManual: input.confirmedManual, belowMinProfitConfirmed: input.belowMinProfitConfirmed }, calc);
    if (check.blocking.includes("ARRIBA_DEL_PRECIO_NUEVO")) throw new UserError("Estás vendiendo más caro que nuevo. Solo se permite si está agotado o es difícil de conseguir: indica el motivo, dónde y cuándo lo comprobaste.");
    if (check.blocking.includes("PISO_MAYOR_QUE_PUBLICADO")) throw new UserError("El piso no puede ser mayor que el precio publicado");
    if (check.blocking.includes("ESCALERA_INVALIDA")) {
      const out = steps.find((s) => s.gte(listPrice) || s.lte(floorPrice));
      throw new UserError(out
        ? `El precio intermedio ${moneyText(out)} quedó fuera: debe estar entre lo menos que aceptas (${moneyText(floorPrice)}) y el precio publicado (${moneyText(listPrice)}). Cámbialo o bórralo.`
        : "Los escalones deben ir de mayor a menor, entre el publicado y el piso");
    }
    if (check.blocking.includes("PISO_SIN_GANANCIA_MINIMA") && calc.profitableFloor) {
      throw new UserError(`Lo menos que aceptas (${moneyText(floorPrice)}) queda debajo de tu costo + gastos + ganancia mínima (${moneyText(calc.profitableFloor)}). Confírmalo si de verdad lo bajas.`);
    }
    if (!check.ok) throw new UserError(check.manual ? "No hay precio verificado: confirma que este precio es tuyo" : "Confirma que revisaste la sugerencia");
    // El motivo es opcional: si rompe una regla y no hay motivo, el historial dice que fue decisión de la vendedora.
    const brokeRule = check.overridable.some((r) => r !== "SIN_EVIDENCIA" && r !== "EVIDENCIA_VENCIDA");
    const reason = [clean(input.overrideReason, 500), scarcity && `Más caro que nuevo — ${scarcity}`].filter(Boolean).join(" · ") || (brokeRule ? "Decisión de la vendedora" : null);
    const cost = source.unitCost?.plus(source.extraCosts);
    const prev = await currentPrice(tx, a.orgId, productId);
    if (prev) await tx.resaleApprovedPrice.update({ where: { id: prev.id }, data: { supersededAt: now, validUntil: now } });
    const price = await tx.resaleApprovedPrice.create({
      data: {
        organizationId: a.orgId,
        productId,
        listPrice,
        floorPrice,
        negotiationSteps: steps.map((s) => s.toString()),
        validFrom: now,
        approvedById: a.userId,
        approvedAt: now,
        researchId: research?.id ?? null,
        isManual: check.manual,
        overrideReason: reason,
        brokenRules: check.overridable,
      },
    });
    await audit(tx, a, prev ? "resale.price.change" : "resale.price.approve", "ResaleProduct", productId, {
      priceId: price.id,
      previous: prev ? { list: prev.listPrice.toString(), floor: prev.floorPrice.toString() } : null,
      list: listPrice.toString(),
      floor: floorPrice.toString(),
      profitAtList: cost ? listPrice.minus(cost).toString() : null,
      profitAtFloor: cost ? floorPrice.minus(cost).toString() : null,
      reason: reason ?? (prev ? "Cambio de precio aprobado" : "Precio inicial aprobado"),
      manual: check.manual,
      brokenRules: check.overridable,
      scarcity: input.scarcity && scarcity ? { reason: input.scarcity.reason, source: clean(input.scarcity.source, 200), checkedOn: input.scarcity.checkedOn, newPriceReference: calc.newPriceReference?.toString() ?? null } : null,
    });
    // Precio publicado en Marketplace distinto → tarea para corregirlo a mano.
    const listings = await tx.resaleChannelListing.findMany({ where: { organizationId: a.orgId, productId, status: "ACTIVA", publishedPrice: { not: null } } });
    for (const l of listings) {
      if (l.publishedPrice && !l.publishedPrice.eq(listPrice)) {
        await tx.resaleChannelListing.update({ where: { id: l.id }, data: { needsManualUpdate: true } });
      }
    }
    const status = deriveStatus(source, true);
    const product = await tx.resaleProduct.update({ where: { id: productId }, data: { status } });
    return { price, product };
  });
}

// ───────────────────────────── Apartados ─────────────────────────────

const IDEMPOTENCY = /^[A-Za-z0-9_-]{8,80}$/;

export type ReserveInput = {
  productId: string;
  version?: number;
  inquiryVersion?: number;
  quantity?: number;
  contactName?: string | null;
  inquiryId?: string | null;
  leadId?: string | null;
  agreedPrice?: string | null;
  /** Anticipo que dejó (opcional). */
  deposit?: string | null;
  /** Apartar debajo del piso solo con confirmación explícita (ronda 5). */
  belowFloorConfirmed?: boolean;
  hours?: number;
  idempotencyKey: string;
  createdByType?: "USUARIO" | "AGENTE";
};

const moneyText = (d: Prisma.Decimal) => fmtMoney(d.toNumber());

async function saveAgreedOfferPrice(tx: Tx, a: Actor, productId: string, inquiryId: string, agreedPrice: Prisma.Decimal) {
  const offer = await tx.resaleOffer.findFirst({
    where: { organizationId: a.orgId, productId, inquiryId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  if (offer) await tx.resaleOffer.update({ where: { id: offer.id }, data: { agreedPrice } });
}

export async function reserveProduct(a: Actor, input: ReserveInput, now = new Date()) {
  if (!IDEMPOTENCY.test(input.idempotencyKey)) throw new UserError("Solicitud inválida");
  const qty = Math.trunc(input.quantity ?? 1);
  if (qty < 1 || qty > 999) throw new UserError("Revisa la cantidad");
  const settings = await getResaleSettings(a.orgId);
  const hours = input.hours ?? settings.reservationHours;
  if (hours < 1 || hours > 168) throw new UserError("El apartado debe durar entre 1 y 168 horas");
  const requestedPrice = money(input.agreedPrice, "precio acordado");
  const deposit = money(input.deposit, "anticipo");
  const existing = await prisma.resaleReservation.findUnique({ where: { organizationId_idempotencyKey: { organizationId: a.orgId, idempotencyKey: input.idempotencyKey } } });
  if (existing) return { reservation: existing, duplicate: true };
  try {
    const r = await prisma.$transaction(async (tx) => {
      const retry = await tx.resaleReservation.findUnique({ where: { organizationId_idempotencyKey: { organizationId: a.orgId, idempotencyKey: input.idempotencyKey } } });
      if (retry) return { reservation: retry, duplicate: true as const };
      await lockProduct(tx, a.orgId, input.productId, input.version);
      const price = await currentPrice(tx, a.orgId, input.productId);
      if (!price) throw new UserError("Este producto todavía no tiene precio aprobado");
      const agreedPrice = requestedPrice ?? price.listPrice;
      if (agreedPrice.lte(0)) throw new UserError("Escribe el precio acordado");
      if (deposit?.gt(agreedPrice.mul(qty))) throw new UserError("El anticipo no puede ser mayor que el precio acordado");
      if (agreedPrice.lt(price.floorPrice) && !input.belowFloorConfirmed) throw new UserError("El precio acordado está debajo de tu piso. Confírmalo si de verdad lo apartas así.");
      const updated = await tx.$executeRaw`
        UPDATE "ResaleProduct" SET "quantityReserved" = "quantityReserved" + ${qty}, "updatedAt" = NOW()
        WHERE id = ${input.productId} AND "organizationId" = ${a.orgId} AND "deletedAt" IS NULL
          AND status = 'DISPONIBLE' AND "quantityOnHand" - "quantityReserved" >= ${qty}`;
      if (updated !== 1) throw new UserError("Ya no hay piezas disponibles para apartar");
      let inquiryLead: string | null = null;
      let contactName = clean(input.contactName, 120);
      if (input.inquiryId) {
        const inq = await lockInquiry(tx, a.orgId, input.productId, input.inquiryId, input.inquiryVersion);
        if (input.inquiryVersion !== undefined && inq.status !== "INTERESADO" && inq.status !== "OFERTO") {
          throw new UserError("Revisa el estado de esta persona antes de apartar");
        }
        inquiryLead = inq.leadId;
        contactName = inq.contactName ?? contactName;
        await saveAgreedOfferPrice(tx, a, input.productId, inq.id, agreedPrice);
        await tx.resaleInquiry.update({ where: { id: inq.id }, data: { status: "APARTADO", lastActivityAt: now } });
      }
      const leadId = input.leadId ?? inquiryLead;
      if (input.leadId && !(await tx.lead.findFirst({ where: { id: input.leadId, organizationId: a.orgId }, select: { id: true } }))) throw new UserError("Cliente no encontrado");
      const reservation = await tx.resaleReservation.create({
        data: {
          organizationId: a.orgId,
          productId: input.productId,
          inquiryId: input.inquiryId ?? null,
          leadId: leadId ?? null,
          contactName,
          quantity: qty,
          agreedPrice,
          depositMxn: deposit,
          expiresAt: new Date(now.getTime() + hours * 3_600_000),
          idempotencyKey: input.idempotencyKey,
          createdByType: input.createdByType ?? "USUARIO",
          createdById: a.userId,
        },
      });
      await tx.resaleMovement.create({ data: { organizationId: a.orgId, productId: input.productId, type: "APARTADO", reservedDelta: qty, refType: "ResaleReservation", refId: reservation.id, actorId: a.userId } });
      await audit(tx, a, "resale.reservation.create", "ResaleReservation", reservation.id, { productId: input.productId, quantity: qty, expiresAt: reservation.expiresAt.toISOString(), agreedPrice: agreedPrice.toString(), deposit: deposit?.toString() ?? null, belowFloor: agreedPrice.lt(price.floorPrice) });
      const product = await refreshStatus(tx, a.orgId, input.productId);
      return { reservation, duplicate: false as const, productTitle: product.title };
    });
    if (r.duplicate) return r;
    // CRM: nota, tarea «cobrar y entregar» en la ficha del contacto y etapa «Propuesta» (si está ligado a un contacto).
    const until = fmtDateTime(r.reservation.expiresAt, "es");
    // El historial dice en cuánto y con cuánto anticipo (nunca costo, piso ni ganancia).
    const priceText = r.reservation.agreedPrice ? ` en ${moneyText(r.reservation.agreedPrice)}` : "";
    const depositText = r.reservation.depositMxn && r.reservation.depositMxn.gt(0) ? `, anticipo ${moneyText(r.reservation.depositMxn)}` : ", sin anticipo";
    await addResaleNote(a.orgId, r.reservation.leadId, a.userId, endSentence(`Reventa: apartó «${r.productTitle}»${priceText}${depositText}, hasta el ${until}`));
    let reservation = r.reservation;
    if (r.reservation.leadId) {
      const inq = r.reservation.inquiryId ? await prisma.resaleInquiry.findFirst({ where: { id: r.reservation.inquiryId }, select: { opportunityId: true } }) : null;
      const taskId = await createLeadTask(a.orgId, a.userId, { leadId: r.reservation.leadId, opportunityId: inq?.opportunityId ?? null, title: `Reventa: cobrar y entregar «${r.productTitle}» a ${r.reservation.contactName ?? "cliente"}`, description: endSentence(`Apartado${priceText}${depositText}. Se libera solo el ${until}`), dueAt: r.reservation.expiresAt });
      if (taskId) reservation = await prisma.resaleReservation.update({ where: { id: r.reservation.id }, data: { taskId } });
    }
    if (r.reservation.inquiryId) await syncInquiryToCrm(a.orgId, a.userId, r.reservation.inquiryId, "APARTADO");
    return { reservation, duplicate: false };
  } catch (e) {
    if ((e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") || e instanceof UserError || e instanceof ResaleRevisionConflict) {
      const again = await prisma.resaleReservation.findUnique({ where: { organizationId_idempotencyKey: { organizationId: a.orgId, idempotencyKey: input.idempotencyKey } } });
      if (again) return { reservation: again, duplicate: true };
    }
    throw e;
  }
}

async function releaseInTx(tx: Tx, a: Actor, reservationId: string, status: "LIBERADO" | "VENCIDO", reason: string, now: Date, version?: number) {
  const ref = await tx.resaleReservation.findFirst({ where: { id: reservationId, organizationId: a.orgId }, select: { productId: true } });
  if (!ref) return false;
  await lockProduct(tx, a.orgId, ref.productId, version);
  const claimed = await tx.resaleReservation.updateMany({ where: { id: reservationId, organizationId: a.orgId, status: "ACTIVO" }, data: { status, releasedAt: now, releaseReason: reason } });
  if (claimed.count !== 1) return false;
  const r = await tx.resaleReservation.findFirstOrThrow({ where: { id: reservationId } });
  await tx.$executeRaw`UPDATE "ResaleProduct" SET "quantityReserved" = "quantityReserved" - ${r.quantity}, "updatedAt" = NOW() WHERE id = ${r.productId} AND "organizationId" = ${a.orgId}`;
  await tx.resaleMovement.create({ data: { organizationId: a.orgId, productId: r.productId, type: "LIBERACION", reservedDelta: -r.quantity, refType: "ResaleReservation", refId: r.id, actorId: a.userId, note: reason } });
  // Liberar regresa al interesado a donde estaba: si ya había ofrecido, «ofreció»; si no, «interesado».
  let phase: "INTERESADO" | "OFERTO" = "INTERESADO";
  if (r.inquiryId) {
    phase = (await tx.resaleOffer.count({ where: { organizationId: a.orgId, inquiryId: r.inquiryId } })) > 0 ? "OFERTO" : "INTERESADO";
    await tx.resaleInquiry.updateMany({ where: { id: r.inquiryId, organizationId: a.orgId, status: "APARTADO" }, data: { status: phase, lastActivityAt: now } });
  }
  await audit(tx, a, status === "VENCIDO" ? "resale.reservation.expire" : "resale.reservation.release", "ResaleReservation", r.id, { productId: r.productId, quantity: r.quantity, reason });
  const product = await refreshStatus(tx, a.orgId, r.productId);
  return { ...r, productTitle: product.title, phase };
}

/** Después de liberar o vencer: tarea cerrada, nota en el contacto y oportunidad de regreso a «interesado». */
async function afterRelease(a: Actor, r: { leadId: string | null; inquiryId: string | null; taskId: string | null; productTitle: string; phase: "INTERESADO" | "OFERTO" }, why: string) {
  await completeTasks(a.orgId, [r.taskId], a.userId);
  await addResaleNote(a.orgId, r.leadId, a.userId, `Reventa: se liberó el apartado de «${r.productTitle}» (${why}).`);
  if (r.inquiryId) await syncInquiryToCrm(a.orgId, a.userId, r.inquiryId, r.phase);
}

export async function releaseReservation(a: Actor, reservationId: string, reason: string, now = new Date(), version?: number) {
  const why = clean(reason, 200) ?? RELEASED_BY_HAND;
  const r = await prisma.$transaction((tx) => releaseInTx(tx, a, reservationId, "LIBERADO", why, now, version));
  if (!r) throw new UserError("Ese apartado ya no está activo");
  await afterRelease(a, r, why.toLowerCase());
}

/** Libera apartados vencidos (cron del reloj y, de forma perezosa, al abrir la pantalla). */
export async function expireReservations(now = new Date(), opts: { organizationId?: string } = {}) {
  const due = await prisma.resaleReservation.findMany({
    where: { status: "ACTIVO", expiresAt: { lte: now }, ...(opts.organizationId ? { organizationId: opts.organizationId } : {}) },
    select: { id: true, organizationId: true },
    take: 200,
  });
  let expired = 0;
  for (const r of due) {
    const actor = { orgId: r.organizationId, userId: null };
    const done = await prisma.$transaction((tx) => releaseInTx(tx, actor, r.id, "VENCIDO", "Venció el tiempo de apartado", now));
    if (done) {
      expired++;
      await afterRelease(actor, done, "venció el tiempo sin que viniera");
    }
  }
  return { expired };
}

// ───────────────────────────── Ventas ─────────────────────────────

export type SaleInput = {
  productId: string;
  version?: number;
  inquiryVersion?: number;
  quantity?: number;
  unitPrice: string;
  channel: ResaleChannel;
  paymentMethod: ResalePaymentMethod;
  /** Solo la usuaria marca PAGADO; una captura de pago nunca lo hace sola (spec §11 criterio 10). */
  paymentStatus?: ResalePaymentStatus;
  reservationId?: string | null;
  inquiryId?: string | null;
  leadId?: string | null;
  belowFloorConfirmed?: boolean;
  /** Vender por debajo de lo que costó exige confirmar la pérdida explícitamente (revisión 11-dic). */
  lossConfirmed?: boolean;
  idempotencyKey: string;
};

export async function recordSale(a: Actor, input: SaleInput, now = new Date()) {
  if (!IDEMPOTENCY.test(input.idempotencyKey)) throw new UserError("Solicitud inválida");
  const qty = Math.trunc(input.quantity ?? 1);
  if (qty < 1 || qty > 999) throw new UserError("Revisa la cantidad");
  const unitPrice = money(input.unitPrice, "precio de venta");
  if (!unitPrice || unitPrice.lte(0)) throw new UserError("Escribe en cuánto se vendió");
  const existing = await prisma.resaleSale.findUnique({ where: { organizationId_idempotencyKey: { organizationId: a.orgId, idempotencyKey: input.idempotencyKey } }, include: { items: true } });
  if (existing) return { sale: existing, duplicate: true, marketplaceTaskId: null as string | null };
  try {
    const r = await prisma.$transaction(async (tx) => {
      const retry = await tx.resaleSale.findUnique({ where: { organizationId_idempotencyKey: { organizationId: a.orgId, idempotencyKey: input.idempotencyKey } }, include: { items: true } });
      if (retry) return { sale: retry, duplicate: true as const, marketplaceTaskId: null };
      const p = await lockProduct(tx, a.orgId, input.productId, input.version);
      if (p.unitCost === null) throw new UserError("Captura el costo antes de vender para calcular la ganancia");
      const price = await currentPrice(tx, a.orgId, p.id);
      // Sin precio aprobado no se vende (igual que no se aparta): primero se decide el precio.
      if (!price) throw new UserError("Primero aprueba el precio de este producto");
      const unitTotalCost = p.unitCost.plus(p.extraCosts);
      if (unitPrice.lt(unitTotalCost) && !input.lossConfirmed) throw new UserError(`Con ese precio pierdes $${unitTotalCost.minus(unitPrice).toNumber().toLocaleString("es-MX")} por pieza. Confírmalo si de verdad lo vendiste así.`);
      if (unitPrice.lt(price.floorPrice) && !input.belowFloorConfirmed) throw new UserError("Ese precio está debajo de tu piso. Confírmalo si de verdad lo vendiste así.");

      let reservation: { id: string; quantity: number; inquiryId: string | null; leadId: string | null } | null = null;
      if (input.reservationId) {
        const claimed = await tx.resaleReservation.updateMany({ where: { id: input.reservationId, organizationId: a.orgId, productId: p.id, status: "ACTIVO", expiresAt: { gt: now } }, data: { status: "CONVERTIDO", releasedAt: now, releaseReason: "Venta" } });
        if (claimed.count !== 1) throw new UserError("Ese apartado ya no está activo");
        reservation = await tx.resaleReservation.findFirstOrThrow({ where: { id: input.reservationId }, select: { id: true, quantity: true, inquiryId: true, leadId: true } });
        if (reservation.quantity !== qty) throw new UserError("La cantidad no coincide con el apartado");
        const n = await tx.$executeRaw`
          UPDATE "ResaleProduct" SET "quantityOnHand" = "quantityOnHand" - ${qty}, "quantityReserved" = "quantityReserved" - ${qty}, "updatedAt" = NOW()
          WHERE id = ${p.id} AND "organizationId" = ${a.orgId} AND "quantityReserved" >= ${qty} AND "quantityOnHand" >= ${qty}`;
        if (n !== 1) throw new UserError("No se pudo convertir el apartado");
      } else {
        // Venta directa: solo de lo disponible (no se vende lo apartado a otra persona).
        const n = await tx.$executeRaw`
          UPDATE "ResaleProduct" SET "quantityOnHand" = "quantityOnHand" - ${qty}, "updatedAt" = NOW()
          WHERE id = ${p.id} AND "organizationId" = ${a.orgId} AND "deletedAt" IS NULL
            AND status NOT IN ('MERMA') AND "quantityOnHand" - "quantityReserved" >= ${qty}`;
        if (n !== 1) throw new UserError("Ya no hay piezas disponibles de este producto");
      }

      const folio = `V-${String(await nextCounter(tx, a.orgId, "sale")).padStart(4, "0")}`;
      const unitCost = p.unitCost;
      const lineProfit = profitAt(unitPrice, unitCost, p.extraCosts).times(qty);
      const total = unitPrice.times(qty);
      const costTotal = unitCost.plus(p.extraCosts).times(qty);
      const inquiryId = reservation ? reservation.inquiryId : input.inquiryId ?? null;
      const inquiry = inquiryId ? await lockInquiry(tx, a.orgId, p.id, inquiryId, reservation ? undefined : input.inquiryVersion) : null;
      if (inquiry && input.inquiryVersion !== undefined && !reservation && inquiry.status !== "INTERESADO" && inquiry.status !== "OFERTO") {
        throw new UserError("Revisa el estado de esta persona antes de vender");
      }
      if (inquiry) await saveAgreedOfferPrice(tx, a, p.id, inquiry.id, unitPrice);
      const leadId = reservation?.leadId ?? inquiry?.leadId ?? input.leadId ?? null;
      if (leadId && !(await tx.lead.findFirst({ where: { id: leadId, organizationId: a.orgId }, select: { id: true } }))) throw new UserError("Cliente no encontrado");
      const sale = await tx.resaleSale.create({
        data: {
          organizationId: a.orgId,
          folio,
          channel: input.channel,
          leadId,
          inquiryId,
          reservationId: reservation?.id ?? null,
          sellerUserId: a.userId,
          paymentMethod: input.paymentMethod,
          paymentStatus: input.paymentStatus ?? "PENDIENTE",
          subtotal: total,
          total,
          costTotal,
          grossProfit: lineProfit,
          soldAt: now,
          idempotencyKey: input.idempotencyKey,
          items: { create: [{ organizationId: a.orgId, productId: p.id, quantity: qty, unitPrice, unitCost, extraCosts: p.extraCosts, lineProfit }] },
        },
        include: { items: true },
      });
      await tx.resaleMovement.create({
        data: { organizationId: a.orgId, productId: p.id, type: "VENTA", onHandDelta: -qty, reservedDelta: reservation ? -qty : 0, refType: "ResaleSale", refId: sale.id, actorId: a.userId },
      });
      if (inquiryId) await tx.resaleInquiry.updateMany({ where: { id: inquiryId, organizationId: a.orgId }, data: { status: "VENDIDO", lastActivityAt: now } });
      await audit(tx, a, "resale.sale.create", "ResaleSale", sale.id, {
        folio, productId: p.id, quantity: qty, channel: input.channel, paymentStatus: sale.paymentStatus, belowFloor: unitPrice.lt(price.floorPrice), loss: unitPrice.lt(unitTotalCost), fromReservation: reservation?.id ?? null,
      });
      const product = await refreshStatus(tx, a.orgId, p.id);
      const marketplaceTaskId = await flagChannelsAfterStockChange(tx, a, product, now);
      return { sale, duplicate: false as const, marketplaceTaskId, productTitle: product.title };
    });
    if (r.duplicate) return r;
    // CRM: la compra queda en el historial del cliente (precio de venta, nunca costo ni ganancia), la oportunidad
    // pasa a «Ganado», se cierra la tarea del apartado y las ofertas pendientes del producto quedan atendidas.
    await addResaleNote(a.orgId, r.sale.leadId, a.userId, `Reventa: compró «${r.productTitle}» en $${r.sale.total.toNumber().toLocaleString("es-MX")} (venta ${r.sale.folio}).`);
    if (r.sale.reservationId) {
      const res = await prisma.resaleReservation.findFirst({ where: { id: r.sale.reservationId }, select: { taskId: true } });
      await completeTasks(a.orgId, [res?.taskId], a.userId);
    }
    if (r.sale.inquiryId) {
      await resolveEscalatedOffers(a.orgId, a.userId, { inquiryId: r.sale.inquiryId }, "EXPIRADA");
      await syncInquiryToCrm(a.orgId, a.userId, r.sale.inquiryId, "VENDIDO", { amount: r.sale.total.toNumber() });
    }
    await closeOthersIfSoldOut(a, input.productId, r.sale.id, r.sale.inquiryId, r.productTitle);
    return { sale: r.sale, duplicate: false, marketplaceTaskId: r.marketplaceTaskId };
  } catch (e) {
    // Doble toque simultáneo: el segundo intento puede chocar con la llave o con el stock que el primero ya usó.
    // Si la venta con esta llave existe, es la misma venta (nunca un error ni una segunda venta).
    if ((e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") || e instanceof UserError || e instanceof ResaleRevisionConflict) {
      const again = await prisma.resaleSale.findUnique({ where: { organizationId_idempotencyKey: { organizationId: a.orgId, idempotencyKey: input.idempotencyKey } }, include: { items: true } });
      if (again) return { sale: again, duplicate: true, marketplaceTaskId: null };
    }
    throw e;
  }
}

/**
 * Cuando ya no quedan piezas disponibles, las publicaciones de Marketplace (que no tienen API) necesitan que la
 * usuaria las marque a mano: se crea UNA tarea abierta por publicación con el enlace.
 */
async function flagChannelsAfterStockChange(tx: Tx, a: Actor, product: { id: string; title: string; sku: string; quantityOnHand: number; quantityReserved: number }, now: Date): Promise<string | null> {
  const available = product.quantityOnHand - product.quantityReserved;
  if (available > 0) return null;
  const listings = await tx.resaleChannelListing.findMany({ where: { organizationId: a.orgId, productId: product.id, status: { in: ["ACTIVA", "DESCONOCIDA"] } } });
  if (!listings.length) return null;
  await tx.resaleChannelListing.updateMany({ where: { id: { in: listings.map((l) => l.id) } }, data: { needsManualUpdate: true } });
  const fb = listings.filter((l) => l.channel === "FACEBOOK_MARKETPLACE");
  if (!fb.length) return null;
  const title = `Marca vendida en Marketplace: ${product.title}`.slice(0, 200);
  const open = await tx.task.findFirst({ where: { organizationId: a.orgId, title, status: "OPEN" }, select: { id: true } });
  if (open) return open.id;
  const urls = fb.map((l) => l.externalUrl).filter(Boolean).join("\n");
  const task = await tx.task.create({
    data: {
      organizationId: a.orgId,
      title,
      description: `${product.sku} se vendió o quedó apartado. Ábrelo en Marketplace y márcalo como vendido o pausado para que nadie más pregunte.${urls ? `\n\n${urls}` : ""}`,
      type: "OTHER",
      priority: "HIGH",
      dueAt: new Date(now.getTime() + 2 * 3_600_000),
      assigneeId: a.userId,
      createdById: a.userId,
    },
  });
  await audit(tx, a, "resale.marketplace.task", "Task", task.id, { productId: product.id });
  return task.id;
}

export async function markSalePaid(a: Actor, saleId: string, version?: number) {
  return prisma.$transaction(async (tx) => {
    await lockSale(tx, a.orgId, saleId, version);
    const n = await tx.resaleSale.updateMany({ where: { id: saleId, organizationId: a.orgId, status: "CONFIRMADA", paymentStatus: "PENDIENTE" }, data: { paymentStatus: "PAGADO" } });
    if (n.count !== 1) throw new UserError("La venta no está pendiente de pago");
    await audit(tx, a, "resale.sale.paid", "ResaleSale", saleId);
  });
}

export async function cancelSale(a: Actor, saleId: string, reason: string, now = new Date(), version?: number) {
  const why = clean(reason, 300);
  if (!why) throw new UserError("Escribe por qué se cancela la venta");
  await prisma.$transaction(async (tx) => {
    await lockSale(tx, a.orgId, saleId, version);
    const n = await tx.resaleSale.updateMany({ where: { id: saleId, organizationId: a.orgId, status: "CONFIRMADA" }, data: { status: "CANCELADA", cancelledAt: now, cancelReason: why } });
    if (n.count !== 1) throw new UserError("Esa venta ya estaba cancelada");
    const items = await tx.resaleSaleItem.findMany({ where: { saleId, organizationId: a.orgId } });
    for (const it of items) {
      await tx.$executeRaw`UPDATE "ResaleProduct" SET "quantityOnHand" = "quantityOnHand" + ${it.quantity}, "updatedAt" = NOW() WHERE id = ${it.productId} AND "organizationId" = ${a.orgId}`;
      await tx.resaleMovement.create({ data: { organizationId: a.orgId, productId: it.productId, type: "CANCELACION_VENTA", onHandDelta: it.quantity, refType: "ResaleSale", refId: saleId, actorId: a.userId, note: why } });
      await refreshStatus(tx, a.orgId, it.productId);
    }
    await audit(tx, a, "resale.sale.cancel", "ResaleSale", saleId, { reason: why });
  });
  // Deshacer restaura lo de antes: interesado activo, oportunidad abierta, nota en el contacto y sin aviso de
  // Marketplace pendiente si la pieza vuelve a estar disponible.
  const sale = await prisma.resaleSale.findFirstOrThrow({ where: { id: saleId }, include: { items: { include: { product: { select: { id: true, title: true, quantityOnHand: true, quantityReserved: true } } } } } });
  if (sale.inquiryId) await reopenInquiry(a, sale.inquiryId, sale.total.toNumber(), now);
  const title = sale.items[0]?.product.title ?? "producto";
  await reopenOthers(a, sale.id, title, now);
  // La tarea «cobrar y entregar» del apartado que se convirtió en esta venta queda cerrada con la explicación.
  if (sale.reservationId) {
    const res = await prisma.resaleReservation.findFirst({ where: { id: sale.reservationId, organizationId: a.orgId }, select: { taskId: true } });
    if (res?.taskId) {
      const task = await prisma.task.findFirst({ where: { id: res.taskId, organizationId: a.orgId }, select: { description: true } });
      await prisma.task.updateMany({ where: { id: res.taskId, organizationId: a.orgId }, data: { status: "CANCELLED", description: `${task?.description ? `${task.description}\n` : ""}Se deshizo la venta ${sale.folio} (${why}): el apartado ya no está activo.`.slice(0, 2000) } });
    }
  }
  await addResaleNote(a.orgId, sale.leadId, a.userId, `Reventa: se deshizo la venta ${sale.folio} (${why}).`);
  for (const it of sale.items) {
    if (it.product.quantityOnHand - it.product.quantityReserved <= 0) continue;
    const flagged = await prisma.resaleChannelListing.findMany({ where: { organizationId: a.orgId, productId: it.product.id, needsManualUpdate: true, status: { in: ["ACTIVA", "DESCONOCIDA"] } }, select: { id: true } });
    if (flagged.length) {
      await prisma.resaleChannelListing.updateMany({ where: { id: { in: flagged.map((l) => l.id) } }, data: { needsManualUpdate: false } });
      await prisma.task.updateMany({ where: { organizationId: a.orgId, status: "OPEN", title: `Marca vendida en Marketplace: ${it.product.title}`.slice(0, 200) }, data: { status: "CANCELLED" } });
    }
    // Si ya la había marcado vendida en Facebook, ahora hay que reactivarla allá: aviso y tarea.
    const soldListings = await prisma.resaleChannelListing.findMany({ where: { organizationId: a.orgId, productId: it.product.id, status: "VENDIDA" }, select: { id: true, channel: true, externalUrl: true } });
    if (soldListings.length) {
      await prisma.resaleChannelListing.updateMany({ where: { id: { in: soldListings.map((l) => l.id) } }, data: { needsManualUpdate: true } });
      const title = `Reactiva en Marketplace: ${it.product.title}`.slice(0, 200);
      const open = await prisma.task.findFirst({ where: { organizationId: a.orgId, title, status: "OPEN" }, select: { id: true } });
      if (!open && soldListings.some((l) => l.channel === "FACEBOOK_MARKETPLACE")) {
        const urls = soldListings.map((l) => l.externalUrl).filter(Boolean).join("\n");
        await prisma.task.create({ data: { organizationId: a.orgId, title, description: `Se deshizo la venta ${sale.folio} y la pieza volvió a tu inventario. En Facebook vuelve a ponerla como disponible.${urls ? `\n\n${urls}` : ""}`, type: "OTHER", priority: "HIGH", dueAt: new Date(now.getTime() + 2 * 3_600_000), assigneeId: a.userId, createdById: a.userId } });
      }
    }
  }
  return sale;
}

const OPEN_INQUIRY: ("INTERESADO" | "OFERTO")[] = ["INTERESADO", "OFERTO"];

/**
 * Si la venta dejó el producto sin piezas, los demás interesados se cierran («se vendió a otra persona»): sus
 * ofertas quedan atendidas y su oportunidad pasa a «Perdido». Se guarda quiénes fueron para reabrirlos si se
 * deshace la venta.
 */
async function closeOthersIfSoldOut(a: Actor, productId: string, saleId: string, buyerInquiryId: string | null, title: string, why = "se vendió a otra persona") {
  const prod = await prisma.resaleProduct.findFirst({ where: { id: productId, organizationId: a.orgId }, select: { quantityOnHand: true } });
  if (!prod || prod.quantityOnHand > 0) return;
  const others = await prisma.resaleInquiry.findMany({ where: { organizationId: a.orgId, productId, status: { in: OPEN_INQUIRY }, ...(buyerInquiryId ? { id: { not: buyerInquiryId } } : {}) }, select: { id: true, leadId: true } });
  await resolveEscalatedOffers(a.orgId, a.userId, { productId }, "EXPIRADA");
  if (!others.length) return;
  await prisma.resaleInquiry.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { status: "NO_COMPRO", lastActivityAt: new Date() } });
  for (const o of others) {
    await addResaleNote(a.orgId, o.leadId, a.userId, `Reventa: «${title}» ${why}.`);
    await syncInquiryToCrm(a.orgId, a.userId, o.id, "NO_COMPRO");
  }
  await prisma.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.inquiry.auto_close", resource: "ResaleSale", resourceId: saleId, metadata: { saleId, inquiryIds: others.map((o) => o.id) } } });
}

/** Deshacer la venta reabre a los interesados que se cerraron porque se vendió a otra persona. */
async function reopenOthers(a: Actor, saleId: string, title: string, now: Date) {
  const log = await prisma.auditLog.findFirst({ where: { organizationId: a.orgId, action: "resale.inquiry.auto_close", resourceId: saleId }, orderBy: { createdAt: "desc" }, select: { metadata: true } });
  const ids = ((log?.metadata as { inquiryIds?: string[] } | null)?.inquiryIds ?? []).filter((x) => typeof x === "string");
  for (const id of ids) {
    const inq = await prisma.resaleInquiry.findFirst({ where: { id, organizationId: a.orgId, status: "NO_COMPRO" }, select: { id: true, leadId: true } });
    if (!inq) continue;
    const hadOffer = (await prisma.resaleOffer.count({ where: { organizationId: a.orgId, inquiryId: id } })) > 0;
    await prisma.resaleInquiry.update({ where: { id }, data: { status: hadOffer ? "OFERTO" : "INTERESADO", lastActivityAt: now } });
    await addResaleNote(a.orgId, inq.leadId, a.userId, `Reventa: «${title}» volvió a estar disponible.`);
    await syncInquiryToCrm(a.orgId, a.userId, id, hadOffer ? "OFERTO" : "INTERESADO");
  }
}

/** Al deshacer una venta, el interesado vuelve a estar activo y su oportunidad se reabre. */
async function reopenInquiry(a: Actor, inquiryId: string, amount: number, now: Date) {
  const hadOffer = await prisma.resaleOffer.count({ where: { organizationId: a.orgId, inquiryId } });
  await prisma.resaleInquiry.updateMany({ where: { id: inquiryId, organizationId: a.orgId, status: "VENDIDO" }, data: { status: hadOffer ? "OFERTO" : "INTERESADO", lastActivityAt: now } });
  // Regresa a donde estaba antes del apartado: ofreció → «Calificado»; solo preguntó → «Contactado». El apartado
  // ya se usó en la venta, así que no vuelve a «Propuesta».
  await syncInquiryToCrm(a.orgId, a.userId, inquiryId, hadOffer ? "OFERTO" : "INTERESADO", { amount });
}

/** Producto dañado o perdido: baja de existencia con motivo. */
export async function recordShrinkage(a: Actor, productId: string, quantity: number, reason: string, version?: number) {
  const qty = Math.trunc(quantity);
  const why = clean(reason, 300);
  if (qty < 1 || !why) throw new UserError("Escribe cantidad y motivo");
  const product = await prisma.$transaction(async (tx) => {
    await lockProduct(tx, a.orgId, productId, version);
    const n = await tx.$executeRaw`UPDATE "ResaleProduct" SET "quantityOnHand" = "quantityOnHand" - ${qty}, "updatedAt" = NOW() WHERE id = ${productId} AND "organizationId" = ${a.orgId} AND "quantityOnHand" - "quantityReserved" >= ${qty}`;
    if (n !== 1) throw new UserError("No hay suficientes piezas libres");
    const costs = await tx.resaleProduct.findUniqueOrThrow({ where: { id: productId }, select: { unitCost: true, extraCosts: true } });
    const lossAmount = (costs.unitCost ?? dec(0)).plus(costs.extraCosts).times(qty);
    const mv = await tx.resaleMovement.create({ data: { organizationId: a.orgId, productId, type: "MERMA", onHandDelta: -qty, lossAmount, actorId: a.userId, note: why } });
    await audit(tx, a, "resale.product.shrinkage", "ResaleProduct", productId, { quantity: qty, reason: why, movementId: mv.id });
    // Ronda 9: si se perdió o dañó la última pieza, el producto dice «Perdido / dañado», no «Vendido».
    await tx.resaleProduct.updateMany({ where: { id: productId, organizationId: a.orgId, quantityOnHand: { lte: 0 } }, data: { status: "MERMA" } });
    const product = await refreshStatus(tx, a.orgId, productId);
    await flagChannelsAfterStockChange(tx, a, product, new Date());
    return { ...product, movementId: mv.id };
  });
  // Cierre: si ya no quedan piezas, las interesadas abiertas pasan a «no compró» con el motivo.
  await closeOthersIfSoldOut(a, productId, product.movementId, null, product.title, "se perdió o dañó y ya no está disponible");
  return product;
}

/**
 * Ronda 13: «Se dañó / perdió» registrado por error → se deshace la última merma: la pieza regresa, queda un
 * movimiento de ajuste ligado y auditoría, y se reabren las interesadas que se cerraron por esa merma.
 */
export async function undoShrinkage(a: Actor, productId: string, version?: number) {
  const r = await prisma.$transaction(async (tx) => {
    const p = await lockProduct(tx, a.orgId, productId, version);
    const undone = await tx.resaleMovement.findMany({ where: { organizationId: a.orgId, productId, refType: "MERMA_DESHECHA" }, select: { refId: true } });
    const last = await tx.resaleMovement.findFirst({ where: { organizationId: a.orgId, productId, type: "MERMA", id: { notIn: undone.map((u) => u.refId).filter((x): x is string => Boolean(x)) } }, orderBy: { createdAt: "desc" } });
    if (!last) throw new UserError("No hay piezas dañadas o perdidas que deshacer");
    const qty = Math.abs(last.onHandDelta);
    await tx.resaleProduct.update({ where: { id: p.id }, data: { quantityOnHand: { increment: qty } } });
    await tx.resaleMovement.create({ data: { organizationId: a.orgId, productId, type: "AJUSTE", onHandDelta: qty, refType: "MERMA_DESHECHA", refId: last.id, actorId: a.userId, note: "Se deshizo «se dañó / perdió»" } });
    await audit(tx, a, "resale.product.shrinkage_undo", "ResaleProduct", productId, { movementId: last.id, quantity: qty });
    const product = await refreshStatus(tx, a.orgId, productId);
    return { product, movementId: last.id };
  });
  await reopenOthers(a, r.movementId, r.product.title, new Date());
  return r.product;
}
