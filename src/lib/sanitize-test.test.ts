// @vitest-environment node
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestUser } from "@/test/helpers";
import { phoneKey } from "@/lib/phone";
import { assertSafeTarget, sanitize } from "../../prisma/sanitize-test";
import { isTestEnv, testEmailAllowed } from "./app-env";

describe("ambiente de prueba · limpieza de la copia de producción", () => {
  let orgId: string;
  let otherOrgId: string;
  let otherLeadPhone: string;
  const oldSecret = { value: "" };

  beforeAll(async () => {
    const org = await createTestOrg("Prueba Limpieza");
    orgId = org.id;
    oldSecret.value = org.n8nWebhookSecret;
    await prisma.organizationModule.create({ data: { organizationId: orgId, module: "REYMEN_POS" } });
    await createTestUser(orgId, "ADMIN", "duena");
    await prisma.lead.create({ data: { organizationId: orgId, name: "Ana Real", phone: "+52 1 81 1234 5678", phoneKey: "8112345678", email: "ana@real.mx" } });
    await prisma.lead.create({ data: { organizationId: orgId, name: "Sin datos" } });
    await prisma.customer.create({ data: { organizationId: orgId, name: "Luis Real", phone: "8187654321", phoneKey: "8187654321" } });
    await prisma.automation.create({ data: { organizationId: orgId, name: "Seguimiento", type: "custom", status: "ACTIVE", webhookSecret: "viejo" } });
    // Otro negocio: no se toca cuando se limita a uno.
    const other = await createTestOrg("Prueba Limpieza Otro");
    otherOrgId = other.id;
    otherLeadPhone = "+52 55 9999 0000";
    await prisma.lead.create({ data: { organizationId: otherOrgId, name: "Otro", phone: otherLeadPhone, phoneKey: "5599990000" } });
  });
  afterAll(async () => {
    const where = { organizationId: { in: [orgId, otherOrgId].filter(Boolean) } };
    await prisma.workshopPhoto.deleteMany({ where });
    await prisma.workshopWorkOrder.deleteMany({ where });
    await prisma.workshopQuote.deleteMany({ where });
    await prisma.workshopLeadRequest.deleteMany({ where });
    await prisma.workshopVehicle.deleteMany({ where });
    await cleanupOrg(orgId);
    await cleanupOrg(otherOrgId);
  });

  it("se niega fuera de prueba o contra la base de producción", () => {
    const ok = { REYMEN_ENV: "test", TEST_PASSWORD: "una-clave-larga", DATABASE_URL: "postgresql://reymen_test:p@reymen-test-postgres:5432/reymen_test_candidate_20261130153000_42" };
    expect(() => assertSafeTarget(ok)).not.toThrow();
    expect(() => assertSafeTarget({ ...ok, REYMEN_ENV: "production" })).toThrow(/REYMEN_ENV=test/);
    expect(() => assertSafeTarget({ ...ok, DATABASE_URL: ok.DATABASE_URL.replace("reymen-test-postgres", "reymen-ai-ops-preview-postgres") })).toThrow(/candidata/);
    expect(() => assertSafeTarget({ ...ok, DATABASE_URL: ok.DATABASE_URL.replace(/reymen_test_candidate_.*$/, "reymen_test") })).toThrow(/candidata/);
    expect(() => assertSafeTarget({ ...ok, TEST_PASSWORD: "corta" })).toThrow(/TEST_PASSWORD/);
  });

  it("borra teléfonos y correos reales, pausa automatizaciones, cambia llaves y contraseñas", async () => {
    const posFile = path.join(mkdtempSync(path.join(tmpdir(), "san-")), "pos.json");
    const r = await sanitize(prisma, { password: "clave-de-prueba-123", orgIds: [orgId], posFile });

    const leads = await prisma.lead.findMany({ where: { organizationId: orgId }, orderBy: { name: "asc" } });
    const ana = leads.find((l) => l.name === "Ana Real")!;
    expect(ana.phone).not.toContain("1234");
    expect(ana.email).toMatch(/@prueba\.reymen\.mx$/);
    expect(ana.phoneKey).toBe(phoneKey(ana.phone));
    expect(leads.find((l) => l.name === "Sin datos")!.phone).toBeNull();

    const luis = await prisma.customer.findFirstOrThrow({ where: { organizationId: orgId } });
    expect(luis.name).toBe("Luis Real");
    expect(luis.phoneKey).toBe(phoneKey(luis.phone));
    expect(luis.phone).not.toContain("8765");

    const auto = await prisma.automation.findFirstOrThrow({ where: { organizationId: orgId } });
    expect(auto.status).toBe("PAUSED");
    expect(auto.webhookSecret).not.toBe("viejo");

    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    expect(org.n8nWebhookSecret).not.toBe(oldSecret.value);
    const user = await prisma.user.findFirstOrThrow({ where: { organizationId: orgId } });
    expect(await bcrypt.compare("clave-de-prueba-123", user.passwordHash!)).toBe(true);

    // Configuración del POS de prueba con la llave NUEVA del negocio.
    const pos = JSON.parse(readFileSync(posFile, "utf8"));
    expect(pos[orgId].webhookSecret).toBe(org.n8nWebhookSecret);
    expect(pos[orgId].enrollmentCode.length).toBeGreaterThan(10);
    expect(r.enrollment).toHaveLength(1);

    // El otro negocio quedó igual.
    expect((await prisma.lead.findFirstOrThrow({ where: { organizationId: otherOrgId } })).phone).toBe(otherLeadPhone);
  });

  it("neutraliza datos y fotos de Workshop, permite solo las cuentas elegidas y conserva el historial", async () => {
    const marker = "MARCADOR PRIVADO DE PRUEBA";
    const data = { organizationId: orgId };
    const lead = await prisma.lead.create({ data: { ...data, name: marker, notes: marker, metadata: { vehicle: { vin: marker } }, customFields: { comment: marker } } });
    const note = await prisma.note.create({ data: { ...data, leadId: lead.id, content: marker } });
    const customer = await prisma.customer.create({ data: { ...data, leadId: lead.id, name: marker, phone: "8112003344", phoneKey: "8112003344", postalCode: "64000", consentAccepted: true } });
    const vehicle = await prisma.workshopVehicle.create({ data: { ...data, customerId: customer.id, placas: "WLF123", vin: "3N1CN7AP9ML812345", kilometrajeActual: 43000 } });
    const outsideCustomer = await prisma.customer.create({ data: { organizationId: otherOrgId, phone: "8112003344", phoneKey: "8112003344" } });
    const outside = await prisma.workshopVehicle.create({ data: { organizationId: otherOrgId, customerId: outsideCustomer.id, placas: "WLF123" } });
    const req = await prisma.workshopLeadRequest.create({ data: { ...data, leadId: lead.id, vehicleId: vehicle.id, requestKey: crypto.randomUUID(), marca: "Marca", modelo: "Modelo", anio: 2024, placas: "WLF123", kilometraje: 43000, servicioFalla: marker } });
    const quote = await prisma.workshopQuote.create({ data: { ...data, customerId: customer.id, vehicleId: vehicle.id, requestId: req.id, servicioTitulo: marker, notas: marker } });
    const order = await prisma.workshopWorkOrder.create({ data: { ...data, quoteId: quote.id, customerId: customer.id, vehicleId: vehicle.id, folio: "QA-01", saldo: 120, kilometrajeIngreso: 43000, diagnostico: marker, fotosRecepcion: [marker], checklistRecepcion: { texto: marker } } });
    const photo = await prisma.workshopPhoto.create({ data: { ...data, workOrderId: order.id, phase: "RECEPCION", contentType: "image/jpeg", bytes: new Uint8Array(Buffer.from(marker)) } });
    const owner = await prisma.user.findFirstOrThrow({ where: data });
    const other = await createTestUser(orgId, "AGENT", "no-autorizado");
    const opts = { orgIds: [orgId], password: "clave-de-prueba-123" };
    await expect(sanitize(prisma, { ...opts, allowedEmails: ["inexistente@example.com"] })).rejects.toThrow(/usuarios activos/i);
    expect((await prisma.workshopVehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).placas).toBe("WLF123");
    expect((await sanitize(prisma, { ...opts, allowedEmails: [owner.email] })).counts.workshopPhotos).toBe(1);

    const saved = await prisma.workshopWorkOrder.findUniqueOrThrow({
      where: { id: order.id },
      include: { photos: true, customer: { include: { lead: { include: { noteHistory: true } } } }, vehicle: true, quote: { include: { request: true } } },
    });
    expect(saved).toMatchObject({
      folio: "QA-01", fotosRecepcion: null, checklistRecepcion: null, kilometrajeIngreso: 0,
      vehicle: { id: vehicle.id, placas: null, vin: null, kilometrajeActual: null },
      customer: { postalCode: null, consentAccepted: false, lead: { metadata: null, customFields: null, notes: null, doNotContact: true, noteHistory: [{ id: note.id, content: "Nota de prueba" }] } },
      quote: { notas: null, request: { id: req.id, placas: null, kilometraje: null } },
    });
    expect(saved.saldo.toString()).toBe("120");
    expect(saved.photos[0].id).toBe(photo.id);
    expect([...saved.photos[0].bytes.slice(0, 3)]).toEqual([255, 216, 255]);
    expect(JSON.stringify({ ...saved, photos: [] })).not.toContain(marker);
    expect((await prisma.workshopVehicle.findUniqueOrThrow({ where: { id: outside.id } })).placas).toBe("WLF123");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).isActive).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).isActive).toBe(false);
  });
});

describe("ambiente de prueba · correos", () => {
  it("en prueba solo manda a la lista permitida", () => {
    const saved = { env: process.env.REYMEN_ENV, list: process.env.TEST_EMAIL_ALLOWLIST };
    process.env.REYMEN_ENV = "test";
    process.env.TEST_EMAIL_ALLOWLIST = "yo@reymen.mx, Otro@Reymen.mx";
    expect(isTestEnv()).toBe(true);
    expect(testEmailAllowed("YO@reymen.mx")).toBe(true);
    expect(testEmailAllowed("otro@reymen.mx")).toBe(true);
    expect(testEmailAllowed("cliente@gmail.com")).toBe(false);
    process.env.REYMEN_ENV = saved.env;
    process.env.TEST_EMAIL_ALLOWLIST = saved.list;
    if (saved.env === undefined) delete process.env.REYMEN_ENV;
    if (saved.list === undefined) delete process.env.TEST_EMAIL_ALLOWLIST;
  });
});
