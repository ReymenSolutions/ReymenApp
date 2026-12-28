// @vitest-environment node
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestPipelineStages, createTestUser } from "@/test/helpers";
import {
  approvePrice, cancelSale, createProduct, createProductWithDuplicateCheck, currentCalculation, deleteProduct, expireReservations, findSameTitleProducts, markSalePaid, recordSale, recordShrinkage,
  releaseReservation, reserveProduct, saveResaleSettings, updateProduct,
} from "./inventory";
import { createInquiry, suggestReplies, replyForCopy } from "./replies";
import { resaleReport } from "./reports";
import { resaleSummary } from "./summary";
import { ResaleRevisionConflict } from "./revisions";
import { resaleStatusForLead } from "./lead-status";
import { generateListingDescription, saveListingDescription } from "./description";
import { buildListingText, registerMarketplaceListing } from "./marketplace";

/**
 * Aceptación final de Reventa (prompt maestro de cierre). Datos etiquetados «CIERRE» con números variados. Cada
 * prueba corresponde a filas de la matriz en docs/reventa/ACEPTACION_FINAL.md.
 */
let orgId = "";
let userId = "";
let otherOrgId = "";
let otherUserId = "";
const a = () => ({ orgId, userId });
const b = () => ({ orgId: otherOrgId, userId: otherUserId });
const key = () => `k_${Math.random().toString(36).slice(2, 12)}`;
const n = (d: { toNumber(): number } | null | undefined) => d?.toNumber() ?? null;
const product = async (id: string) => prisma.resaleProduct.findUniqueOrThrow({ where: { id } });
const inquiry = async (id: string) => prisma.resaleInquiry.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  orgId = (await createTestOrg("Reventa cierre")).id;
  userId = (await createTestUser(orgId, "OWNER", "cierre")).id;
  await createTestPipelineStages(orgId);
  await saveResaleSettings(a(), { minProfitMxn: "150", reservationHours: 24 });
  otherOrgId = (await createTestOrg("Reventa otra tienda")).id;
  otherUserId = (await createTestUser(otherOrgId, "OWNER", "otra")).id;
  await createTestPipelineStages(otherOrgId);
});

afterAll(async () => {
  for (const o of [orgId, otherOrgId]) {
    await prisma.resaleProduct.deleteMany({ where: { organizationId: o } });
    await prisma.resaleSale.deleteMany({ where: { organizationId: o } });
    await cleanupOrg(o);
  }
});

async function coach(opts: { title?: string; qty?: number; cost?: string; extra?: string; minProfit?: string; description?: string } = {}) {
  const p = await createProduct(a(), { title: opts.title ?? "CIERRE Bolsa Coach", brand: "Coach", condition: "NUEVO_CON_ETIQUETA", categoryKind: "MODA_MARCA", quantity: opts.qty ?? 1, unitCost: opts.cost ?? "950", extraCosts: opts.extra ?? null, minProfitMxn: opts.minProfit ?? "250", description: opts.description ?? null, identificationConfirmed: true });
  return p;
}

describe("D1 · alta, dinero y precio", () => {
  it("costo $950 + ganancia $250 = piso $1,200; editar ganancia a $400 → piso $1,350; gastos extra entran al piso y a la ganancia", async () => {
    const p = await coach();
    expect(n((await currentCalculation(orgId, p.id)).calc.profitableFloor)).toBe(1200);
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    const r = await updateProduct(a(), p.id, { minProfitMxn: "400" });
    expect(r.floorChange).toMatchObject({ from: "1200", to: "1350", applied: true });
    // Envío/comisión como gasto extra: el piso sube y la ganancia de la venta lo descuenta (no se celebra ganancia falsa).
    const r2 = await updateProduct(a(), p.id, { extraCosts: "80" });
    expect(r2.floorChange).toMatchObject({ to: "1430", applied: true });
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "1600", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    expect(n(sale.grossProfit)).toBe(1600 - 950 - 80);
  });

  it("montos inválidos se rechazan con mensaje simple (negativo, más de 2 decimales, enorme); decimales válidos sí", async () => {
    await expect(coach({ cost: "-5" })).rejects.toThrow(/Revisa el costo/);
    await expect(coach({ cost: "950.555" })).rejects.toThrow(/Revisa el costo/);
    await expect(coach({ cost: "99999999999" })).rejects.toThrow(/Revisa el costo/);
    const ok = await coach({ cost: "950.50", minProfit: "0" });
    expect(n((await currentCalculation(orgId, ok.id)).calc.profitableFloor)).toBe(950.5);
  });

  it("precio igual al piso se aprueba; piso arriba del precio no; arriba del precio nuevo exige evidencia; sin evidencia exige confirmación", async () => {
    const p = await coach();
    await expect(approvePrice(a(), p.id, { listPrice: "1200", floorPrice: "1300", confirmedManual: true })).rejects.toThrow(/piso no puede ser mayor/);
    await expect(approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200" })).rejects.toThrow(/confirma/i);
    const eq = await approvePrice(a(), p.id, { listPrice: "1200", floorPrice: "1200", confirmedManual: true });
    expect(n(eq.price.listPrice)).toBe(1200);
    const { researchPrice } = await import("./inventory");
    const q = await coach({ title: "CIERRE Bolsa con precio nuevo" });
    await researchPrice(a(), q.id, [{ sourceType: "TIENDA_OFICIAL", sourceName: "Tienda oficial", observedPrice: "2000", condition: "NUEVO_CON_ETIQUETA" }]);
    await expect(approvePrice(a(), q.id, { listPrice: "2100", floorPrice: "1200", confirmedManual: true })).rejects.toThrow(/más caro que nuevo/);
  });

  it("Marketplace usa la descripción editada completa y el precio vigente desde la ficha", async () => {
    const old = "Bolsa con descripción anterior.";
    const edited = "Bolsa café con correa cruzada.\n\nEntrega en punto medio.";
    const p = await coach({ title: "CIERRE Bolsa descripción", description: old });
    await prisma.resaleProduct.update({ where: { id: p.id }, data: { listingDescription: "Copia vieja. Precio: $1,777." } });
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    await updateProduct(a(), p.id, { description: edited });
    const listing = buildListingText(await product(p.id), "1600");
    expect(listing.description).toContain(edited);
    expect(listing.description).toContain("Precio: $1,600");
    expect(listing.description).not.toMatch(/descripción anterior|Copia vieja|1,777|1,200|950/);

    const preview = await generateListingDescription(a(), p.id);
    const saved = await saveListingDescription(a(), p.id, preview.description);
    expect(saved.text).toBe(preview.text);
    expect((await product(p.id)).description).toBe(preview.description);
    expect(buildListingText(await product(p.id), "1700").description).not.toContain("$1,600");
  });

});

describe("D2 · duplicado de producto", () => {
  it("mismo nombre (sin acentos/mayúsculas) se detecta con foto, precio, piso, estado y piezas; la llave del alta evita doble alta", async () => {
    const p = await coach({ title: "CIERRE Bolsa café dup", qty: 2 });
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    const found = await findSameTitleProducts(orgId, "cierre BOLSA cafe  dup");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: p.id, status: "DISPONIBLE", quantityOnHand: 2 });
    expect(n(found[0].prices[0].listPrice)).toBe(1600);
    expect(n(found[0].prices[0].floorPrice)).toBe(1200);
    const k = "alta_cierre_dup_01";
    const one = await createProduct(a(), { title: "CIERRE Otra", quantity: 1, unitCost: "100", createKey: k });
    const two = await createProduct(a(), { title: "CIERRE Otra", quantity: 1, unitCost: "100", createKey: k });
    expect(two.id).toBe(one.id);
  });
});

describe("D3/D4/D5 · interesadas, ofertas, apartado, venta parcial/total, deshacer y vencido", () => {
  it("varias piezas y dos interesadas: estados y stock nunca se cruzan; deshacer cada venta restaura todo", async () => {
    const p = await coach({ title: "CIERRE Bolsa 3 piezas", qty: 3 });
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    const ana = await createInquiry(a(), { productId: p.id, contactName: "Ana María CIERRE", contactPhone: "81 1111 0001" });
    const bea = await createInquiry(a(), { productId: p.id, contactName: "Beatriz CIERRE", contactPhone: "+52 81 1111 0002" });
    expect(ana.contactName).toBe("Ana María CIERRE");
    // Oferta baja y buena: respuestas correctas.
    const low = await suggestReplies(a(), { productId: p.id, inquiryId: ana.id, intent: "OFERTA", customerOffer: "1000" });
    expect(low.replies.map((r) => r.kind)).toEqual(["CONTRAOFERTA", "RECHAZAR"]);
    expect(low.replies.map((r) => r.body).join(" ")).not.toMatch(/1,200|950|apartad/i);
    const good = await suggestReplies(a(), { productId: p.id, inquiryId: ana.id, intent: "OFERTA", customerOffer: "1450" });
    expect(good.replies[0].kind).toBe("ACEPTAR");
    expect(good.replies.map((r) => r.body).join(" ")).not.toMatch(/no me es posible|apartad/i);
    // Apartado con anticipo para Ana (1 pieza).
    const h = await reserveProduct(a(), { productId: p.id, inquiryId: ana.id, agreedPrice: "1450", deposit: "300", idempotencyKey: key() });
    let prod = await product(p.id);
    expect([prod.quantityOnHand, prod.quantityReserved, prod.status]).toEqual([3, 1, "DISPONIBLE"]);
    // Beatriz compra otra pieza sin apartado: Ana sigue apartada, nada se cierra (quedan piezas).
    const s1 = await recordSale(a(), { productId: p.id, unitPrice: "1600", inquiryId: bea.id, channel: "FACEBOOK_MARKETPLACE", paymentMethod: "TRANSFERENCIA", paymentStatus: "PENDIENTE", idempotencyKey: key() });
    prod = await product(p.id);
    expect([prod.quantityOnHand, prod.quantityReserved]).toEqual([2, 1]);
    expect((await inquiry(bea.id)).status).toBe("VENDIDO");
    expect((await inquiry(ana.id)).status).toBe("APARTADO");
    // Ana paga (venta desde su apartado al precio acordado).
    const s2 = await recordSale(a(), { productId: p.id, unitPrice: "1450", reservationId: h.reservation.id, channel: "FACEBOOK_MARKETPLACE", paymentMethod: "EFECTIVO", paymentStatus: "PAGADO", idempotencyKey: key() });
    expect(s2.sale.inquiryId).toBe(ana.id);
    expect(n(s2.sale.grossProfit)).toBe(500);
    // Última pieza a alguien sin registrar.
    const s3 = await recordSale(a(), { productId: p.id, unitPrice: "1500", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", paymentStatus: "PAGADO", idempotencyKey: key() });
    prod = await product(p.id);
    expect([prod.quantityOnHand, prod.quantityReserved, prod.status]).toEqual([0, 0, "AGOTADO"]);
    // Reporte del día cuadra: 1600 + 1450 + 1500; ganancia 650 + 500 + 550; por cobrar 1600.
    const day = { from: new Date(Date.now() - 3_600_000), to: new Date(Date.now() + 60_000) };
    const before = await prisma.resaleSale.findMany({ where: { organizationId: orgId, status: "CONFIRMADA", soldAt: { gte: day.from } } });
    const sum = (k: "total" | "grossProfit") => before.reduce((t, x) => t + x[k].toNumber(), 0);
    let s = await resaleSummary(orgId, day);
    expect(Number(s.revenue)).toBe(sum("total"));
    expect(Number(s.profit)).toBe(sum("grossProfit"));
    // Deshacer cada venta (devolución): stock y dinero regresan sin duplicar.
    await cancelSale(a(), s3.sale.id, "Devolución");
    await cancelSale(a(), s1.sale.id, "Devolución");
    await cancelSale(a(), s2.sale.id, "Me equivoqué");
    prod = await product(p.id);
    expect([prod.quantityOnHand, prod.quantityReserved, prod.status]).toEqual([3, 0, "DISPONIBLE"]);
    expect((await inquiry(bea.id)).status).toBe("INTERESADO");
    expect((await inquiry(ana.id)).status).toBe("OFERTO");
    s = await resaleSummary(orgId, day);
    expect(Number(s.revenue)).toBe(sum("total") - 1600 - 1450 - 1500);
    // Cancelar dos veces no duplica la devolución.
    await expect(cancelSale(a(), s1.sale.id, "otra vez")).rejects.toThrow();
    expect((await product(p.id)).quantityOnHand).toBe(3);
  });

  it("apartado vencido: libera la pieza, cierra la tarea, regresa a «ofreció» y la respuesta ya no dice apartado", async () => {
    const p = await coach({ title: "CIERRE Bolsa vence" });
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Carla CIERRE", contactPhone: "81 1111 0003" });
    await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "1300" });
    const h = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, agreedPrice: "1300", hours: 2, idempotencyKey: key() });
    await expireReservations(new Date(Date.now() + 3 * 3_600_000), { organizationId: orgId });
    const r = await prisma.resaleReservation.findUniqueOrThrow({ where: { id: h.reservation.id } });
    expect(r.status).toBe("VENCIDO");
    const prod = await product(p.id);
    expect([prod.quantityReserved, prod.status]).toEqual([0, "DISPONIBLE"]);
    expect((await inquiry(inq.id)).status).toBe("OFERTO");
    expect((await prisma.task.findUniqueOrThrow({ where: { id: r.taskId! } })).status).toBe("DONE");
    const reply = await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "APARTAR" });
    expect(reply.replies.map((x) => x.body).join(" ")).not.toMatch(/queda apartado/);
  });

  it("el precio cambia después del apartado: lo acordado no cambia en silencio", async () => {
    const p = await coach({ title: "CIERRE Bolsa cambia precio" });
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Diana CIERRE", contactPhone: "81 1111 0004" });
    const h = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, agreedPrice: "1500", idempotencyKey: key() });
    await approvePrice(a(), p.id, { listPrice: "1800", floorPrice: "1300", confirmedManual: true });
    expect(n((await prisma.resaleReservation.findUniqueOrThrow({ where: { id: h.reservation.id } })).agreedPrice)).toBe(1500);
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "1500", reservationId: h.reservation.id, channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", belowFloorConfirmed: false, idempotencyKey: key() });
    expect(n(sale.total)).toBe(1500);
  });

  it("pieza perdida/dañada: «Perdido / dañado», interesadas cerradas con motivo, Marketplace marcado y la pérdida no cuenta como ganancia", async () => {
    const p = await coach({ title: "CIERRE Bolsa dañada", cost: "700", minProfit: "200" });
    await approvePrice(a(), p.id, { listPrice: "1300", floorPrice: "900", confirmedManual: true });
    await registerMarketplaceListing(a(), p.id, "https://www.facebook.com/marketplace/item/1234567890123/");
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Elena CIERRE", contactPhone: "81 1111 0005" });
    await recordShrinkage(a(), p.id, 1, "Se rompió el cierre");
    expect((await product(p.id)).status).toBe("MERMA");
    expect((await inquiry(inq.id)).status).toBe("NO_COMPRO");
    const notes = (await prisma.note.findMany({ where: { leadId: inq.leadId! } })).map((x) => x.content).join(" | ");
    expect(notes).toMatch(/se perdió o dañó/);
    expect((await prisma.resaleChannelListing.findFirstOrThrow({ where: { productId: p.id } })).needsManualUpdate).toBe(true);
    const s = await resaleSummary(orgId, { from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000) });
    expect(Number(s.shrinkLoss)).toBeGreaterThanOrEqual(700);
    expect(Number(s.netProfit)).toBe(Number(s.profit) - Number(s.shrinkLoss));
  });

  it("la merma descuenta el costo del momento y deshacerla corrige Inicio, Ventas y Reportes", async () => {
    const { undoShrinkage } = await import("./inventory");
    const p = await coach({ title: "CIERRE R15 merma y resultado", cost: "300", extra: "50", qty: 2 });
    const period = { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 60_000) };
    const before = await resaleSummary(orgId, period);
    await recordShrinkage(a(), p.id, 1, "Se dañó");
    await updateProduct(a(), p.id, { unitCost: "600", extraCosts: "5" });
    const s = await resaleSummary(orgId, period);
    expect(Number(s.shrinkLoss) - Number(before.shrinkLoss)).toBe(350);
    expect(Number(s.netProfit) - Number(before.netProfit)).toBe(-350);
    expect(await resaleReport(orgId)).toMatchObject({ profit: s.profit, shrinkLoss: s.shrinkLoss, netProfit: s.netProfit });
    await undoShrinkage(a(), p.id);
    expect(await resaleSummary(orgId, period)).toMatchObject({ shrinkLoss: before.shrinkLoss, netProfit: before.netProfit });
  });
});

describe("CRM · identidad, tareas y estado actual", () => {
  it("mismo teléfono en 3 formatos = un contacto; dos productos = dos oportunidades con estados independientes; nombre parecido con otro teléfono = otra persona", async () => {
    const p1 = await coach({ title: "CIERRE Producto uno" });
    const p2 = await coach({ title: "CIERRE Producto dos" });
    for (const p of [p1, p2]) await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    const x1 = await createInquiry(a(), { productId: p1.id, contactName: "Fer CIERRE", contactPhone: "81 2222 0001" });
    const x1b = await createInquiry(a(), { productId: p1.id, contactName: "Fer CIERRE", contactPhone: "+52 81 2222 0001" });
    const x2 = await createInquiry(a(), { productId: p2.id, contactName: "Fer CIERRE", contactPhone: "812-222-0001" });
    expect(x1b.id).toBe(x1.id);
    expect(x2.leadId).toBe(x1.leadId);
    expect(x2.opportunityId).not.toBe(x1.opportunityId);
    await reserveProduct(a(), { productId: p1.id, inquiryId: x1.id, agreedPrice: "1500", idempotencyKey: key() });
    expect((await inquiry(x1.id)).status).toBe("APARTADO");
    expect((await inquiry(x2.id)).status).toBe("INTERESADO");
    const other = await createInquiry(a(), { productId: p1.id, contactName: "Fer CIERRE", contactPhone: "81 2222 0099" });
    expect(other.leadId).not.toBe(x1.leadId);
    const rows = await resaleStatusForLead(orgId, x1.leadId!);
    expect(rows.map((r) => r.headline)).toEqual(expect.arrayContaining([expect.stringMatching(/^Apartado/), "Preguntó"]));
  });

  it("una tarea por apartado: liberar la cierra y volver a apartar la reabre sin duplicar", async () => {
    const p = await coach({ title: "CIERRE Bolsa tareas" });
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Gaby CIERRE", contactPhone: "81 2222 0002" });
    const h1 = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, agreedPrice: "1500", idempotencyKey: key() });
    await releaseReservation(a(), h1.reservation.id, "No vino");
    await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, agreedPrice: "1500", idempotencyKey: key() });
    const tasks = await prisma.task.findMany({ where: { leadId: inq.leadId!, title: { startsWith: "Reventa: cobrar y entregar" } } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].status).toBe("OPEN");
  });

  it("doble toque: mismo apartado y misma venta con la misma llave no se duplican", async () => {
    const p = await coach({ title: "CIERRE Bolsa doble toque", qty: 2 });
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    const k1 = key();
    const [r1, r2] = await Promise.all([
      reserveProduct(a(), { productId: p.id, agreedPrice: "1500", contactName: "Hilda CIERRE", idempotencyKey: k1 }),
      reserveProduct(a(), { productId: p.id, agreedPrice: "1500", contactName: "Hilda CIERRE", idempotencyKey: k1 }),
    ]);
    expect(r1.reservation.id).toBe(r2.reservation.id);
    const k2 = key();
    const [v1, v2] = await Promise.all([
      recordSale(a(), { productId: p.id, unitPrice: "1600", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: k2 }),
      recordSale(a(), { productId: p.id, unitPrice: "1600", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: k2 }),
    ]);
    expect(v1.sale.id).toBe(v2.sale.id);
    const prod = await product(p.id);
    expect([prod.quantityOnHand, prod.quantityReserved]).toEqual([1, 1]);
  });
});

describe("Seguridad · otra tienda no ve ni toca nada", () => {
  it("con IDs de esta tienda, otra tienda no puede leer ni cambiar producto, interesada, contacto ni ventas", async () => {
    const p = await coach({ title: "CIERRE Privado" });
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Iris CIERRE", contactPhone: "81 3333 0001" });
    await expect(createInquiry(b(), { productId: p.id, contactName: "Intrusa", contactPhone: "81 3333 0002" })).rejects.toThrow(/no encontrado/i);
    await expect(reserveProduct(b(), { productId: p.id, agreedPrice: "1500", idempotencyKey: key() })).rejects.toThrow();
    await expect(recordSale(b(), { productId: p.id, unitPrice: "1600", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() })).rejects.toThrow();
    await expect(approvePrice(b(), p.id, { listPrice: "10", floorPrice: "5", confirmedManual: true })).rejects.toThrow();
    await expect(updateProduct(b(), p.id, { title: "Hackeado" })).rejects.toThrow(/no encontrado/i);
    await expect(deleteProduct(b(), p.id)).rejects.toThrow(/no encontrado/i);
    await expect(generateListingDescription(b(), p.id, {})).rejects.toThrow(/no encontrado/i);
    expect(await findSameTitleProducts(otherOrgId, "CIERRE Privado")).toHaveLength(0);
    expect(await resaleStatusForLead(otherOrgId, inq.leadId!)).toEqual([]);
    const still = await product(p.id);
    expect(still.title).toBe("CIERRE Privado");
    expect(still.deletedAt).toBeNull();
  });
});

describe("UI nunca vieja · «Corregir datos» no pisa una venta", () => {
  it("si se vendió una pieza mientras editaba, guardar con la cantidad vieja se rechaza y el stock queda bien", async () => {
    const p = await coach({ title: "CIERRE Bolsa editor", qty: 2 });
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1200", confirmedManual: true });
    await recordSale(a(), { productId: p.id, unitPrice: "1600", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    await expect(updateProduct(a(), p.id, { quantity: 3, expectedQuantity: 2 })).rejects.toThrow(/Las piezas cambiaron mientras editabas \(ahora hay 1\)/);
    expect((await product(p.id)).quantityOnHand).toBe(1);
    await updateProduct(a(), p.id, { description: "Texto  nuevo con  espacios" });
    const after = await product(p.id);
    expect([after.quantityOnHand, after.description]).toEqual([1, "Texto nuevo con espacios"]);
  });
});

describe("Ronda 13", () => {
  it("usa el precio acordado para responder, apartar, vender, reportar y deshacer una oferta sobre el publicado", async () => {
    const p = await coach({ title: "Bolsa R14", cost: "860" });
    await approvePrice(a(), p.id, { listPrice: "1420", floorPrice: "1135", confirmedManual: true });
    const q = await createInquiry(a(), { productId: p.id, contactName: "Ana María R14" });

    const published = await suggestReplies(a(), { productId: p.id, inquiryId: q.id, intent: "OFERTA", customerOffer: "1500", useListPrice: true });
    expect(published.agreedPrice).toBe("1420");
    expect(published.replies[0]).toMatchObject({ ok: true, kind: "ACEPTAR", body: expect.stringContaining("$1,420") });
    const accepted = await suggestReplies(a(), { productId: p.id, inquiryId: q.id, intent: "OFERTA", customerOffer: "1500" });
    expect(accepted.agreedPrice).toBe("1500");
    expect(accepted.replies[0]).toMatchObject({ ok: true, kind: "ACEPTAR", body: expect.stringContaining("$1,500") });
    expect(accepted.replies[0].body).toContain("Sí, acepto ese monto.");
    expect(accepted.replies[0].body).not.toMatch(/te la aparto|te la puedo dejar/i);
    expect(await prisma.resaleOffer.findFirst({ where: { inquiryId: q.id, agreedPrice: 1500 } })).toMatchObject({ belowFloor: false });

    const { reservation } = await reserveProduct(a(), { productId: p.id, inquiryId: q.id, agreedPrice: accepted.agreedPrice, deposit: "200", idempotencyKey: key() });
    const held = await suggestReplies(a(), { productId: p.id, inquiryId: q.id, reservationId: reservation.id, intent: "APARTAR" });
    expect(held.replies[0]).toMatchObject({ ok: true, body: expect.stringContaining("Sí, te la aparto en $1,500") });
    expect(held.replies[0].body).toContain("$1,300");

    const range = { from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000) };
    const [before, reportBefore] = await Promise.all([resaleSummary(orgId, range), resaleReport(orgId)]);
    const price = reservation.agreedPrice?.toString() ?? "";
    const { sale } = await recordSale(a(), { productId: p.id, reservationId: reservation.id, unitPrice: price, channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    expect([n(sale.total), n(sale.grossProfit)]).toEqual([1500, 640]);
    const after = await resaleSummary(orgId, range);
    expect(Number(after.revenue) - Number(before.revenue)).toBe(1500);
    expect(Number(after.profit) - Number(before.profit)).toBe(640);
    const reportAfter = await resaleReport(orgId);
    expect(Number(reportAfter.revenue) - Number(reportBefore.revenue)).toBe(1500);
    expect(Number(reportAfter.profit) - Number(reportBefore.profit)).toBe(640);
    await cancelSale(a(), sale.id, "La clienta devolvió la pieza");
    expect(await resaleSummary(orgId, range)).toMatchObject({ revenue: before.revenue, profit: before.profit });
  });

  it("después de confirmar el apartado la respuesta dice precio, vencimiento, anticipo y lo que falta", async () => {
    const p = await coach({ title: "CIERRE R13 apartado" });
    await approvePrice(a(), p.id, { listPrice: "1250", floorPrice: "1200", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Rosa R13", contactPhone: "81 4444 0001" });
    await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, agreedPrice: "1250", deposit: "250.50", idempotencyKey: key() });
    const r = await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "APARTAR" });
    expect(r.replies[0].body).toMatch(/^Listo, queda apartada a tu nombre en \$1,250 hasta el .+\. Ya me dejaste \$250\.50 de anticipo; me pagas \$999\.50 cuando pases\. Después de esa hora se libera\.$/);
  });

  it("deshacer «se dañó»: la pieza regresa, el estado se recalcula y se reabren las interesadas, con auditoría", async () => {
    const { undoShrinkage } = await import("./inventory");
    const p = await coach({ title: "CIERRE R13 dañada por error" });
    await approvePrice(a(), p.id, { listPrice: "1250", floorPrice: "1200", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Sara R13", contactPhone: "81 4444 0002" });
    await recordShrinkage(a(), p.id, 1, "Me equivoqué de pieza");
    expect((await product(p.id)).status).toBe("MERMA");
    expect((await inquiry(inq.id)).status).toBe("NO_COMPRO");
    await undoShrinkage(a(), p.id);
    const back = await product(p.id);
    expect([back.quantityOnHand, back.status]).toEqual([1, "DISPONIBLE"]);
    expect((await inquiry(inq.id)).status).toBe("INTERESADO");
    expect(await prisma.auditLog.count({ where: { organizationId: orgId, action: "resale.product.shrinkage_undo", resourceId: p.id } })).toBe(1);
    await expect(undoShrinkage(a(), p.id)).rejects.toThrow(/No hay piezas dañadas/);
  });

  it("Marketplace: «Ya la marqué vendida» por error se deshace y vuelve el recordatorio con su tarea", async () => {
    const { markListingUpdated, reopenListingReminder } = await import("./marketplace");
    const p = await coach({ title: "CIERRE R13 marketplace" });
    await approvePrice(a(), p.id, { listPrice: "1250", floorPrice: "1200", confirmedManual: true });
    await registerMarketplaceListing(a(), p.id, "https://www.facebook.com/marketplace/item/9876543210987/");
    await recordSale(a(), { productId: p.id, unitPrice: "1250", channel: "FACEBOOK_MARKETPLACE", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    const l = await prisma.resaleChannelListing.findFirstOrThrow({ where: { productId: p.id } });
    expect(l.needsManualUpdate).toBe(true);
    await markListingUpdated(a(), l.id, "VENDIDA");
    const title = `Marca vendida en Marketplace: ${p.title}`;
    expect((await prisma.task.findFirstOrThrow({ where: { organizationId: orgId, title } })).status).toBe("DONE");
    await reopenListingReminder(a(), l.id);
    expect((await prisma.resaleChannelListing.findUniqueOrThrow({ where: { id: l.id } })).needsManualUpdate).toBe(true);
    expect((await prisma.task.findFirstOrThrow({ where: { organizationId: orgId, title } })).status).toBe("OPEN");
  });

  it("búsqueda por palabras en cualquier orden, sin acentos, en nombre, clave, descripción y quién preguntó", async () => {
    const { matchesWords } = await import("@/lib/text");
    const fields = ["Bolsa R13 de dinero café", "Coach", null, "RV-0031", "Correa cruzada", "Ana María", "8144440003"];
    expect(matchesWords("R13 dinero", fields)).toBe(true);
    expect(matchesWords("  DINERO   r13 ", fields)).toBe(true);
    expect(matchesWords("cafe coach", fields)).toBe(true);
    expect(matchesWords("rv-0031", fields)).toBe(true);
    expect(matchesWords("maria", fields)).toBe(true);
    expect(matchesWords("81444", fields)).toBe(true);
    expect(matchesWords("R13 rojo", fields)).toBe(false);
  });

  it("montos con centavos siempre con dos decimales; el intermedio se recalcula del precio y piso nuevos", async () => {
    const { fmtMoney } = await import("./labels");
    expect(fmtMoney(950.5)).toBe("$950.50");
    expect(fmtMoney("1040")).toBe("$1,040");
    expect(fmtMoney(1234.05)).toBe("$1,234.05");
    const p = await coach({ title: "CIERRE R13 intermedio" });
    await approvePrice(a(), p.id, { listPrice: "1250", floorPrice: "1040", confirmedManual: true, belowMinProfitConfirmed: true });
    const changed = await approvePrice(a(), p.id, { listPrice: "1340", floorPrice: "1200", confirmedManual: true });
    expect(changed.price.negotiationSteps).toEqual(["1270"]);
    const changed2 = await approvePrice(a(), p.id, { listPrice: "1340", floorPrice: "1100", confirmedManual: true, belowMinProfitConfirmed: true });
    expect(changed2.price.negotiationSteps).toEqual(["1220"]);
  });
});


describe("Ronda 16", () => {
  it("protege ofertas, stock y devoluciones ante versiones leídas antes de otro guardado", async () => {
    const p = await coach({ title: "Bolsa R16", qty: 3 });
    const approved = await approvePrice(a(), p.id, { listPrice: "1400", floorPrice: "1200", version: p.version, confirmedManual: true });
    const version = approved.product.version;
    const q = await createInquiry(a(), { productId: p.id, contactName: "Sandra R16" });
    const offer = { productId: p.id, inquiryId: q.id, version, inquiryVersion: q.version, intent: "OFERTA" as const, customerOffer: "1500" };
    await suggestReplies(a(), offer);
    await expect(suggestReplies(a(), { ...offer, customerOffer: "1600" })).rejects.toMatchObject({
      current: { kind: "inquiry", offer: "1500", agreedPrice: "1500", status: "OFERTO" },
    });
    expect(await prisma.resaleOffer.count({ where: { inquiryId: q.id } })).toBe(1);

    const buyer = await inquiry(q.id);
    const input = { productId: p.id, version, inquiryId: q.id, inquiryVersion: buyer.version, agreedPrice: "1500", idempotencyKey: key() };
    const { reservation } = await reserveProduct(a(), input);
    await expect(reserveProduct(a(), input)).resolves.toMatchObject({ reservation: { id: reservation.id }, duplicate: true });
    await expect(updateProduct(a(), p.id, { quantity: 2, expectedQuantity: 3 }, version)).rejects.toMatchObject({
      current: { kind: "product", quantity: 3, reserved: 1, list: "1400", floor: "1200" },
    });
    await expect(saveListingDescription(a(), p.id, "Texto viejo", version)).rejects.toBeInstanceOf(ResaleRevisionConflict);

    const fresh = await product(p.id);
    const saleInput = { productId: p.id, version: fresh.version, reservationId: reservation.id, unitPrice: "1500", channel: "MERCADO_FISICO" as const, paymentMethod: "EFECTIVO" as const, idempotencyKey: key() };
    const { sale } = await recordSale(a(), saleInput);
    await expect(recordSale(a(), saleInput)).resolves.toMatchObject({ sale: { id: sale.id }, duplicate: true });
    await markSalePaid(a(), sale.id, sale.version);
    await expect(cancelSale(a(), sale.id, "El cliente lo devolvió", new Date(), sale.version)).rejects.toMatchObject({
      current: { kind: "sale", status: "CONFIRMADA", paymentStatus: "PAGADO", total: "1500" },
    });
    expect(await product(p.id)).toMatchObject({ quantityOnHand: 2, quantityReserved: 0 });
    const current = await prisma.resaleSale.findUniqueOrThrow({ where: { id: sale.id } });
    await cancelSale(a(), sale.id, "El cliente lo devolvió", new Date(), current.version);
    expect(await product(p.id)).toMatchObject({ quantityOnHand: 3, quantityReserved: 0 });
  });
});


describe("Ronda 17", () => {
  it("bloquea la copia de una respuesta cuando cambia el producto o la interesada", async () => {
    const p = await coach({ title: "Bolsa R17 respuesta" });
    await approvePrice(a(), p.id, { listPrice: "1420", floorPrice: "1200", confirmedManual: true });
    const q = await createInquiry(a(), { productId: p.id, contactName: "Ana R17" });
    const first = await suggestReplies(a(), { productId: p.id, inquiryId: q.id, intent: "OFERTA", customerOffer: "1500" });
    await expect(replyForCopy(a(), first.replies[0].id)).resolves.toContain("$1,500");
    await approvePrice(a(), p.id, { listPrice: "1600", floorPrice: "1250", confirmedManual: true });
    await expect(replyForCopy(a(), first.replies[0].id)).rejects.toBeInstanceOf(ResaleRevisionConflict);
    const second = await suggestReplies(a(), { productId: p.id, inquiryId: q.id, intent: "OFERTA", customerOffer: "1650" });
    await expect(replyForCopy(a(), second.replies[0].id)).resolves.toContain("$1,650");
    const third = await suggestReplies(a(), { productId: p.id, inquiryId: q.id, intent: "OFERTA", customerOffer: "1700" });
    await expect(replyForCopy(a(), second.replies[0].id)).rejects.toBeInstanceOf(ResaleRevisionConflict);
    await expect(replyForCopy(a(), third.replies[0].id)).resolves.toContain("$1,700");
    await expect(replyForCopy(b(), third.replies[0].id)).rejects.toThrow(/actualizar/);
  });
});

describe("Ronda 19", () => {
  it("reutiliza la oferta sin sumarla ni crear otra tarea; el apartado y la merma solo afectan las respuestas pertinentes", async () => {
    const p = await coach({ title: "Bolsa R19", qty: 2 });
    await approvePrice(a(), p.id, { listPrice: "1420", floorPrice: "1200", confirmedManual: true });
    const ana = await createInquiry(a(), { productId: p.id, contactName: "Ana R19" });
    const bea = await createInquiry(a(), { productId: p.id, contactName: "Bea R19" });
    const ask = (inquiryId: string, customerOffer: string) => suggestReplies(a(), { productId: p.id, inquiryId, intent: "OFERTA", customerOffer });
    const regenerate = (inquiryId: string) => suggestReplies(a(), { productId: p.id, inquiryId, intent: "OFERTA", reuseSavedOffer: true });
    const first = await ask(ana.id, "1260");
    await approvePrice(a(), p.id, { listPrice: "1500", floorPrice: "1300", confirmedManual: true });
    await expect(replyForCopy(a(), first.replies[0].id)).rejects.toBeInstanceOf(ResaleRevisionConflict);
    const taskCount = await prisma.task.count({ where: { organizationId: orgId, title: { contains: "Bolsa R19" } } });
    const counter = await regenerate(ana.id);
    expect(counter).toMatchObject({ taskId: null, replies: [{ kind: "CONTRAOFERTA", ok: true }, { kind: "RECHAZAR", ok: true }] });
    await expect(replyForCopy(a(), counter.replies[0].id)).resolves.toContain("$1,400");
    await expect(prisma.task.count({ where: { organizationId: orgId, title: { contains: "Bolsa R19" } } })).resolves.toBe(taskCount);
    const other = await ask(bea.id, "1450");
    const { reservation } = await reserveProduct(a(), { productId: p.id, inquiryId: ana.id, agreedPrice: "1400", idempotencyKey: key() });
    await expect(replyForCopy(a(), other.replies[0].id)).resolves.toContain("$1,450");
    const confirmation = await regenerate(ana.id);
    await expect(replyForCopy(a(), confirmation.replies[0].id)).resolves.toContain("$1,400");
    await recordShrinkage(a(), p.id, 1, "Se rompió el cierre");
    await expect(replyForCopy(a(), confirmation.replies[0].id)).resolves.toContain("$1,400");
    await expect(replyForCopy(a(), other.replies[0].id)).rejects.toBeInstanceOf(ResaleRevisionConflict);
    const unavailable = await regenerate(bea.id);
    const body = await replyForCopy(a(), unavailable.replies[0].id);
    expect(body).toContain("no está disponible");
    expect(body).not.toContain("$");
    await releaseReservation(a(), reservation.id, "Ana ya no pudo venir");
    await recordShrinkage(a(), p.id, 1, "Se dañó la última pieza");
    expect((await inquiry(bea.id)).status).toBe("NO_COMPRO");
    const fromHistory = await regenerate(bea.id);
    await expect(replyForCopy(a(), fromHistory.replies[0].id)).resolves.toContain("no está disponible");
    await expect(prisma.resaleOffer.count({ where: { productId: p.id } })).resolves.toBe(2);
  });
});

describe("Ronda 20", () => {
  it("guarda la oferta sin precio y la reutiliza al aprobar el precio", async () => {
    const p = await coach({ title: "Bolsa R20 pendiente" });
    const q = await createInquiry(a(), { productId: p.id, contactName: "Ana R20" });
    const request = { productId: p.id, inquiryId: q.id, intent: "OFERTA" as const };
    const pending = await suggestReplies(a(), { ...request, customerOffer: "1260" });
    expect(pending.agreedPrice).toBeNull();
    await expect(replyForCopy(a(), pending.replies[0].id)).resolves.toContain("Déjame confirmar el precio y te aviso");
    expect(await inquiry(q.id)).toMatchObject({ status: "OFERTO" });
    const saved = await prisma.resaleOffer.findFirstOrThrow({ where: { productId: p.id, inquiryId: q.id } });
    expect(saved).toMatchObject({ status: "RECIBIDA", belowFloor: false, agreedPrice: null });
    expect(saved.amount.toString()).toBe("1260");
    await approvePrice(a(), p.id, { listPrice: "1420", floorPrice: "1200", confirmedManual: true });
    await expect(replyForCopy(a(), pending.replies[0].id)).rejects.toBeInstanceOf(ResaleRevisionConflict);
    const updated = await suggestReplies(a(), { ...request, reuseSavedOffer: true });
    await expect(replyForCopy(a(), updated.replies[0].id)).resolves.toContain("$1,260");
    await expect(prisma.resaleOffer.count({ where: { productId: p.id } })).resolves.toBe(1);
  });

  it("detecta fotos de altas anteriores y serializa altas concurrentes por tienda", async () => {
    const old = await coach({ title: "Bolsa Café R20", cost: "900" });
    const jpg = Buffer.from("foto existente");
    await prisma.resaleProductPhoto.create({
      data: { organizationId: orgId, productId: old.id, contentType: "image/jpeg", bytes: jpg, isCover: true },
    });
    const hash = createHash("sha256").update(jpg).digest("hex");
    const input = { title: "  bolsa   CAFÉ R20 ", unitCost: "900.00", createKey: key() };
    const checks = { photoHashes: [hash], confirmSameTitle: true, confirmedExactIds: [] };
    const duplicate = await createProductWithDuplicateCheck(a(), input, checks);
    expect(duplicate).toMatchObject({ product: null, exact: true, duplicates: [{ id: old.id }] });
    const [first, retry] = await Promise.all([
      createProductWithDuplicateCheck(a(), input, { ...checks, confirmedExactIds: [old.id] }),
      createProductWithDuplicateCheck(a(), input, { ...checks, confirmedExactIds: [old.id] }),
    ]);
    expect(first.product?.id).toBeTruthy();
    expect(retry.product?.id).toBe(first.product?.id);
    const [differentDraft, otherStore] = await Promise.all([
      createProductWithDuplicateCheck(a(), { ...input, createKey: key() }, checks),
      createProductWithDuplicateCheck(b(), input, checks),
    ]);
    expect(differentDraft).toMatchObject({ product: null, exact: true });
    expect(otherStore.product?.organizationId).toBe(otherOrgId);
  });
});
