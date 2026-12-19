// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestUser } from "@/test/helpers";
import { approvePrice, cancelSale, createProduct, expireReservations, recordSale, releaseReservation, researchPrice, reserveProduct, saveResaleSettings, updateProduct } from "./inventory";
import { registerMarketplaceListing } from "./marketplace";

let orgId = "";
let otherOrgId = "";
let userId = "";
const a = () => ({ orgId, userId });
const key = () => `k_${Math.random().toString(36).slice(2, 12)}`;

beforeAll(async () => {
  orgId = (await createTestOrg("Reventa")).id;
  otherOrgId = (await createTestOrg("Reventa otra")).id;
  userId = (await createTestUser(orgId, "OWNER", "reventa")).id;
  await saveResaleSettings(a(), { minProfitMxn: "149", reservationHours: 24 });
});

afterAll(async () => {
  for (const id of [orgId, otherOrgId]) {
    await prisma.resaleProduct.deleteMany({ where: { organizationId: id } });
    await prisma.resaleSale.deleteMany({ where: { organizationId: id } });
    await cleanupOrg(id);
  }
});

async function pricedProduct(qty = 1, cost = "1500") {
  const p = await createProduct(a(), { title: "Bolsa Coach Nolita 19", brand: "Coach", condition: "NUEVO_CON_ETIQUETA", categoryKind: "MODA_MARCA", quantity: qty, unitCost: cost, identificationConfirmed: true });
  await researchPrice(a(), p.id, [{ sourceType: "TIENDA_OFICIAL", sourceName: "Tienda oficial", observedPrice: "3200", condition: "NUEVO_CON_ETIQUETA" }]);
  await approvePrice(a(), p.id, { listPrice: "2849", floorPrice: "1649", steps: ["2249"] });
  return p;
}

describe("Reventa — inventario", () => {
  it("SKU consecutivo y estado sin precio", async () => {
    const p1 = await createProduct(a(), { title: "Tenis", quantity: 1 });
    const p2 = await createProduct(a(), { title: "Gorra", quantity: 1, identificationConfirmed: true });
    expect(p1.sku).toMatch(/^RV-\d{4}$/);
    expect(Number(p2.sku.slice(3))).toBe(Number(p1.sku.slice(3)) + 1);
    expect(p1.status).toBe("BORRADOR");
    expect(p2.status).toBe("PRECIO_PENDIENTE");
    await expect(reserveProduct(a(), { productId: p2.id, idempotencyKey: key() })).rejects.toThrow(/precio aprobado/);
  });

  it("Coach Nolita: rechaza $3,899 y acepta $2,999/$2,899 con motivo, con historial", async () => {
    const p = await createProduct(a(), { title: "Coach Nolita 19", condition: "NUEVO_CON_ETIQUETA", categoryKind: "MODA_MARCA", quantity: 1, unitCost: "2750", identificationConfirmed: true });
    const { calc } = await researchPrice(a(), p.id, [{ sourceType: "USUARIO", sourceName: "Reynol", observedPrice: "3200", condition: "NUEVO_CON_ETIQUETA" }]);
    // Costo 2,750 + ganancia mínima 149 = piso 2,899: la sugerencia de un toque cumple publicado ≥ piso ≥ costo+ganancia.
    expect(calc.suggestedListPrice?.toNumber()).toBe(2999);
    expect(calc.suggestedFloorPrice?.toNumber()).toBe(2899);
    await expect(approvePrice(a(), p.id, { listPrice: "3899", floorPrice: "3800", overrideReason: "x" })).rejects.toThrow(/más caro que nuevo/);
    await expect(approvePrice(a(), p.id, { listPrice: "2999", floorPrice: "2899" })).rejects.toThrow(/Confirma/);
    const first = await approvePrice(a(), p.id, { listPrice: "2999", floorPrice: "2899", steps: ["2949"], overrideReason: "Precio nuevo confirmado", confirmedManual: true });
    expect(first.product.status).toBe("DISPONIBLE");
    await approvePrice(a(), p.id, { listPrice: "2949", floorPrice: "2899", overrideReason: "Bajé el publicado", confirmedManual: true });
    const prices = await prisma.resaleApprovedPrice.findMany({ where: { productId: p.id }, orderBy: { approvedAt: "asc" } });
    expect(prices).toHaveLength(2);
    expect(prices[0].supersededAt).not.toBeNull();
    expect(prices[1].supersededAt).toBeNull();
    const logs = await prisma.auditLog.findMany({ where: { organizationId: orgId, resourceId: p.id, action: "resale.price.change" } });
    expect(logs).toHaveLength(1);
  });

  it("dos ventas simultáneas de la última pieza producen una sola venta", async () => {
    const p = await pricedProduct(1);
    const results = await Promise.allSettled([
      recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() }),
      recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "FACEBOOK_MARKETPLACE", paymentMethod: "TRANSFERENCIA", idempotencyKey: key() }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.resaleSale.count({ where: { organizationId: orgId, items: { some: { productId: p.id } } } })).toBe(1);
    const fresh = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } });
    expect(fresh.quantityOnHand).toBe(0);
    expect(fresh.status).toBe("AGOTADO");
  });

  it("venta idempotente: la misma llave no duplica", async () => {
    const p = await pricedProduct(3);
    const k = key();
    const s1 = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: k });
    const s2 = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: k });
    expect(s2.duplicate).toBe(true);
    expect(s2.sale.id).toBe(s1.sale.id);
    expect(s1.sale.grossProfit.toNumber()).toBe(1349);
    expect(s1.sale.paymentStatus).toBe("PENDIENTE");
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } })).quantityOnHand).toBe(2);
  });

  it("venta en mercado agota el producto y crea tarea para Marketplace", async () => {
    const p = await pricedProduct(1);
    await registerMarketplaceListing(a(), p.id, "https://www.facebook.com/marketplace/item/1234567890/?ref=share");
    const r = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    expect(r.marketplaceTaskId).toBeTruthy();
    const task = await prisma.task.findUniqueOrThrow({ where: { id: r.marketplaceTaskId! } });
    expect(task.title).toContain("Marca vendida en Marketplace");
    expect(task.description).toContain("facebook.com/marketplace/item/1234567890");
    const listing = await prisma.resaleChannelListing.findFirstOrThrow({ where: { productId: p.id } });
    expect(listing.needsManualUpdate).toBe(true);
  });

  it("debajo del piso exige confirmación y la pérdida exige confirmarla aparte", async () => {
    const p = await pricedProduct(2);
    // 1,600: debajo del piso (1,649) pero con ganancia.
    await expect(recordSale(a(), { productId: p.id, unitPrice: "1600", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() })).rejects.toThrow(/debajo de tu piso/);
    const low = await recordSale(a(), { productId: p.id, unitPrice: "1600", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", belowFloorConfirmed: true, idempotencyKey: key() });
    expect(low.sale.grossProfit.toNumber()).toBe(100);
    // 1,000: pérdida de 500. Confirmar «debajo del piso» no basta; nunca se guarda una pérdida en silencio.
    await expect(recordSale(a(), { productId: p.id, unitPrice: "1000", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", belowFloorConfirmed: true, idempotencyKey: key() })).rejects.toThrow(/pierdes \$500/);
    const ok = await recordSale(a(), { productId: p.id, unitPrice: "1000", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", belowFloorConfirmed: true, lossConfirmed: true, idempotencyKey: key() });
    expect(ok.sale.grossProfit.toNumber()).toBe(-500);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { organizationId: orgId, action: "resale.sale.create", resourceId: ok.sale.id } });
    expect(JSON.stringify(log.metadata)).toMatch(/loss/i);
  });

  it("apartado: bloquea la pieza, vence, libera y deja auditoría", async () => {
    const p = await pricedProduct(1);
    const now = new Date();
    const { reservation } = await reserveProduct(a(), { productId: p.id, contactName: "Ana", hours: 2, idempotencyKey: key() }, now);
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("APARTADO");
    await expect(recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() })).rejects.toThrow(/disponibles/);
    await expect(reserveProduct(a(), { productId: p.id, idempotencyKey: key() })).rejects.toThrow(/disponibles/);
    const res = await expireReservations(new Date(now.getTime() + 3 * 3_600_000), { organizationId: orgId });
    expect(res.expired).toBeGreaterThanOrEqual(1);
    const fresh = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } });
    expect(fresh.quantityReserved).toBe(0);
    expect(fresh.status).toBe("DISPONIBLE");
    expect((await prisma.resaleReservation.findUniqueOrThrow({ where: { id: reservation.id } })).status).toBe("VENCIDO");
    expect(await prisma.auditLog.count({ where: { organizationId: orgId, action: "resale.reservation.expire", resourceId: reservation.id } })).toBe(1);
    await expect(releaseReservation(a(), reservation.id, "x")).rejects.toThrow(/ya no está activo/);
  });

  it("apartado convertido en venta y venta cancelada regresan stock correcto", async () => {
    const p = await pricedProduct(2);
    const { reservation } = await reserveProduct(a(), { productId: p.id, idempotencyKey: key() });
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "WHATSAPP", paymentMethod: "TRANSFERENCIA", reservationId: reservation.id, idempotencyKey: key() });
    let fresh = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } });
    expect([fresh.quantityOnHand, fresh.quantityReserved]).toEqual([1, 0]);
    await cancelSale(a(), sale.id, "Se arrepintió");
    fresh = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } });
    expect(fresh.quantityOnHand).toBe(2);
    await expect(cancelSale(a(), sale.id, "otra vez")).rejects.toThrow(/ya estaba cancelada/);
  });

  it("no baja la cantidad por debajo de lo apartado", async () => {
    const p = await pricedProduct(2);
    await reserveProduct(a(), { productId: p.id, quantity: 2, idempotencyKey: key() });
    await expect(updateProduct(a(), p.id, { quantity: 1 })).rejects.toThrow(/apartado/);
  });

  it("aislamiento: otra organización no ve ni vende el producto", async () => {
    const p = await pricedProduct(1);
    const other = { orgId: otherOrgId, userId: null };
    await expect(recordSale(other, { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() })).rejects.toThrow(/no encontrado/);
    await expect(reserveProduct(other, { productId: p.id, idempotencyKey: key() })).rejects.toThrow();
    await expect(updateProduct(other, p.id, { title: "hack" })).rejects.toThrow(/no encontrado/);
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } })).quantityOnHand).toBe(1);
  });
});

describe("Reventa — resumen y respuestas", () => {
  it("el resumen suma ventas y ganancia sin fórmulas", async () => {
    const { resaleSummary } = await import("./summary");
    const s = await resaleSummary(orgId, { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 60_000) });
    expect(s.salesCount).toBeGreaterThan(0);
    const sales = await prisma.resaleSale.findMany({ where: { organizationId: orgId, status: "CONFIRMADA" } });
    const profit = sales.reduce((n, x) => n + x.grossProfit.toNumber(), 0);
    expect(Number(s.profit)).toBe(profit);
  });

  it("oferta debajo del piso queda escalada con tarea y la respuesta no revela el piso", async () => {
    const { createInquiry, suggestReplies } = await import("./replies");
    const p = await pricedProduct(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Luis" });
    const r = await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "1200" });
    expect(r.escalated).toBe(true);
    expect(r.taskId).toBeTruthy();
    expect(r.replies.every((x) => x.ok)).toBe(true);
    expect(r.replies.map((x) => x.body).join(" ")).not.toMatch(/1,649|1,500/);
    const offer = await prisma.resaleOffer.findFirstOrThrow({ where: { inquiryId: inq.id } });
    expect(offer.status).toBe("ESCALADA");
    expect(offer.belowFloor).toBe(true);
  });
});

describe("Reventa — ganancia mínima por producto", () => {
  it("la del producto manda sobre la general; vacía usa la general", async () => {
    const special = await createProduct(a(), { title: "Pieza con poca ganancia", condition: "NUEVO_CON_ETIQUETA", categoryKind: "MODA_MARCA", quantity: 1, unitCost: "1000", minProfitMxn: "50", identificationConfirmed: true });
    const r1 = await researchPrice(a(), special.id, [{ sourceType: "TIENDA_OFICIAL", sourceName: "Tienda", observedPrice: "2000", condition: "NUEVO_CON_ETIQUETA" }]);
    expect(r1.calc.profitableFloor?.toNumber()).toBe(1050);
    const normal = await createProduct(a(), { title: "Pieza normal", condition: "NUEVO_CON_ETIQUETA", categoryKind: "MODA_MARCA", quantity: 1, unitCost: "1000", identificationConfirmed: true });
    const r2 = await researchPrice(a(), normal.id, [{ sourceType: "TIENDA_OFICIAL", sourceName: "Tienda", observedPrice: "2000", condition: "NUEVO_CON_ETIQUETA" }]);
    expect(r2.calc.profitableFloor?.toNumber()).toBe(1149);
    await updateProduct(a(), normal.id, { minProfitMxn: "300" });
    const { currentCalculation } = await import("./inventory");
    expect((await currentCalculation(orgId, normal.id)).calc.profitableFloor?.toNumber()).toBe(1300);
    await updateProduct(a(), normal.id, { minProfitMxn: null });
    expect((await currentCalculation(orgId, normal.id)).calc.profitableFloor?.toNumber()).toBe(1149);
  });
});

describe("Reventa — interesados ligados al CRM", () => {
  it("sin CRM no crea leads; con CRM crea o reutiliza y deja notas sin costo ni piso", async () => {
    const { createInquiry } = await import("./replies");
    const p = await pricedProduct(2);
    await prisma.organizationModule.deleteMany({ where: { organizationId: orgId, module: "CRM" } });
    const noCrm = await createInquiry(a(), { productId: p.id, contactName: "Sin CRM", contactPhone: "8110000001" });
    expect(noCrm.leadId).toBeNull();

    await prisma.organizationModule.upsert({ where: { organizationId_module: { organizationId: orgId, module: "CRM" } }, create: { organizationId: orgId, module: "CRM", status: "ACTIVE", source: "ADMIN_GRANTED" }, update: { status: "ACTIVE" } });
    const q1 = await createInquiry(a(), { productId: p.id, contactName: "Ana López", contactPhone: "+52 81 1234 5678" });
    expect(q1.leadId).toBeTruthy();
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: q1.leadId! } });
    expect(lead.source).toBe("reventa");
    expect(lead.phoneKey).toBe("8112345678");
    // Mismo teléfono en otro formato → mismo Lead.
    await expect(createInquiry(a(), { productId: p.id, contactName: "Ana", contactPhone: "811-234-5678" }))
      .rejects.toMatchObject({ contact: { id: q1.leadId, name: "Ana López" } });
    const q2 = await createInquiry(a(), { productId: p.id, contactName: "Ana", contactPhone: "811-234-5678", contactChoice: { id: q1.leadId!, name: "Ana López", decision: "use" } });
    expect(q2.leadId).toBe(q1.leadId);
    expect(q2.contactName).toBe("Ana López");

    const renamed = await createInquiry(a(), { productId: p.id, contactName: "  Ana   María  ", contactPhone: "811-234-5678", contactChoice: { id: q1.leadId!, name: "Ana López", decision: "rename" } });
    expect(renamed.contactName).toBe("Ana María");
    expect(await prisma.lead.findUnique({ where: { id: q1.leadId! } })).toMatchObject({ name: "Ana María" });

    const n1 = await createInquiry(a(), { productId: p.id, contactName: "Pedro Marketplace" });
    const n2 = await createInquiry(a(), { productId: p.id, contactName: "pedro marketplace" });
    expect(n1.leadId).toBeTruthy();
    expect(n2.leadId).toBe(n1.leadId);

    // Apartado y venta desde el interesado: el Lead pasa a la reservación y a la venta, con notas.
    const { reservation } = await reserveProduct(a(), { productId: p.id, inquiryId: q1.id, idempotencyKey: key() });
    expect(reservation.leadId).toBe(q1.leadId);
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "WHATSAPP", paymentMethod: "EFECTIVO", reservationId: reservation.id, idempotencyKey: key() });
    expect(sale.leadId).toBe(q1.leadId);
    const notes = await prisma.note.findMany({ where: { leadId: q1.leadId! }, orderBy: { createdAt: "asc" } });
    expect(notes.map((n) => n.content).join(" | ")).toMatch(/preguntó[\s\S]*apartó[\s\S]*compró/);
    expect(notes.map((n) => n.content).join(" ")).not.toMatch(/1,649|1,500|costo|piso|ganancia/i);
  });
});
