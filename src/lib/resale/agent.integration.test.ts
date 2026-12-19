// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestUser } from "@/test/helpers";
import { agentCatalog, agentDescribe, agentProductShared, agentReply, agentReserve, agentValidate, scanInboundMessage } from "./agent";
import { generateListingDescription } from "./description";
import { buildCatalogCsv, catalogPhoto, rotateCatalogToken } from "./catalog-feed";
import { approvePrice, createProduct, recordSale, researchPrice, saveResaleSettings } from "./inventory";

let orgId = "";
let userId = "";
let productId = "";
const a = () => ({ orgId, userId });

beforeAll(async () => {
  orgId = (await createTestOrg("Reventa agente")).id;
  userId = (await createTestUser(orgId, "OWNER", "reventa-agente")).id;
  await saveResaleSettings(a(), { minProfitMxn: "149", reservationHours: 24 });
  const p = await createProduct(a(), { title: "Bolsa Nolita 19", brand: "Coach", condition: "NUEVO_CON_ETIQUETA", categoryKind: "MODA_MARCA", quantity: 1, unitCost: "2750", identificationConfirmed: true });
  await researchPrice(a(), p.id, [{ sourceType: "USUARIO", sourceName: "Reynol", observedPrice: "3200", condition: "NUEVO_CON_ETIQUETA" }]);
  await approvePrice(a(), p.id, { listPrice: "2999", floorPrice: "2899", steps: ["2949"], overrideReason: "Precio de nueva confirmado", confirmedManual: true });
  productId = p.id;
});

afterAll(async () => {
  await prisma.resaleProduct.deleteMany({ where: { organizationId: orgId } });
  await prisma.resaleSale.deleteMany({ where: { organizationId: orgId } });
  await cleanupOrg(orgId);
});

describe("Reventa — agente (Fase 2)", () => {
  it("el catálogo del agente no trae costo ni piso", async () => {
    const cat = await agentCatalog(orgId);
    expect(cat).toHaveLength(1);
    const json = JSON.stringify(cat);
    expect(json).toContain("2999");
    expect(json).toContain("2949");
    expect(json).not.toContain("2899");
    expect(json).not.toContain("2750");
  });

  it("oferta debajo del piso: no acepta, contraoferta válida y escala", async () => {
    const r = await agentReply(orgId, { productId, intent: "OFERTA", customerOffer: "2700" });
    expect(r.escalate).toBe(true);
    expect(r.send).toContain("$2,949");
    expect(r.send).not.toContain("2,899");
    expect(r.taskId).toBeTruthy();
  });

  it("texto libre del modelo con precio inventado o costo se bloquea y crea tarea", async () => {
    const bad = await agentValidate(orgId, { productId, text: "Te la dejo en $2,500, me costó 2,750" });
    expect(bad.ok).toBe(false);
    expect(bad.send).toBeNull();
    expect(bad.reasons).toEqual(expect.arrayContaining(["MONTO_NO_PERMITIDO", "MENCIONA_COSTO"]));
    expect(bad.taskId).toBeTruthy();
    const good = await agentValidate(orgId, { productId, text: "Hola, sí está disponible en $2,999" });
    expect(good.ok).toBe(true);
    expect(await prisma.auditLog.count({ where: { organizationId: orgId, action: "resale.agent.message.blocked" } })).toBe(1);
  });

  it("apartado desde chat es idempotente por mensaje externo", async () => {
    const r1 = await agentReserve(orgId, { productId, externalMessageId: "wamid.ABC123", contactName: "Laura" });
    const r2 = await agentReserve(orgId, { productId, externalMessageId: "wamid.ABC123", contactName: "Laura" });
    expect(r2.duplicate).toBe(true);
    expect(r2.reservationId).toBe(r1.reservationId);
    const res = await prisma.resaleReservation.findUniqueOrThrow({ where: { id: r1.reservationId } });
    expect(res.createdByType).toBe("AGENTE");
    // Ya apartado: el agente no puede ofrecerlo.
    const offer = await agentReply(orgId, { productId, intent: "DISPONIBLE" });
    expect(offer.send).toBeTruthy();
    expect(offer.send).not.toMatch(/\$/);
  });

  it("antifraude marca capturas, códigos y enlaces", () => {
    expect(scanInboundMessage("Ya te transferí, aquí está el comprobante")).toContain("PAGO_CON_CAPTURA");
    expect(scanInboundMessage("Me llegó un código, pásame el código de verificación")).toContain("PIDE_CODIGO");
    expect(scanInboundMessage("mira https://bit.ly/xyz")).toContain("ENLACE");
    expect(scanInboundMessage("¿Sigue disponible?")).toEqual([]);
  });
});

describe("Reventa — catálogo Meta (Fase 2)", () => {
  it("feed con llave: precio publicado, sin costo ni piso; agotado sale out of stock", async () => {
    expect(await buildCatalogCsv("x".repeat(32), "https://app.test")).toBeNull();
    const token = await rotateCatalogToken(a(), "https://wa.me/5210000000000");
    let csv = (await buildCatalogCsv(token, "https://app.test"))!;
    expect(csv).toContain('"2999.00 MXN"');
    expect(csv).not.toContain("2899");
    expect(csv).not.toContain("2750");
    expect(csv).toContain("https://wa.me/5210000000000");
    // Apartado (prueba anterior) → out of stock.
    expect(csv).toContain('"out of stock"');
    const other = await createProduct(a(), { title: "=HYPERLINK(evil)", quantity: 1, unitCost: "100", identificationConfirmed: true });
    await researchPrice(a(), other.id, [{ sourceType: "TIENDA_OFICIAL", sourceName: "T", observedPrice: "500", condition: "NUEVO_CON_ETIQUETA" }]);
    await approvePrice(a(), other.id, { listPrice: "449", floorPrice: "249", confirmedManual: true });
    csv = (await buildCatalogCsv(token, "https://app.test"))!;
    expect(csv).toContain(`"'=HYPERLINK(evil)"`);
    expect(csv).toMatch(/"in stock"/);
    await recordSale(a(), { productId: other.id, unitPrice: "449", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", idempotencyKey: "feed_sale_0001" });
    csv = (await buildCatalogCsv(token, "https://app.test"))!;
    expect(csv).not.toMatch(/"in stock"/);
    // La llave anterior deja de funcionar al rotar.
    const token2 = await rotateCatalogToken(a(), null);
    expect(await buildCatalogCsv(token, "https://app.test")).toBeNull();
    expect(await catalogPhoto(token2, "nope")).toBeNull();
  });
});

describe("Reventa — reportes (Fase 3)", () => {
  it("calcula ventas, canales y métricas sin inventar datos", async () => {
    const { resaleReport } = await import("./reports");
    const r = await resaleReport(orgId);
    expect(r.salesCount).toBe(1);
    expect(Number(r.profit)).toBe(349);
    expect(r.byChannel[0].channel).toBe("MERCADO_FISICO");
    expect(r.metrics.blockedMessages).toBeGreaterThanOrEqual(1);
    // Pieza única vendida rápido y agotada → sugerencia de recompra; nada para anunciar (no hay ≥2 piezas).
    expect(r.toRestock.map((x) => x.title)).toContain("=HYPERLINK(evil)");
    expect(r.toAdvertise).toEqual([]);
    const emptyOrg = await createTestOrg("Reventa vacía");
    const empty = await resaleReport(emptyOrg.id);
    expect(empty.salesCount).toBe(0);
    expect(empty.avgDaysToSell).toBeNull();
    expect(empty.metrics.verifiedPricePct).toBeNull();
    await cleanupOrg(emptyOrg.id);
  });
});

describe("Reventa — generar descripción (app y WhatsApp)", () => {
  it("sin IA configurada usa plantilla: breve, con producto y precio, sin costo ni piso", async () => {
    vi.stubEnv("AI_PROVIDER", "mock");
    const r = await generateListingDescription(a(), productId);
    expect(r.source).toBe("PLANTILLA");
    expect(r.title).toContain("Coach");
    expect(r.text).toContain("$2,999");
    expect(r.text).not.toMatch(/2,899|2,750|2,949/);
    expect(r.text.length).toBeLessThanOrEqual(420);
    expect(await prisma.auditLog.count({ where: { organizationId: orgId, action: "resale.description.generate" } })).toBe(1);
    vi.unstubAllEnvs();
  });

  it("WhatsApp: producto compartido ofrece el botón y el botón devuelve la descripción", async () => {
    vi.stubEnv("AI_PROVIDER", "mock");
    const offer = await agentProductShared(orgId, { productId });
    expect(offer.message).toContain("descripción");
    expect(offer.buttons).toEqual([{ id: `resale_describe:${productId}`, title: "Generar descripción" }]);
    expect(offer.buttons[0].title.length).toBeLessThanOrEqual(20);
    const d = await agentDescribe(orgId, { buttonId: offer.buttons[0].id, variant: 1 });
    expect(d.text).toContain("Coach");
    expect(d.text).toContain("$2,999");
    expect(d.text).not.toMatch(/2,899|2,750/);
    expect(d.buttons[0].title).toBe("Generar otra");
    vi.unstubAllEnvs();
  });

  it("sin precio aprobado no ofrece botón; otra organización no puede pedir la descripción", async () => {
    const p = await createProduct(a(), { title: "Gorra", quantity: 1, unitCost: "50", identificationConfirmed: true });
    const offer = await agentProductShared(orgId, { productId: p.id });
    expect(offer.buttons).toEqual([]);
    const otherOrg = await createTestOrg("Reventa ajena");
    await expect(agentDescribe(otherOrg.id, { buttonId: `resale_describe:${productId}` })).rejects.toThrow(/no encontrado/);
    await cleanupOrg(otherOrg.id);
  });
});
