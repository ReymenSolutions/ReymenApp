// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestUser } from "@/test/helpers";

const auth = vi.fn();
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const workshop = await import("./workshop");
const { createWorkshopAppointment, getWorkshopSlots } = await import("./workshop-appointments");
const { createLead, mergeLeads, updateLeadStatus } = await import("./leads");
const { submitWolfInquiry, wolfInquirySchema } = await import("@/lib/workshop/landing");
const { workshopPhone } = await import("@/lib/workshop/business");
const { getEnabledModules } = await import("@/lib/modules");
const { GET: quotePdf } = await import("@/app/api/workshop/quotes/[id]/pdf/route");
const { GET: orderPdf } = await import("@/app/api/workshop/orders/[id]/pdf/route");

type Org = { id: string; userId: string };

/** Recorrido de Taller Wolf de punta a punta, con otra organización (Jaidd) al lado para comprobar que no se mezclan. */
describe("Taller Wolf de punta a punta", () => {
  let wolf: Org, jaidd: Org;
  const as = (org: Org) => auth.mockResolvedValue({ user: { id: org.userId, role: "OWNER", organizationId: org.id } });
  const setup = async (name: string): Promise<Org> => {
    const { id } = await createTestOrg(name);
    await prisma.organization.update({ where: { id }, data: { timezone: "America/Monterrey", industry: "Taller mecánico", customPlan: true } });
    for (const name of ["WORKSHOP", "REALTY"] as const) await prisma.organizationModule.upsert({
      where: { organizationId_module: { organizationId: id, module: name } }, update: { status: "ACTIVE" }, create: { organizationId: id, module: name, status: "ACTIVE", source: "ADMIN_GRANTED" },
    });
    return { id, userId: (await createTestUser(id, "OWNER", "flujo")).id };
  };
  const lead = async (name: string, phone: string, extra: Record<string, string> = {}) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ name, phone, ...extra })) form.set(key, value);
    return createLead(form);
  };
  const items = (price = "1000.00") => [{ tipo: "SERVICIO" as const, concepto: "Frenos", cantidad: "1", unidad: "serv.", precioUnitarioNeto: price, costoUnitarioNeto: "400.00" }];

  beforeAll(async () => { wolf = await setup("Taller Wolf Flujo"); jaidd = await setup("Jaidd Flujo"); as(wolf); });
  afterAll(async () => {
    for (const org of [wolf, jaidd]) {
      if (!org) continue;
      const where = { organizationId: org.id };
      await prisma.auditLog.deleteMany({ where });
      await prisma.workshopCashMovement.deleteMany({ where });
      await prisma.workshopInventoryMovement.deleteMany({ where });
      await prisma.workshopPurchaseLine.deleteMany({ where });
      await prisma.workshopPurchase.deleteMany({ where });
      await prisma.workshopOrderItem.deleteMany({ where });
      await prisma.workshopWorkOrder.deleteMany({ where });
      await prisma.workshopQuoteItem.deleteMany({ where });
      await prisma.workshopQuote.deleteMany({ where });
      await prisma.workshopLeadRequest.deleteMany({ where });
      await prisma.workshopVehicle.deleteMany({ where });
      await prisma.workshopPart.deleteMany({ where });
      await prisma.workshopFolioCounter.deleteMany({ where });
      await prisma.workshopSettings.deleteMany({ where });
      await prisma.workshopService.deleteMany({ where });
      await cleanupOrg(org.id);
    }
  });

  it("contacto ganado → cliente único → auto → cotización → orden → pago → caja, sin volver a capturar", async () => {
    const { leadId } = await lead("Cliente Prueba", "81 1000 0001");
    await updateLeadStatus(leadId, "WON");
    const customers = () => prisma.customer.findMany({ where: { organizationId: wolf.id, phoneKey: "8110000001" } });
    expect(await customers()).toMatchObject([{ name: "Cliente Prueba", leadId }]);
    // Repetirlo, incluso dos veces a la vez, no crea otro.
    const again = await Promise.all([workshop.convertLeadToCustomer(leadId), workshop.convertLeadToCustomer(leadId)]);
    const [customer] = await customers();
    expect(await customers()).toHaveLength(1);
    expect(again.map((row) => row.id)).toEqual([customer.id, customer.id]);

    const vehicle = await workshop.createWorkshopVehicle({ customerId: customer.id, placas: "FLU0001", marca: "Nissan", modelo: "Versa", anio: "2020", kilometrajeActual: "50000" }) as { id: string };
    const quote = await workshop.createWorkshopQuote({ creationKey: crypto.randomUUID(), vehicleId: vehicle.id, servicioTitulo: "Frenos", items: items() });
    await workshop.issueWorkshopQuote(quote.id);
    await workshop.markWorkshopQuoteSent(quote.id);
    await workshop.approveWorkshopQuote(quote.id, { via: "WhatsApp", reference: "Prueba" });
    const { id: orderId } = await workshop.convertWorkshopQuote(quote.id);
    const order = () => prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, quote: true } });
    const before = await order();
    expect(before.items).toHaveLength(1);
    expect(before.quote).toMatchObject({ customerId: customer.id, vehicleId: vehicle.id });
    expect([before.quote!.subtotalNeto, before.quote!.iva, before.quote!.total, before.saldo].map((n) => n.toFixed(2))).toEqual(["1000.00", "160.00", "1160.00", "1160.00"]);

    await workshop.recordWorkshopOrderPayment(orderId, { requestKey: crypto.randomUUID(), monto: "500.00", metodo: "EFECTIVO" });
    expect((await order()).saldo.toFixed(2)).toBe("660.00");
    const cash = await prisma.workshopCashMovement.findMany({ where: { organizationId: wolf.id, workOrderId: orderId } });
    expect(cash.map((row) => [row.tipo, row.monto.toFixed(2)])).toEqual([["INGRESO", "500.00"]]);
  });

  it("aprobar y convertir en un paso conserva partidas y saldo, con IVA y sin IVA, y el IVA no se suma dos veces", async () => {
    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({ where: { organizationId: wolf.id } });
    for (const [incluyeIva, iva, total] of [[true, "160.00", "1160.00"], [false, "0.00", "1000.00"]] as const) {
      const quote = await workshop.createWorkshopQuote({ creationKey: crypto.randomUUID(), vehicleId: vehicle.id, incluyeIva, servicioTitulo: "Frenos", items: items() });
      await workshop.issueWorkshopQuote(quote.id);
      await workshop.markWorkshopQuoteSent(quote.id);
      await workshop.approveWorkshopQuote(quote.id, { via: "WhatsApp", reference: "Prueba" });
      await workshop.settleWorkshopQuote(quote.id, { requestKey: crypto.randomUUID(), monto: "100.00", metodo: "TRANSFERENCIA" }, "partial");
      const order = await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { quoteId: quote.id }, include: { items: true, quote: true } });
      expect(order.items).toHaveLength(1);
      expect([order.quote!.iva.toFixed(2), order.quote!.total.toFixed(2), order.saldo.toFixed(2)]).toEqual([iva, total, (Number(total) - 100).toFixed(2)]);
    }
  });

  it("alta de auto con cliente nuevo: el mismo teléfono reutiliza al cliente", async () => {
    const vehicle = (phone: string, placas: string, phoneConfirmed = false) => workshop.createWorkshopVehicle({ phoneConfirmed, customerId: "", newCustomer: { name: "Cliente Mostrador", phone }, marca: "Kia", modelo: "Rio", anio: "2021", placas });
    await vehicle("8110000002", "FLU0002");
    expect(await vehicle("+52 81 1000 0002", "FLU0003")).toMatchObject({ owner: { name: "Cliente Mostrador", customer: true } });
    await vehicle("+52 81 1000 0002", "FLU0003", true);
    const rows = await prisma.customer.findMany({ where: { organizationId: wolf.id, phoneKey: "8110000002" }, include: { workshopVehicles: true } });
    expect(rows).toHaveLength(1);
    expect(rows[0].workshopVehicles).toHaveLength(2);
    await expect(vehicle("811000", "FLU0004")).rejects.toThrow();
  });

  it("solicitud web con teléfono repetido: un solo contacto, y cada envío llega una vez a «Por atender»", async () => {
    const inquiry = wolfInquirySchema.parse({ requestKey: crypto.randomUUID(), name: "Visita Web", phone: "8110000003", marca: "Mazda", modelo: "3", anio: 2019, servicioFalla: "Rechinan los frenos", consent: true });
    expect(await submitWolfInquiry(wolf.id, inquiry)).toMatchObject({ created: true });
    expect(await submitWolfInquiry(wolf.id, inquiry)).toMatchObject({ created: false });
    await submitWolfInquiry(wolf.id, { ...inquiry, requestKey: crypto.randomUUID(), servicioFalla: "También el aceite" });
    const contacts = await prisma.lead.findMany({ where: { organizationId: wolf.id, phoneKey: "8110000003" } });
    expect(contacts).toHaveLength(1);
    expect(await prisma.workshopLeadRequest.count({ where: { organizationId: wolf.id, leadId: contacts[0].id } })).toBe(2);
    // El teléfono no está verificado: otro nombre no se mete en la ficha ajena.
    await submitWolfInquiry(wolf.id, { ...inquiry, requestKey: crypto.randomUUID(), name: "Otra Persona" });
    expect(await prisma.lead.count({ where: { organizationId: wolf.id, phoneKey: "8110000003", deletedAt: null } })).toBe(2);

    const other = await prisma.lead.findFirstOrThrow({ where: { organizationId: wolf.id, name: "Otra Persona" } });
    await mergeLeads(contacts[0].id, other.id);
    expect(await prisma.workshopLeadRequest.count({ where: { organizationId: wolf.id, leadId: contacts[0].id } })).toBe(3);
    expect(await prisma.lead.count({ where: { organizationId: wolf.id, phoneKey: "8110000003", deletedAt: null } })).toBe(1);
  });

  it("avisa antes de crear un contacto repetido y deja crearlo si de verdad es otra persona", async () => {
    const count = () => prisma.lead.count({ where: { organizationId: wolf.id, phoneKey: "8110000001" } });
    const total = await count();
    expect(await lead("Cliente Prueba", "8110000001", { checkDuplicates: "1" })).toMatchObject({ success: false, duplicates: [{ name: "Cliente Prueba" }] });
    expect(await count()).toBe(total);
    expect(await lead("Su esposa", "8110000001")).toMatchObject({ success: true });
    expect(await count()).toBe(total + 1);
  });

  it("servicio con precio: queda en el catálogo y cambiarlo en una cotización no toca el catálogo", async () => {
    const { id } = await workshop.saveWorkshopService(null, { nameEs: "PRUEBA Afinación", nameEn: "TEST Tune-up", precioVentaNeto: "1500.00", duracionMin: "90", active: true });
    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({ where: { organizationId: wolf.id } });
    await workshop.createWorkshopQuote({ creationKey: crypto.randomUUID(), vehicleId: vehicle.id, servicioTitulo: "PRUEBA Afinación", items: items("1350.00") });
    const service = await prisma.workshopService.findUniqueOrThrow({ where: { id } });
    expect([service.precioVentaNeto?.toFixed(2), service.duracionMin, service.active]).toEqual(["1500.00", 90, true]);
  });

  it("una compra sube la existencia, actualiza el costo y sale de caja; el nombre conserva sus espacios", async () => {
    const part = await workshop.createWorkshopPart({ sku: "FLU-1", nombre: "Balata\u200b\u00a0delantera  cerámica", unidad: "pza", costoNeto: "200.00", precioVentaNeto: "450.00", stockMinimo: "1" });
    await workshop.createWorkshopPurchase({ requestKey: crypto.randomUUID(), proveedor: "Proveedor prueba", paid: true, method: "EFECTIVO", lines: [{ partId: part.id, cantidad: "4", costoUnitarioNeto: "220.00" }] });
    const saved = await prisma.workshopPart.findUniqueOrThrow({ where: { id: part.id } });
    expect(saved.nombre).toBe("Balata delantera cerámica");
    expect([saved.costoNeto.toFixed(2), saved.precioVentaNeto.toFixed(2)]).toEqual(["220.00", "450.00"]);
    expect(await workshop.getWorkshopPartStock(part.id)).toBe("4");
    expect((await prisma.workshopCashMovement.findFirstOrThrow({ where: { organizationId: wolf.id, tipo: "EGRESO" } })).monto.toFixed(2)).toBe("1020.80");
  });

  it("cita interna: usa los horarios reales, respeta días cerrados y queda ligada al auto y a su cliente", async () => {
    const serviceId = (await prisma.service.create({ data: { organizationId: wolf.id, name: "Recepción", durationMinutes: 30, bufferMinutes: 0 } })).id;
    await prisma.availabilityRule.createMany({ data: [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ organizationId: wolf.id, dayOfWeek, startMinute: 540, endMinute: dayOfWeek === 6 ? 900 : 1140 })) });
    const weekday = new Date(Date.now() + 3 * 86_400_000);
    while (![1, 2, 3, 4, 5].includes(weekday.getUTCDay())) weekday.setUTCDate(weekday.getUTCDate() + 1);
    const day = weekday.toISOString().slice(0, 10);
    const slots = await getWorkshopSlots(serviceId, day);
    expect(slots).toHaveLength(20);
    expect(slots[0]).toBe(`${day}T15:00:00.000Z`); // 9:00 en Monterrey

    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({ where: { organizationId: wolf.id, placas: "FLU0001" } });
    const created = await createWorkshopAppointment({ serviceId, startsAt: slots[0], vehicleId: vehicle.id, reason: "Revisión" });
    const appointment = await prisma.appointment.findUniqueOrThrow({ where: { id: (created as { id: string }).id }, include: { lead: true } });
    expect(appointment.lead?.name).toBe("Cliente Prueba");
    expect(appointment.metadata).toMatchObject({ customerId: vehicle.customerId, vehicle: { id: vehicle.id, placas: "FLU0001" } });
    expect(await createWorkshopAppointment({ serviceId, startsAt: slots[0], vehicleId: vehicle.id })).toMatchObject({ error: expect.stringContaining("ocuparse"), vehicleId: vehicle.id });

    const settings = { vigenciaDias: 15, garantiaDias: 90, garantiaKm: 5000 };
    await workshop.saveWorkshopSettings({ ...settings, telefono: "81 1234 5678", diasCerrados: [day] });
    expect(await getWorkshopSlots(serviceId, day)).toEqual([]);
    expect(await workshopPhone(wolf.id)).toBe("8112345678");
    await workshop.saveWorkshopSettings({ ...settings, diasCerrados: [] });
    expect(await getWorkshopSlots(serviceId, day)).toHaveLength(19);
  });

  it("un taller no ve bienes raíces aunque el módulo esté encendido", async () => {
    const enabled = await getEnabledModules(wolf.id);
    expect(enabled).toContain("WORKSHOP");
    expect(enabled).not.toContain("REALTY");
  });

  it("otra organización no puede leer ni usar nada de Wolf", async () => {
    const where = { organizationId: wolf.id };
    const quote = await prisma.workshopQuote.findFirstOrThrow({ where: { ...where, folio: { not: null } } });
    const order = await prisma.workshopWorkOrder.findFirstOrThrow({ where });
    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({ where });
    const contact = await prisma.lead.findFirstOrThrow({ where: { ...where, deletedAt: null } });
    const service = await prisma.service.findFirstOrThrow({ where });
    const status = async () => [
      (await quotePdf(new Request("http://localhost/q"), { params: Promise.resolve({ id: quote.id }) })).status,
      (await orderPdf(new Request("http://localhost/o"), { params: Promise.resolve({ id: order.id }) })).status,
    ];
    expect(await status()).toEqual([200, 200]);
    as(jaidd);
    try {
      expect(await status()).toEqual([404, 404]);
      await expect(workshop.convertLeadToCustomer(contact.id)).rejects.toThrow(/no encontrado/i);
      await expect(workshop.createWorkshopVehicle({ customerId: vehicle.customerId, marca: "X", modelo: "Y", anio: "2020" })).rejects.toThrow(/organización/i);
      await expect(workshop.recordWorkshopOrderPayment(order.id, { requestKey: crypto.randomUUID(), monto: "1.00", metodo: "EFECTIVO" })).rejects.toThrow();
      await expect(getWorkshopSlots(service.id, new Date(Date.now() + 86_400_000).toISOString().slice(0, 10))).rejects.toThrow();
      expect(await prisma.customer.count({ where: { organizationId: jaidd.id } })).toBe(0);
    } finally { as(wolf); }
  });
});
