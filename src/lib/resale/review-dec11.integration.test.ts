// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestPipelineStages, createTestUser } from "@/test/helpers";
import { approvePrice, cancelSale, createProduct, deleteProduct, recordSale, releaseReservation, researchPrice, reserveProduct, saveResaleSettings } from "./inventory";
import { createInquiry, markOfferAttended, setInquiryStatus, suggestReplies } from "./replies";

/**
 * Pruebas de la revisión funcional del 11-dic: venta sin precio, pérdida, sobreprecio con evidencia, CRM
 * que avanza con Reventa (etapa, tareas, notas), alertas que se limpian y deshacer que restaura.
 */
let orgId = "";
let userId = "";
const a = () => ({ orgId, userId });
const key = () => `k_${Math.random().toString(36).slice(2, 12)}`;
const today = () => new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  orgId = (await createTestOrg("Reventa 11dic")).id; // ya trae el módulo CRM
  userId = (await createTestUser(orgId, "OWNER", "reventa11")).id;
  await createTestPipelineStages(orgId);
  await saveResaleSettings(a(), { minProfitMxn: "149", reservationHours: 24 });
});

afterAll(async () => {
  await prisma.resaleProduct.deleteMany({ where: { organizationId: orgId } });
  await prisma.resaleSale.deleteMany({ where: { organizationId: orgId } });
  await cleanupOrg(orgId);
});

async function product(qty = 1, cost = "1500", newPrice = "3200") {
  const p = await createProduct(a(), { title: "Bolsa Coach Nolita 19", brand: "Coach", condition: "NUEVO_CON_ETIQUETA", categoryKind: "MODA_MARCA", quantity: qty, unitCost: cost, identificationConfirmed: true });
  await researchPrice(a(), p.id, [{ sourceType: "TIENDA_OFICIAL", sourceName: "Tienda oficial", observedPrice: newPrice, condition: "NUEVO_CON_ETIQUETA" }]);
  return p;
}
async function priced(qty = 1) {
  const p = await product(qty);
  await approvePrice(a(), p.id, { listPrice: "2849", floorPrice: "1649", steps: ["2249"] });
  return p;
}
const stageOf = async (opportunityId: string | null) => {
  if (!opportunityId) return null;
  const o = await prisma.opportunity.findUniqueOrThrow({ where: { id: opportunityId }, include: { pipelineStage: true } });
  return o.pipelineStage.leadStatus;
};

describe("P0 — venta y precio", () => {
  it("no deja registrar una venta sin precio aprobado", async () => {
    const p = await product();
    await expect(recordSale(a(), { productId: p.id, unitPrice: "2500", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() })).rejects.toThrow(/aprueba el precio/);
    expect(await prisma.resaleSale.count({ where: { organizationId: orgId, items: { some: { productId: p.id } } } })).toBe(0);
  });

  it("más caro que nuevo exige motivo, fuente, fecha reciente y explicación, y queda auditado", async () => {
    const p = await product(1, "250", "349");
    await expect(approvePrice(a(), p.id, { listPrice: "399", floorPrice: "399", confirmedManual: true })).rejects.toThrow(/más caro que nuevo/);
    const base = { reason: "AGOTADO_EN_TIENDA" as const, source: "Sephora en línea", checkedOn: today(), explanation: "Está agotado en todas las tiendas de Monterrey" };
    await expect(approvePrice(a(), p.id, { listPrice: "399", floorPrice: "399", confirmedManual: true, scarcity: { ...base, source: "x" } })).rejects.toThrow(/dónde lo comprobaste/);
    await expect(approvePrice(a(), p.id, { listPrice: "399", floorPrice: "399", confirmedManual: true, scarcity: { ...base, checkedOn: "2020-01-01" } })).rejects.toThrow(/30 días/);
    await expect(approvePrice(a(), p.id, { listPrice: "399", floorPrice: "399", confirmedManual: true, scarcity: { ...base, explanation: "agotado" } })).rejects.toThrow(/Explica/);
    const ok = await approvePrice(a(), p.id, { listPrice: "399", floorPrice: "399", confirmedManual: true, scarcity: base });
    expect(ok.price.overrideReason).toMatch(/Más caro que nuevo/);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { organizationId: orgId, resourceId: p.id, action: { startsWith: "resale.price" } }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(log.metadata)).toContain("Sephora en línea");
  });

  it("sin escalones capturados se arma una escalera entre publicado y piso", async () => {
    const p = await product();
    const r = await approvePrice(a(), p.id, { listPrice: "2849", floorPrice: "1649" });
    const steps = (r.price.negotiationSteps as string[]).map(Number);
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((s) => s > 1649 && s < 2849)).toBe(true);
  });
});

describe("P1 — CRM avanza con Reventa y los estados se limpian", () => {
  it("interesado → oferta escalada → apartado → venta → deshacer, con etapa, tareas y notas", async () => {
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "PRUEBA Interesada", contactPhone: "81 5555 0101" });
    expect(inq.leadId).toBeTruthy();
    const leadId = inq.leadId!;
    let fresh = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } });
    expect(await stageOf(fresh.opportunityId)).toBe("CONTACTED");

    // Oferta debajo del piso: escala con tarea en la ficha del contacto; la oportunidad pasa a «Calificado».
    const r = await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "1200" });
    expect(r.escalated).toBe(true);
    const offerTask = await prisma.task.findUniqueOrThrow({ where: { id: r.taskId! } });
    expect(offerTask.leadId).toBe(leadId);
    fresh = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } });
    expect(await stageOf(fresh.opportunityId)).toBe("QUALIFIED");
    // La contraoferta usa la escalera aprobada (2,249), nunca el piso.
    expect(r.replies.map((x) => x.body).join(" ")).toContain("2,249");

    // Apartado: tarea «cobrar y entregar» con vencimiento = fin del apartado; etapa «Propuesta».
    const { reservation } = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, contactName: "PRUEBA Interesada", idempotencyKey: key() });
    expect(reservation.taskId).toBeTruthy();
    const holdTask = await prisma.task.findUniqueOrThrow({ where: { id: reservation.taskId! } });
    expect(holdTask.leadId).toBe(leadId);
    expect(holdTask.dueAt?.getTime()).toBe(reservation.expiresAt.getTime());
    expect(await stageOf(fresh.opportunityId)).toBe("PROPOSAL");

    // Venta desde el apartado: oferta escalada resuelta, tareas completadas, oportunidad ganada, nota con folio.
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "WHATSAPP", paymentMethod: "EFECTIVO", reservationId: reservation.id, idempotencyKey: key() });
    expect((await prisma.resaleOffer.findFirstOrThrow({ where: { inquiryId: inq.id } })).status).not.toBe("ESCALADA");
    expect((await prisma.task.findUniqueOrThrow({ where: { id: holdTask.id } })).status).toBe("DONE");
    expect((await prisma.task.findUniqueOrThrow({ where: { id: offerTask.id } })).status).not.toBe("OPEN");
    expect(await stageOf(fresh.opportunityId)).toBe("WON");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).status).toBe("WON");
    expect((await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } })).status).toBe("VENDIDO");

    // Deshacer: el interesado vuelve a donde estaba antes del apartado (había ofrecido → «Calificado»), la
    // oportunidad se reabre y el contacto deja de estar «Ganado» (ronda 3: ya no se queda en «Propuesta»).
    await cancelSale(a(), sale.id, "Me equivoqué al registrarla");
    const back = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } });
    expect(back.status).toBe("OFERTO");
    expect(await stageOf(back.opportunityId)).toBe("QUALIFIED");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).status).toBe("QUALIFIED");
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("DISPONIBLE");

    const notes = (await prisma.note.findMany({ where: { leadId }, orderBy: { createdAt: "asc" } })).map((n) => n.content);
    const all = notes.join(" | ");
    expect(all).toMatch(/ofreció \$1,200/);
    expect(all).toMatch(/apartó/);
    expect(all).toContain(sale.folio);
    expect(all).toMatch(/se deshizo la venta/);
    expect(all).not.toMatch(/1,649|1,500|costo|piso|ganancia/i);
    // Sin notas duplicadas.
    expect(new Set(notes).size).toBe(notes.length);
  });

  it("«Ya le contesté» quita la alerta de la oferta y cierra su tarea; no se puede repetir", async () => {
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Oferta baja" });
    const r = await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "1000" });
    const offer = await prisma.resaleOffer.findFirstOrThrow({ where: { inquiryId: inq.id, status: "ESCALADA" } });
    await markOfferAttended(a(), offer.id);
    expect((await prisma.resaleOffer.findUniqueOrThrow({ where: { id: offer.id } })).status).not.toBe("ESCALADA");
    expect((await prisma.task.findUniqueOrThrow({ where: { id: r.taskId! } })).status).not.toBe("OPEN");
    await expect(markOfferAttended(a(), offer.id)).rejects.toThrow(/ya estaba atendida/);
  });

  it("una oferta nueva reemplaza la alerta anterior del mismo interesado", async () => {
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Dos ofertas" });
    await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "1000" });
    await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "1100" });
    expect(await prisma.resaleOffer.count({ where: { inquiryId: inq.id, status: "ESCALADA" } })).toBe(1);
  });

  it("«No compró» cierra la oferta y deja la oportunidad perdida", async () => {
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "No compra", contactPhone: "81 5555 0202" });
    await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "900" });
    await setInquiryStatus(a(), inq.id, "NO_COMPRO");
    const fresh = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } });
    expect(await stageOf(fresh.opportunityId)).toBe("LOST");
    expect(await prisma.resaleOffer.count({ where: { inquiryId: inq.id, status: "ESCALADA" } })).toBe(0);
  });

  it("liberar un apartado cierra su tarea y regresa la oportunidad a interesado", async () => {
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Libera", contactPhone: "81 5555 0303" });
    const { reservation } = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, idempotencyKey: key() });
    await releaseReservation(a(), reservation.id, "No vino");
    expect((await prisma.task.findUniqueOrThrow({ where: { id: reservation.taskId! } })).status).toBe("DONE");
    const fresh = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } });
    expect(fresh.status).toBe("INTERESADO");
    expect(await stageOf(fresh.opportunityId)).toBe("CONTACTED");
  });

  it("dos apartados simultáneos de la última pieza: solo uno gana", async () => {
    const p = await priced(1);
    const results = await Promise.allSettled([
      reserveProduct(a(), { productId: p.id, contactName: "Uno", idempotencyKey: key() }),
      reserveProduct(a(), { productId: p.id, contactName: "Dos", idempotencyKey: key() }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } })).quantityReserved).toBe(1);
  });

  it("deshacer una venta de mercado quita el aviso pendiente de Marketplace", async () => {
    const { registerMarketplaceListing } = await import("./marketplace");
    const p = await priced(1);
    await registerMarketplaceListing(a(), p.id, "https://www.facebook.com/marketplace/item/123456789012345/");
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    expect(await prisma.resaleChannelListing.count({ where: { productId: p.id, needsManualUpdate: true } })).toBe(1);
    await cancelSale(a(), sale.id, "Me equivoqué al registrarla");
    expect(await prisma.resaleChannelListing.count({ where: { productId: p.id, needsManualUpdate: true } })).toBe(0);
    expect(await prisma.task.count({ where: { organizationId: orgId, status: "OPEN", title: { contains: "Marca vendida en Marketplace" } } })).toBe(0);
  });

  it("borrar un producto funciona y no deja borrarlo con apartado activo", async () => {
    const p = await priced(1);
    const { reservation } = await reserveProduct(a(), { productId: p.id, idempotencyKey: key() });
    await expect(deleteProduct(a(), p.id)).rejects.toThrow(/Libera los apartados/);
    await releaseReservation(a(), reservation.id, "x");
    await deleteProduct(a(), p.id);
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } })).deletedAt).not.toBeNull();
  });
});

describe("Ronda 2 — estados, CRM y evidencia", () => {
  it("la plantilla de descripción funciona aunque el nombre traiga números (año, modelo)", async () => {
    const { generateListingDescription } = await import("./description");
    const p = await createProduct(a(), { title: "PRUEBA 2026-12-11 Bolsa foto Coach Nolita 19", brand: "Coach", condition: "NUEVO_CON_ETIQUETA", categoryKind: "MODA_MARCA", quantity: 1, unitCost: "2750", identificationConfirmed: true });
    await researchPrice(a(), p.id, [{ sourceType: "TIENDA_OFICIAL", sourceName: "Coach", observedPrice: "3200", condition: "NUEVO_CON_ETIQUETA" }]);
    await approvePrice(a(), p.id, { listPrice: "2999", floorPrice: "2899", confirmedManual: true });
    const started = Date.now();
    const r = await generateListingDescription(a(), p.id);
    expect(Date.now() - started).toBeLessThan(9_000);
    expect(r.text).toContain("$2,999");
    expect(r.text).not.toMatch(/2,750|2,899|ella|tuya/);
  });

  it("apartar → liberar → apartar: nota nueva, una sola tarea y contacto alineado con la oportunidad", async () => {
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Ronda dos", contactPhone: "81 5555 0404" });
    const leadId = inq.leadId!;
    const first = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, contactName: "Ronda dos", idempotencyKey: key() });
    await releaseReservation(a(), first.reservation.id, "No vino");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).status).toBe("CONTACTED");
    const second = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, contactName: "Ronda dos", idempotencyKey: key() });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).status).toBe("PROPOSAL");
    const holdTasks = await prisma.task.findMany({ where: { leadId, title: { startsWith: "Reventa: cobrar y entregar" } } });
    expect(holdTasks).toHaveLength(1);
    expect(holdTasks[0].status).toBe("OPEN");
    expect(second.reservation.taskId).toBe(holdTasks[0].id);
    const holdNotes = await prisma.note.count({ where: { leadId, content: { contains: "apartó" } } });
    expect(holdNotes).toBe(2);
  });

  it("deshacer una venta ya marcada vendida en Marketplace pide reactivarla y «Ya la reactivé» la cierra", async () => {
    const { registerMarketplaceListing, markListingUpdated } = await import("./marketplace");
    const p = await priced(1);
    const listing = await registerMarketplaceListing(a(), p.id, "https://www.facebook.com/marketplace/item/223456789012345/");
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    await markListingUpdated(a(), listing.id, "VENDIDA");
    await cancelSale(a(), sale.id, "Me equivoqué al registrarla");
    const l = await prisma.resaleChannelListing.findUniqueOrThrow({ where: { id: listing.id } });
    expect(l.status).toBe("VENDIDA");
    expect(l.needsManualUpdate).toBe(true);
    expect(await prisma.task.count({ where: { organizationId: orgId, status: "OPEN", title: { startsWith: "Reactiva en Marketplace" } } })).toBe(1);
    await markListingUpdated(a(), listing.id, "ACTIVA");
    expect((await prisma.resaleChannelListing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe("ACTIVA");
    expect(await prisma.task.count({ where: { organizationId: orgId, status: "OPEN", title: { startsWith: "Reactiva en Marketplace" } } })).toBe(0);
  });

  it("Inicio cuenta solo ofertas de interesados activos (igual que la pestaña Interesados)", async () => {
    const { resaleSummary } = await import("./summary");
    const range = { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 60_000) };
    const before = (await resaleSummary(orgId, range)).escalatedOffers;
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Cuenta" });
    await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "1000" });
    expect((await resaleSummary(orgId, range)).escalatedOffers).toBe(before + 1);
    // Un dato viejo inconsistente (interesado cerrado con oferta todavía «escalada») ya no se cuenta.
    await prisma.resaleInquiry.update({ where: { id: inq.id }, data: { status: "NO_COMPRO" } });
    expect((await resaleSummary(orgId, range)).escalatedOffers).toBe(before);
  });

  it("producto agotado: no acepta interesados, precio, enlace ni descripción nuevos", async () => {
    const { registerMarketplaceListing } = await import("./marketplace");
    const { generateListingDescription } = await import("./description");
    const p = await priced(1);
    await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    await expect(createInquiry(a(), { productId: p.id, contactName: "Tarde" })).rejects.toThrow(/ya no tiene piezas/);
    await expect(approvePrice(a(), p.id, { listPrice: "2700", floorPrice: "1700" })).rejects.toThrow(/ya no tiene piezas/);
    await expect(registerMarketplaceListing(a(), p.id, "https://www.facebook.com/marketplace/item/323456789012345/")).rejects.toThrow(/ya no tiene piezas/);
    await expect(generateListingDescription(a(), p.id)).rejects.toThrow(/ya no tiene piezas/);
  });

  it("más caro que nuevo rechaza evidencia basura repetida", async () => {
    const p = await product(1, "250", "349");
    const junk = { reason: "AGOTADO_EN_TIENDA" as const, source: "asdasdasdasd", checkedOn: today(), explanation: "aaaaaaaaaaaaaaaaaaaaaaaaa" };
    await expect(approvePrice(a(), p.id, { listPrice: "399", floorPrice: "399", confirmedManual: true, scarcity: junk })).rejects.toThrow(/dónde lo comprobaste/);
    await expect(approvePrice(a(), p.id, { listPrice: "399", floorPrice: "399", confirmedManual: true, scarcity: { ...junk, source: "Sephora en línea", explanation: "agotado agotado agotado agotado agotado" } })).rejects.toThrow(/Explica/);
  });
});

describe("Ronda 3 — contacto, descripción, oferta, agotado y CRM inverso", () => {
  it("«Ver contacto» siempre apunta a un contacto vigente: fusionado → el que se conservó; borrado → se vuelve a ligar", async () => {
    const { healInquiryLeads } = await import("./crm");
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Ana Prueba R3", contactPhone: "81 5555 0505" });
    expect(inq.contactName).toBe("Ana Prueba R3");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: inq.leadId! } });
    expect(lead.name).toBe("Ana Prueba R3");
    // Fusión hecha antes de la corrección (sin mover lo de Reventa): el interesado apunta al contacto borrado.
    const primary = await prisma.lead.create({ data: { organizationId: orgId, name: "Ana (principal)", phone: "8155550505", phoneKey: "8155550505x" } });
    await prisma.lead.update({ where: { id: lead.id }, data: { deletedAt: new Date() } });
    await prisma.auditLog.create({ data: { organizationId: orgId, userId, action: "lead.merge", resource: "Lead", resourceId: primary.id, metadata: { mergedFromId: lead.id } } });
    const healed = await healInquiryLeads(orgId, userId, [{ id: inq.id, leadId: lead.id, contactName: inq.contactName }]);
    expect(healed.get(inq.id)).toBe(primary.id);
    expect((await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } })).leadId).toBe(primary.id);
    // Contacto borrado (sin fusión): se liga a uno vigente con su nombre y teléfono.
    await prisma.lead.update({ where: { id: primary.id }, data: { deletedAt: new Date() } });
    const again = await healInquiryLeads(orgId, userId, [{ id: inq.id, leadId: primary.id, contactName: inq.contactName }]);
    const fresh = again.get(inq.id)!;
    expect(fresh).toBeTruthy();
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: fresh } })).deletedAt).toBeNull();
  });

  it("la descripción del alta se guarda; una nueva no la reemplaza hasta confirmarla; con otro precio queda desactualizada", async () => {
    const { generateListingDescription, saveListingDescription, savedDescriptionState } = await import("./description");
    const p = await priced(1);
    const first = await generateListingDescription(a(), p.id, { saveIfEmpty: true });
    expect(first.saved).toBe(true);
    const second = await generateListingDescription(a(), p.id, { variant: 1, saveIfEmpty: true });
    expect(second.saved).toBe(false);
    let prod = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } });
    expect(prod.listingDescription).toBe(first.text);
    await saveListingDescription(a(), p.id, second.text);
    prod = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } });
    expect(prod.listingDescription).toBe(second.text);
    await expect(saveListingDescription(a(), p.id, "Bolsa linda, me costó $1,500, la dejo en $2,849")).rejects.toThrow(/no debe ver el cliente/);
    const price = await prisma.resaleApprovedPrice.findFirstOrThrow({ where: { productId: p.id, supersededAt: null } });
    expect(savedDescriptionState(prod, price)?.stale).toBe(false);
    expect(savedDescriptionState(prod, { listPrice: new (await import("@prisma/client")).Prisma.Decimal(2600), floorPrice: price.floorPrice })?.stale).toBe(true);
  });

  it("oferta debajo del piso: la respuesta sugerida es una contraoferta de la escalera, sin piso ni costo, y queda guardada", async () => {
    const p = await product(1, "2750", "3200");
    await approvePrice(a(), p.id, { listPrice: "2999", floorPrice: "2900", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Oferta R3" });
    const r = await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "2500" });
    expect(r.escalated).toBe(true);
    const counter = r.replies.find((x) => x.ok && /2,949/.test(x.body));
    expect(counter).toBeTruthy();
    expect(r.replies.map((x) => x.body).join(" ")).not.toMatch(/2,900|2,750/);
    const stored = await prisma.resaleSuggestedReply.findMany({ where: { inquiryId: inq.id } });
    expect(stored.some((x) => x.body.includes("2,949") && x.status === "LISTA")).toBe(true);
  });

  it("al agotarse, los demás interesados se cierran y al deshacer la venta se reabren", async () => {
    const p = await priced(1);
    const buyer = await createInquiry(a(), { productId: p.id, contactName: "Compradora R3", contactPhone: "81 5555 0606" });
    const other = await createInquiry(a(), { productId: p.id, contactName: "Otra R3", contactPhone: "81 5555 0707" });
    await suggestReplies(a(), { productId: p.id, inquiryId: other.id, intent: "OFERTA", customerOffer: "1000" });
    const { reservation } = await reserveProduct(a(), { productId: p.id, inquiryId: buyer.id, idempotencyKey: key() });
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "WHATSAPP", paymentMethod: "EFECTIVO", reservationId: reservation.id, idempotencyKey: key() });
    let o = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: other.id } });
    expect(o.status).toBe("NO_COMPRO");
    expect(await stageOf(o.opportunityId)).toBe("LOST");
    expect(await prisma.resaleOffer.count({ where: { inquiryId: other.id, status: "ESCALADA" } })).toBe(0);
    await cancelSale(a(), sale.id, "Me equivoqué al registrarla");
    o = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: other.id } });
    expect(o.status).toBe("OFERTO");
    expect(await stageOf(o.opportunityId)).toBe("QUALIFIED");
  });

  it("flujo completo: oferta → apartado → liberar → apartar → vender → deshacer deja CRM, tareas y producto consistentes", async () => {
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Flujo R3", contactPhone: "81 5555 0808" });
    const leadId = inq.leadId!;
    const opp = async () => stageOf((await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } })).opportunityId);
    const leadStatus = async () => (await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).status;
    await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "2400" });
    expect(await opp()).toBe("QUALIFIED");
    const h1 = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, idempotencyKey: key() });
    expect(await opp()).toBe("PROPOSAL");
    await releaseReservation(a(), h1.reservation.id, "No vino");
    // Ya había ofrecido: regresa a «Calificado» (no se queda en «Propuesta»), igual que el contacto.
    expect(await opp()).toBe("QUALIFIED");
    expect(await leadStatus()).toBe("QUALIFIED");
    expect((await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } })).status).toBe("OFERTO");
    const h2 = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, idempotencyKey: key() });
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "WHATSAPP", paymentMethod: "EFECTIVO", reservationId: h2.reservation.id, idempotencyKey: key() });
    expect(await opp()).toBe("WON");
    await cancelSale(a(), sale.id, "Me equivoqué al registrarla");
    expect(await opp()).toBe("QUALIFIED");
    expect(await leadStatus()).toBe("QUALIFIED");
    const holdTask = await prisma.task.findUniqueOrThrow({ where: { id: h2.reservation.taskId! } });
    expect(holdTask.status).toBe("CANCELLED");
    expect(holdTask.description).toMatch(/Se deshizo la venta/);
    const prod = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } });
    expect(prod.status).toBe("DISPONIBLE");
    expect(prod.quantityReserved).toBe(0);
  });
});

describe("Ronda 4 — sin duplicados, apartado confirmado y CRM reconciliado", () => {
  it("la misma persona (mismo teléfono) en el mismo producto es un solo interesado y una sola oportunidad, aunque aparte, libere y vuelva a apartar", async () => {
    const p = await product(1, "2750", "3200");
    await approvePrice(a(), p.id, { listPrice: "2999", floorPrice: "2900", confirmedManual: true });
    const first = await createInquiry(a(), { productId: p.id, contactName: "María Prueba R4", contactPhone: "81 5555 1010" });
    expect(first.contactName).toBe("María Prueba R4");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: first.leadId! } })).name).toBe("María Prueba R4");
    await suggestReplies(a(), { productId: p.id, inquiryId: first.id, intent: "OFERTA", customerOffer: "2500" });
    // El apartado lleva precio acordado; debajo del piso se rechaza.
    await expect(reserveProduct(a(), { productId: p.id, inquiryId: first.id, agreedPrice: "2500", idempotencyKey: key() })).rejects.toThrow(/debajo de tu piso/);
    const h1 = await reserveProduct(a(), { productId: p.id, inquiryId: first.id, agreedPrice: "2999", idempotencyKey: key() });
    await releaseReservation(a(), h1.reservation.id, "No vino");
    // Segundo apartado desde «Apartar» del producto con el mismo teléfono en otro formato: reutiliza la fila.
    const again = await createInquiry(a(), { productId: p.id, contactName: "María Prueba R4", contactPhone: "815-555-1010" });
    expect(again.id).toBe(first.id);
    const h2 = await reserveProduct(a(), { productId: p.id, inquiryId: again.id, agreedPrice: "2999", idempotencyKey: key() });
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2999", channel: "WHATSAPP", paymentMethod: "EFECTIVO", reservationId: h2.reservation.id, idempotencyKey: key() });
    await cancelSale(a(), sale.id, "Me equivoqué al registrarla");
    const rows = await prisma.resaleInquiry.findMany({ where: { productId: p.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("OFERTO");
    const opps = await prisma.opportunity.findMany({ where: { leadId: first.leadId!, title: { contains: p.title } } });
    expect(opps).toHaveLength(1);
    expect(opps[0].closedAt).toBeNull();
  });

  it("dos altas simultáneas de la misma persona no crean dos filas", async () => {
    const p = await priced(1);
    const [x, y] = await Promise.all([
      createInquiry(a(), { productId: p.id, contactName: "Doble Toque", contactPhone: "81 5555 1111" }),
      createInquiry(a(), { productId: p.id, contactName: "Doble Toque", contactPhone: "81 5555 1111" }),
    ]);
    expect(x.id).toBe(y.id);
    expect(await prisma.resaleInquiry.count({ where: { productId: p.id } })).toBe(1);
  });

  it("«no compró» y vuelve a preguntar: se reactiva la misma fila", async () => {
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Vuelve", contactPhone: "81 5555 1212" });
    await setInquiryStatus(a(), inq.id, "NO_COMPRO");
    const back = await createInquiry(a(), { productId: p.id, contactName: "Vuelve", contactPhone: "8155551212" });
    expect(back.id).toBe(inq.id);
    expect(back.status).toBe("INTERESADO");
    expect(await stageOf(back.opportunityId)).toBe("CONTACTED");
  });

  it("datos viejos: dos filas de la misma persona se juntan en una y queda una sola oportunidad", async () => {
    const { mergeDuplicateInquiries } = await import("./crm");
    const p = await priced(1);
    const one = await createInquiry(a(), { productId: p.id, contactName: "Legado", contactPhone: "81 5555 1313" });
    // Fila duplicada como las de antes de la ronda 4 (misma persona, otra oportunidad abierta).
    // (Desde la ronda 5 el flujo normal ya reutiliza la oportunidad abierta, así que la repetida se crea a mano.)
    const stages = await prisma.pipelineStage.findMany({ where: { organizationId: orgId }, orderBy: { order: "asc" } });
    const proposal = stages.find((st) => st.leadStatus === "PROPOSAL")!;
    const extraOpp = await prisma.opportunity.create({ data: { organizationId: orgId, leadId: one.leadId!, pipelineStageId: proposal.id, title: `Reventa: ${p.title}`, tags: ["reventa"] } });
    await prisma.resaleInquiry.create({ data: { organizationId: orgId, productId: p.id, contactName: "Legado", leadId: one.leadId, status: "INTERESADO", opportunityId: extraOpp.id } });
    const before = await prisma.opportunity.count({ where: { leadId: one.leadId!, closedAt: null } });
    expect(before).toBe(2);
    const merged = await mergeDuplicateInquiries(orgId, userId, p.id);
    expect(merged).toBe(1);
    expect(await prisma.resaleInquiry.count({ where: { productId: p.id } })).toBe(1);
    expect(await prisma.opportunity.count({ where: { leadId: one.leadId!, closedAt: null } })).toBe(1);
  });

  it("datos viejos: la oportunidad que se quedó en «Propuesta» sin apartado se corrige", async () => {
    const { reconcileInquiryCrm, syncInquiryToCrm } = await import("./crm");
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Ana Vieja", contactPhone: "81 5555 1414" });
    await syncInquiryToCrm(orgId, userId, inq.id, "APARTADO"); // estado viejo inconsistente
    expect(await stageOf((await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } })).opportunityId)).toBe("PROPOSAL");
    const fixed = await reconcileInquiryCrm(orgId, userId, { productId: p.id });
    expect(fixed).toBeGreaterThanOrEqual(1);
    expect(await stageOf((await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } })).opportunityId)).toBe("CONTACTED");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: inq.leadId! } })).status).toBe("CONTACTED");
  });
});

describe("Ronda 5 — identidad única en la base, anticipo y aceptación completa", () => {
  it("prueba de aceptación: misma persona en todo el flujo = una interesada, un contacto y una oportunidad", async () => {
    const p = await product(1, "2750", "3200");
    await approvePrice(a(), p.id, { listPrice: "2999", floorPrice: "2900", confirmedManual: true });
    // 1-2. Alta con teléfono y alta repetida: la reutiliza y lo dice.
    const one = await createInquiry(a(), { productId: p.id, contactName: "PRUEBA R5 María José", contactPhone: "81 9999 0013" });
    expect(one.reused).toBe(false);
    const two = await createInquiry(a(), { productId: p.id, contactName: "PRUEBA R5 María José", contactPhone: "8199990013" });
    expect(two.reused).toBe(true);
    expect(two.id).toBe(one.id);
    // 3. Oferta debajo del piso: contraoferta visible, sin decir «apartado».
    const r = await suggestReplies(a(), { productId: p.id, inquiryId: one.id, intent: "OFERTA", customerOffer: "2500" });
    expect(r.replies.some((x) => x.ok && /2,949/.test(x.body))).toBe(true);
    expect(r.replies.map((x) => x.body).join(" ")).not.toMatch(/apartad/i);
    // 4. Apartar: precio acordado, anticipo y vencimiento; debajo del piso pide confirmación explícita.
    await expect(reserveProduct(a(), { productId: p.id, inquiryId: one.id, agreedPrice: "2500", idempotencyKey: key() })).rejects.toThrow(/debajo de tu piso/);
    await expect(reserveProduct(a(), { productId: p.id, inquiryId: one.id, agreedPrice: "2999", deposit: "4000", idempotencyKey: key() })).rejects.toThrow(/anticipo/);
    const h1 = await reserveProduct(a(), { productId: p.id, inquiryId: one.id, agreedPrice: "2999", deposit: "500", hours: 24, idempotencyKey: key() });
    expect(h1.reservation.agreedPrice?.toNumber()).toBe(2999);
    expect(h1.reservation.depositMxn?.toNumber()).toBe(500);
    // 5. Liberar y apartar desde el formulario genérico con el mismo teléfono (otro formato).
    await releaseReservation(a(), h1.reservation.id, "No vino");
    const generic = await createInquiry(a(), { productId: p.id, contactName: "PRUEBA R5 María José", contactPhone: "+52 81 9999 0013", channel: "MERCADO_FISICO" });
    expect(generic.id).toBe(one.id);
    const h2 = await reserveProduct(a(), { productId: p.id, inquiryId: generic.id, agreedPrice: "2850", belowFloorConfirmed: true, idempotencyKey: key() });
    // 6. Vender y deshacer.
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2850", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", reservationId: h2.reservation.id, belowFloorConfirmed: true, idempotencyKey: key() });
    await cancelSale(a(), sale.id, "Me equivoqué al registrarla");
    // 7. Una interesada, un contacto, una oportunidad abierta; historial consistente.
    const rows = await prisma.resaleInquiry.findMany({ where: { productId: p.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("OFERTO");
    expect(rows[0].contactPhoneKey).toBe("8199990013");
    const leads = await prisma.lead.findMany({ where: { organizationId: orgId, phoneKey: "8199990013", deletedAt: null } });
    expect(leads).toHaveLength(1);
    const opps = await prisma.opportunity.findMany({ where: { leadId: leads[0].id, tags: { has: "reventa" }, title: { contains: p.title } } });
    expect(opps).toHaveLength(1);
    expect(opps[0].closedAt).toBeNull();
    expect(rows[0].opportunityId).toBe(opps[0].id);
    const notes = (await prisma.note.findMany({ where: { leadId: leads[0].id }, orderBy: { createdAt: "asc" } })).map((n) => n.content).join(" | ");
    expect(notes).toMatch(/apartó .* en \$2,999, anticipo \$500/);
    expect(notes).not.toMatch(/2,900|2,750|piso|costo|ganancia/i);
    console.log(`IDS producto=${p.id} interesada=${rows[0].id} lead=${leads[0].id} oportunidad=${opps[0].id}`);
  });

  it("la base no permite dos filas de la misma persona (mismo teléfono) en el mismo producto", async () => {
    const p = await priced(1);
    const one = await createInquiry(a(), { productId: p.id, contactName: "Única", contactPhone: "81 9999 0101" });
    await expect(prisma.resaleInquiry.create({ data: { organizationId: orgId, productId: p.id, contactName: "Única", contactPhoneKey: one.contactPhoneKey } })).rejects.toThrow();
  });

  it("la descripción no repite el color si ya viene en el nombre («café café»)", async () => {
    const { templateDescription } = await import("./description");
    const { buildListingText } = await import("./marketplace");
    const text = templateDescription({ title: "Bolsa café", brand: "Coach", variant: "café", condition: "USADO_BUENO", description: null, accessories: null, defects: null, authenticityVerified: false, listPrice: "999" }, 0);
    expect(text.match(/café/gi)).toHaveLength(1);
    const listing = buildListingText({ title: "Bolsa café", brand: "Coach", variant: "café", condition: "USADO_BUENO", description: null, accessories: null, defects: null } as never, "999");
    expect(listing.title.match(/café/gi)).toHaveLength(1);
  });
});

describe("Ronda 6 — precio estable al deshacer, estado actual, una oportunidad por interesada y textos", () => {
  it("deshacer una venta conserva el precio aprobado y su escalón; un escalón viejo fuera de rango se explica", async () => {
    const p = await priced(1);
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    await cancelSale(a(), sale.id, "Me equivoqué");
    const current = await prisma.resaleApprovedPrice.findMany({ where: { productId: p.id, supersededAt: null } });
    expect(current).toHaveLength(1);
    expect(current[0].listPrice.toNumber()).toBe(2849);
    expect(current[0].negotiationSteps).toEqual(["2249"]);
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("DISPONIBLE");
    // Reaprobar más bajo arrastrando el escalón viejo: el error dice cuál y entre qué montos.
    await expect(approvePrice(a(), p.id, { listPrice: "2000", floorPrice: "1649", steps: ["2249"], confirmedManual: true })).rejects.toThrow(/precio intermedio \$2,249 quedó fuera/);
    // Sin escalón (el formulario ya no manda el viejo), se aprueba y se arma uno nuevo dentro del rango.
    const ok = await approvePrice(a(), p.id, { listPrice: "2000", floorPrice: "1649", confirmedManual: true, overrideReason: "Quiero venderla rápido" });
    const steps = (ok.price.negotiationSteps as string[]).map(Number);
    expect(steps.every((s) => s > 1649 && s < 2000)).toBe(true);
  });

  it("«Estado actual» del contacto sale de los datos vigentes, no de las notas", async () => {
    const { resaleStatusForLead } = await import("./lead-status");
    const p = await priced(1);
    const maria = await createInquiry(a(), { productId: p.id, contactName: "Estado María", contactPhone: "81 6666 0606" });
    await suggestReplies(a(), { productId: p.id, inquiryId: maria.id, intent: "OFERTA", customerOffer: "2500" });
    const hold = await reserveProduct(a(), { productId: p.id, inquiryId: maria.id, agreedPrice: "2700", deposit: "500", idempotencyKey: key() });
    let rows = await resaleStatusForLead(orgId, maria.leadId!);
    expect(rows[0].headline).toMatch(/^Apartado para esta persona hasta el/);
    expect(rows[0].detail).toMatch(/Precio acordado \$2,700 · anticipo \$500/);
    // Se libera y se lo lleva otra persona: «No compró · se vendió a otra persona».
    await releaseReservation(a(), hold.reservation.id, "No vino");
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    rows = await resaleStatusForLead(orgId, maria.leadId!);
    expect(rows[0].headline).toBe("No compró (Perdido en el CRM)");
    expect(rows[0].detail).toBe("El producto se vendió a otra persona.");
    // Se deshace esa venta: vuelve a «Ofreció $2,500» aunque las notas digan que se vendió a otra persona.
    await cancelSale(a(), sale.id, "Me equivoqué");
    rows = await resaleStatusForLead(orgId, maria.leadId!);
    expect(rows[0].headline).toBe("Ofreció $2,500");
    const notes = (await prisma.note.findMany({ where: { leadId: maria.leadId! } })).map((n) => n.content).join(" | ");
    expect(notes).toMatch(/se liberó el apartado .*\(no vino\)/);
    // Le vende a ella: «Compró el … en $2,849».
    const h2 = await reserveProduct(a(), { productId: p.id, inquiryId: maria.id, agreedPrice: "2849", idempotencyKey: key() });
    await recordSale(a(), { productId: p.id, unitPrice: "2849", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", reservationId: h2.reservation.id, idempotencyKey: key() });
    rows = await resaleStatusForLead(orgId, maria.leadId!);
    expect(rows[0].headline).toMatch(/^Compró el .* en \$2,849$/);
    expect(JSON.stringify(rows)).not.toMatch(/1,500|1,649|costo|piso|ganancia/i);
  });

  it("la base no permite que dos interesadas sigan la misma oportunidad", async () => {
    const p = await priced(1);
    const one = await createInquiry(a(), { productId: p.id, contactName: "Opp Única", contactPhone: "81 6666 0707" });
    const row = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: one.id } });
    expect(row.opportunityId).toBeTruthy();
    await expect(prisma.resaleInquiry.create({ data: { organizationId: orgId, productId: p.id, contactName: "Otra", opportunityId: row.opportunityId } })).rejects.toThrow();
  });

  it("textos: el apartado no deja «a.m..»/«p.m..», liberar a mano no dice «Liberado por la usuaria» y no hay «café café»", async () => {
    const { collapseRepeatedWords, endSentence } = await import("./labels");
    const { RELEASED_BY_HAND } = await import("./inventory");
    expect(endSentence("hasta el sáb, 14 dic 2026, 8:00 p.m.")).toBe("hasta el sáb, 14 dic 2026, 8:00 p.m.");
    expect(endSentence("hasta mañana")).toBe("hasta mañana.");
    expect(collapseRepeatedWords("Bolsa Coach Nolita 19 café café. Precio")).toBe("Bolsa Coach Nolita 19 café. Precio");
    expect(collapseRepeatedWords("Café café, nueva")).toBe("Café, nueva");
    const p = await priced(1);
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Texto Ana", contactPhone: "81 6666 0808" });
    const h = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, agreedPrice: "2849", idempotencyKey: key() });
    await releaseReservation(a(), h.reservation.id, RELEASED_BY_HAND);
    const notes = (await prisma.note.findMany({ where: { leadId: inq.leadId! } })).map((n) => n.content);
    const task = await prisma.task.findFirstOrThrow({ where: { leadId: inq.leadId!, title: { startsWith: "Reventa: cobrar y entregar" } } });
    expect([...notes, task.description ?? ""].join(" | ")).not.toMatch(/m\.\./);
    expect(notes.join(" | ")).toMatch(/lo liberaste tú porque no vino/);
    expect(notes.join(" | ")).not.toMatch(/Liberado por la usuaria/);
  });

  it("apartado genérico: el nombre se guarda con espacios y acentos en apartado, tarea e interesada", async () => {
    const p = await priced(1);
    const name = "PRUEBA R6 Lucía Fernández";
    const inq = await createInquiry(a(), { productId: p.id, contactName: name, contactPhone: "81 6666 0909", channel: "MERCADO_FISICO" });
    const h = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, contactName: name, agreedPrice: "2849", idempotencyKey: key() });
    expect(h.reservation.contactName).toBe(name);
    expect((await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } })).contactName).toBe(name);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: inq.leadId! } })).name).toBe(name);
    const task = await prisma.task.findFirstOrThrow({ where: { leadId: inq.leadId!, title: { startsWith: "Reventa: cobrar y entregar" } } });
    expect(task.title).toContain(name);
  });
});

describe("Ronda 8 — piso automático, respuestas etiquetadas, venta a la compradora y CRM", () => {
  async function coach(minProfit = "700") {
    const p = await createProduct(a(), { title: "Bolsa Coach R8", brand: "Coach", condition: "NUEVO_CON_ETIQUETA", categoryKind: "MODA_MARCA", quantity: 1, unitCost: "1800", minProfitMxn: minProfit, identificationConfirmed: true });
    await researchPrice(a(), p.id, [{ sourceType: "TIENDA_OFICIAL", sourceName: "Tienda oficial", observedPrice: "4000", condition: "NUEVO_CON_ETIQUETA" }]);
    return p;
  }

  it("el piso es costo + ganancia mínima; bajarlo exige confirmación y al editar la ganancia se recalcula", async () => {
    const { updateProduct, currentCalculation } = await import("./inventory");
    const p = await coach("700");
    const { calc } = await currentCalculation(orgId, p.id);
    expect(calc.profitableFloor?.toNumber()).toBe(2500);
    // Debajo de 1,800 + 700 sin confirmar: no se aprueba; confirmado, sí.
    await expect(approvePrice(a(), p.id, { listPrice: "3200", floorPrice: "1800", confirmedManual: true })).rejects.toThrow(/debajo de tu costo \+ gastos \+ ganancia mínima \(\$2,500\)/);
    await approvePrice(a(), p.id, { listPrice: "3200", floorPrice: "2500", confirmedManual: true });
    // Editar la ganancia mínima 700 → 900: el piso automático pasa a 2,700 y la escalera se rehace.
    const r = await updateProduct(a(), p.id, { minProfitMxn: "900" });
    expect(r.floorChange).toMatchObject({ from: "2500", to: "2700", applied: true });
    const now = await prisma.resaleApprovedPrice.findFirstOrThrow({ where: { productId: p.id, supersededAt: null } });
    expect(now.floorPrice.toNumber()).toBe(2700);
    expect(now.listPrice.toNumber()).toBe(3200);
    expect((now.negotiationSteps as string[]).map(Number).every((s) => s > 2700 && s < 3200)).toBe(true);
    // Si el piso nuevo quedaría arriba del publicado, no se cambia y se avisa.
    const r2 = await updateProduct(a(), p.id, { unitCost: "2600" });
    expect(r2.floorChange).toMatchObject({ to: "3500", applied: false, listPrice: "3200" });
    expect((await prisma.resaleApprovedPrice.findFirstOrThrow({ where: { productId: p.id, supersededAt: null } })).floorPrice.toNumber()).toBe(2700);
    // Confirmado a propósito más abajo: se permite y queda como decisión de la vendedora.
    const p2 = await coach("700");
    const ok = await approvePrice(a(), p2.id, { listPrice: "3200", floorPrice: "2300", confirmedManual: true, belowMinProfitConfirmed: true });
    expect(ok.price.brokenRules).toContain("PISO_SIN_GANANCIA_MINIMA");
  });

  it("oferta de $2,700 con piso $2,500: Aceptar primero, sin rechazo; debajo del piso: Contraofertar y Rechazar", async () => {
    const p = await coach("700");
    await approvePrice(a(), p.id, { listPrice: "3200", floorPrice: "2500", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "R8 Oferta", contactPhone: "81 7777 0101" });
    const r = await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "2700" });
    expect(r.replies.map((x) => x.kind)).toEqual(["ACEPTAR", "CONTRAOFERTA"]);
    expect(r.replies.every((x) => x.ok)).toBe(true);
    expect(r.replies.map((x) => x.body).join(" ")).not.toMatch(/no me es posible/);
    const saved = await prisma.resaleSuggestedReply.findMany({ where: { inquiryId: inq.id }, orderBy: { createdAt: "asc" } });
    expect(saved.map((x) => x.kind)).toEqual(["ACEPTAR", "CONTRAOFERTA"]);
    const low = await suggestReplies(a(), { productId: p.id, inquiryId: inq.id, intent: "OFERTA", customerOffer: "2000" });
    expect(low.replies.map((x) => x.kind)).toEqual(["CONTRAOFERTA", "RECHAZAR"]);
    expect(low.replies.map((x) => x.body).join(" ")).not.toMatch(/2,500|1,800/);
  });

  it("vender a la compradora sin apartado: queda ligada y ganada; las demás pasan a «no compró»", async () => {
    const p = await coach("700");
    await approvePrice(a(), p.id, { listPrice: "3200", floorPrice: "2500", confirmedManual: true });
    const maria = await createInquiry(a(), { productId: p.id, contactName: "R8 María", contactPhone: "81 7777 0202" });
    const ana = await createInquiry(a(), { productId: p.id, contactName: "R8 Ana", contactPhone: "81 7777 0303" });
    await suggestReplies(a(), { productId: p.id, inquiryId: maria.id, intent: "OFERTA", customerOffer: "2700" });
    const { sale } = await recordSale(a(), { productId: p.id, unitPrice: "2700", inquiryId: maria.id, channel: "FACEBOOK_MARKETPLACE", paymentMethod: "EFECTIVO", idempotencyKey: key() });
    expect(sale.inquiryId).toBe(maria.id);
    expect(sale.leadId).toBe(maria.leadId);
    expect(sale.grossProfit.toNumber()).toBe(900);
    const m = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: maria.id } });
    expect(m.status).toBe("VENDIDO");
    const o = await prisma.opportunity.findUniqueOrThrow({ where: { id: m.opportunityId! }, include: { pipelineStage: true } });
    expect(o.pipelineStage.isWon).toBe(true);
    expect((await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: ana.id } })).status).toBe("NO_COMPRO");
  });

  it("liberar un apartado deja el cambio de etapa en el historial del contacto", async () => {
    const { getLeadTimeline } = await import("@/lib/lead-timeline");
    const p = await coach("700");
    await approvePrice(a(), p.id, { listPrice: "3200", floorPrice: "2500", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "R8 Libera", contactPhone: "81 7777 0404" });
    const h = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, agreedPrice: "3000", idempotencyKey: key() });
    await releaseReservation(a(), h.reservation.id, "No vino");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: inq.leadId! } });
    const { events } = await getLeadTimeline(lead);
    const stages = events.filter((e) => e.type === "stage_change").map((e) => (e as { toStageName: string }).toStageName);
    expect(stages[0]).toBe("Contactado");
    expect(stages).toContain("Propuesta");
    expect(events.some((e) => e.type === "status_change" && (e as { to: string }).to === "CONTACTED")).toBe(true);
  });

  it("borrar un producto cierra sus interesadas abiertas y sus oportunidades (Perdido); el contacto se queda", async () => {
    const p = await coach("700");
    await approvePrice(a(), p.id, { listPrice: "3200", floorPrice: "2500", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "R8 Borrar", contactPhone: "81 7777 0505" });
    const r = await deleteProduct(a(), p.id);
    expect(r.closed).toBe(1);
    const row = await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: inq.id } });
    expect(row.status).toBe("NO_COMPRO");
    const o = await prisma.opportunity.findUniqueOrThrow({ where: { id: row.opportunityId! }, include: { pipelineStage: true } });
    expect(o.pipelineStage.isLost).toBe(true);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: inq.leadId! } })).deletedAt).toBeNull();
  });
});

describe("Ronda 9 — perdido/dañado, duplicados y nombres con espacios", () => {
  it("si se pierde la última pieza dice «Perdido / dañado» (no «Vendido»); al sumar piezas se recalcula", async () => {
    const { recordShrinkage, updateProduct } = await import("./inventory");
    const { STATUS_LABEL } = await import("./labels");
    const p = await priced(1);
    await recordShrinkage(a(), p.id, 1, "Se rompió el cierre");
    const lost = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } });
    expect(lost.status).toBe("MERMA");
    expect(STATUS_LABEL[lost.status].es).toBe("Perdido / dañado");
    await updateProduct(a(), p.id, { quantity: 1 });
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("DISPONIBLE");
  });

  it("avisa productos con el mismo nombre (sin importar mayúsculas ni espacios de más)", async () => {
    const { findSameTitleProducts } = await import("./inventory");
    const p = await createProduct(a(), { title: "Cartera Kate Spade R9", quantity: 1, unitCost: "500", identificationConfirmed: true });
    const same = await findSameTitleProducts(orgId, "  cartera   KATE spade r9 ");
    expect(same.map((x) => x.id)).toContain(p.id);
    expect(await findSameTitleProducts(orgId, "Cartera Kate Spade R10")).toHaveLength(0);
  });

  it("nombre y textos libres conservan espacios y acentos (interesada, contacto, producto, descripción)", async () => {
    const p = await createProduct(a(), { title: "PRUEBA R9 Bolsa Coach", description: "PRUEBA R9 piel café, con  correa", quantity: 1, unitCost: "1800", identificationConfirmed: true });
    expect(p.title).toBe("PRUEBA R9 Bolsa Coach");
    expect(p.description).toBe("PRUEBA R9 piel café, con correa");
    await approvePrice(a(), p.id, { listPrice: "3200", floorPrice: "2000", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "María José Prueba R9", contactPhone: "81 7777 0909" });
    expect(inq.contactName).toBe("María José Prueba R9");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: inq.leadId! } })).name).toBe("María José Prueba R9");
  });
});

describe("Ronda 10 — texto de Marketplace", () => {
  it("el texto incluye la descripción propia de «Corregir datos» además de la guardada", async () => {
    const { savedDescriptionState } = await import("./description");
    const price = { listPrice: new (await import("@prisma/client")).Prisma.Decimal(1600), floorPrice: new (await import("@prisma/client")).Prisma.Decimal(1350) };
    const base = { listingDescription: "Bolsa Coach R10 en excelente estado. Precio: $1,600.", title: "Bolsa Coach R10", brand: "Coach", variant: null, unitCost: null };
    const st = savedDescriptionState({ ...base, description: "Con correa larga y llavero" }, price);
    expect(st?.text).toBe("Bolsa Coach R10 en excelente estado. Precio: $1,600.\n\nCon correa larga y llavero");
    expect(st?.stale).toBe(false);
    // Si ya viene dentro, no se repite.
    expect(savedDescriptionState({ ...base, description: "excelente estado" }, price)?.text).toBe(base.listingDescription);
  });
});

describe("Ronda 11 — espacios en todo texto libre, descripción en Marketplace y duplicados", () => {
  it("espacios raros (ancho cero, sin separación) se guardan como espacio normal en interesada, contacto, apartado y producto", async () => {
    const { normalizeLine, normalizeMultiline } = await import("@/lib/text");
    expect(normalizeLine("Ana\u200BMaría\u00A0PRUEBA\u202FR12")).toBe("Ana María PRUEBA R12");
    expect(normalizeLine("  Ana   María  ")).toBe("Ana María");
    expect(normalizeMultiline("Bolsa café\u00A0con correa\r\n\r\n\r\nEntrega  en punto medio")).toBe("Bolsa café con correa\n\nEntrega en punto medio");
    const p = await createProduct(a(), { title: "Bolsa\u200BPRUEBA R12\u00A0café", description: "Bolsa café con correa\u200Bcruzada, nueva con etiqueta", quantity: 1, unitCost: "620", minProfitMxn: "180", identificationConfirmed: true });
    expect(p.title).toBe("Bolsa PRUEBA R12 café");
    expect(p.description).toBe("Bolsa café con correa cruzada, nueva con etiqueta");
    await approvePrice(a(), p.id, { listPrice: "1050", floorPrice: "800", confirmedManual: true });
    const inq = await createInquiry(a(), { productId: p.id, contactName: "Ana\u200BMaría PRUEBA\u00A0R12", contactPhone: "81 8888 1212" });
    expect(inq.contactName).toBe("Ana María PRUEBA R12");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: inq.leadId! } })).name).toBe("Ana María PRUEBA R12");
    const h = await reserveProduct(a(), { productId: p.id, inquiryId: inq.id, contactName: "Ana\u200BMaría PRUEBA R12", agreedPrice: "950", idempotencyKey: key() });
    expect(h.reservation.contactName).toBe("Ana María PRUEBA R12");
  });

  it("la descripción guardada del producto es el cuerpo de la plantilla, igual al recargar y al volver a generar", async () => {
    const { generateListingDescription, saveListingDescription } = await import("./description");
    const desc = "Bolsa café con correa cruzada, nueva con etiqueta. Entrega en punto medio.";
    const p = await createProduct(a(), { title: "Bolsa PRUEBA R12 desc", description: desc, condition: "NUEVO_CON_ETIQUETA", quantity: 1, unitCost: "620", identificationConfirmed: true });
    await approvePrice(a(), p.id, { listPrice: "1050", floorPrice: "800", confirmedManual: true });
    const prev = process.env.RESALE_AI_DESCRIPTIONS;
    process.env.RESALE_AI_DESCRIPTIONS = "off";
    try {
      const g1 = await generateListingDescription(a(), p.id, { variant: 0 });
      const g2 = await generateListingDescription(a(), p.id, { variant: 1 });
      for (const g of [g1, g2]) {
        expect(g.text).toContain("Bolsa café con correa cruzada, nueva con etiqueta. Entrega en punto medio");
        expect(g.text).toContain("$1,050");
        expect(g.text).not.toMatch(/620|800/);
      }
      const saved = await saveListingDescription(a(), p.id, `${g1.text}\n\nPregunta  por  medidas`);
      expect(saved.text).toContain("Entrega en punto medio");
      expect(saved.text).toContain("\n\nPregunta por medidas");
      expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } })).listingDescription).toBe(saved.text);
    } finally {
      if (prev === undefined) delete process.env.RESALE_AI_DESCRIPTIONS; else process.env.RESALE_AI_DESCRIPTIONS = prev;
    }
  });

  it("duplicado: compara sin acentos ni mayúsculas; la llave del alta evita dos productos por doble toque", async () => {
    const { findSameTitleProducts } = await import("./inventory");
    const first = await createProduct(a(), { title: "Bolsa PRUEBA R12 café dup", quantity: 1, unitCost: "620", identificationConfirmed: true, createKey: "alta_r12_dup_1" });
    const same = await findSameTitleProducts(orgId, "bolsa  prueba r12 CAFE dup");
    expect(same.map((x) => x.id)).toEqual([first.id]);
    const again = await createProduct(a(), { title: "Bolsa PRUEBA R12 café dup", quantity: 1, unitCost: "620", identificationConfirmed: true, createKey: "alta_r12_dup_1" });
    expect(again.id).toBe(first.id);
    expect(await prisma.resaleProduct.count({ where: { organizationId: orgId, title: "Bolsa PRUEBA R12 café dup" } })).toBe(1);
  });
});
