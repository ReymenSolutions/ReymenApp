// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestUser, takeWolfSlug } from "@/test/helpers";

const auth = vi.fn();
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const workshop = await import("./workshop");
const { createWorkshopAppointment, getWorkshopSlots } = await import("./workshop-appointments");
const { updateAppointmentStatus } = await import("./appointments");
const { mergeLeads } = await import("./leads");
const { escalateConversation, resolveConversation } = await import("./conversations");
const { bookArrival, getArrivalSlots } = await import("@/lib/workshop/arrival-booking");
const { workshopBusiness } = await import("@/lib/workshop/business");
const { officialHolidays } = await import("@/lib/workshop/holidays");
const { workshopFacts } = await import("@/lib/workshop/agent-facts");
const { workshopNumbers, loadPanelBoard } = await import("@/lib/workshop/panel-board");
const { listWebAppointments } = await import("@/lib/workshop/web-appointments");
const { getWorkshopBellItems } = await import("@/lib/workshop/bell");
const { getWorkshopStock } = { getWorkshopStock: workshop.getWorkshopPartStock };
const { GET: quotePdf } = await import("@/app/api/workshop/quotes/[id]/pdf/route");

const TZ = "America/Monterrey";
const key = () => crypto.randomUUID();
const money = (value: { toFixed(n: number): string }) => value.toFixed(2);

/** Criterios de aceptación de la segunda ronda de Taller Wolf (23 y 27 de diciembre), con sus números. */
describe("Taller Wolf · segunda ronda", () => {
  let org = "", userId = "", other = "", otherUser = "", serviceId = "", partId = "", orderId = "", quoteId = "";
  const as = (organizationId: string, id: string) => auth.mockResolvedValue({ user: { id, role: "OWNER", organizationId } });
  const order = () => prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: orderId } });
  const newOrg = async (name: string) => {
    const { id } = await createTestOrg(name);
    await prisma.organization.update({ where: { id }, data: { timezone: TZ, industry: "Taller mecánico", customPlan: true, ...(name.startsWith("Taller") ? { slug: "taller-wolf" } : {}) } });
    for (const mod of ["WORKSHOP", "LOYALTY", "AI_WHATSAPP"] as const) await prisma.organizationModule.upsert({ where: { organizationId_module: { organizationId: id, module: mod } }, update: { status: "ACTIVE" }, create: { organizationId: id, module: mod, status: "ACTIVE", source: "ADMIN_GRANTED" } });
    return [id, (await createTestUser(id, "OWNER", "ronda")).id] as const;
  };
  const sentQuote = async (vehicleId: string, items: Parameters<typeof workshop.createWorkshopQuote>[0]["items"]) => {
    const { id } = await workshop.createWorkshopQuote({ creationKey: key(), vehicleId, servicioTitulo: "PRUEBA AMBAR 23DIC", items });
    await workshop.issueWorkshopQuote(id);
    await workshop.markWorkshopQuoteSent(id);
    return id;
  };

  let release = async () => {};
  beforeAll(async () => {
    release = await takeWolfSlug();
    [org, userId] = await newOrg("Taller Wolf Ronda");
    [other, otherUser] = await newOrg("Jaidd Ronda");
    as(org, userId);
    vi.stubEnv("WORKSHOP_WOLF_ORG_ID", org); vi.stubEnv("WORKSHOP_WOLF_LANDING_ENABLED", "true"); vi.stubEnv("WORKSHOP_WOLF_BOOKING_ENABLED", "true");
    serviceId = (await prisma.service.create({ data: { organizationId: org, name: "Recepción", durationMinutes: 30, bufferMinutes: 0 } })).id;
    vi.stubEnv("WORKSHOP_WOLF_ARRIVAL_SERVICE_ID", serviceId);
    await prisma.availabilityRule.createMany({ data: [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ organizationId: org, dayOfWeek, startMinute: 540, endMinute: dayOfWeek === 6 ? 900 : 1140 })) });
  }, 60_000);
  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const id of [org, other]) {
      if (!id) continue;
      const where = { organizationId: id };
      for (const table of ["auditLog", "task", "workshopCashMovement", "workshopInventoryMovement", "workshopPurchaseLine", "workshopPurchase", "workshopPhoto", "workshopOrderItem", "workshopWorkOrder", "workshopQuoteItem", "workshopQuote", "workshopLeadRequest", "workshopVehicle", "workshopPart", "workshopFolioCounter", "workshopSettings", "workshopService", "loyaltyVisit", "loyaltyReward", "loyaltyMember", "loyaltyProgramVersion", "loyaltyProgram"] as const)
        await (prisma[table] as unknown as { deleteMany(args: object): Promise<unknown> }).deleteMany({ where: table === "loyaltyProgramVersion" ? { program: where } : where });
      await cleanupOrg(id);
    }
    await release();
  });

  it("compra de 3 × PRUEBA-AMBAR-23DIC: $1,200 + IVA $192 = $1,392, y la existencia pasa de 0 a 3", async () => {
    partId = (await workshop.createWorkshopPart({ sku: "PRUEBA-AMBAR-23DIC", nombre: "Balata cerámica ámbar", unidad: "pza", costoNeto: "400.00", precioVentaNeto: "650.00", stockMinimo: "1" })).id;
    expect(await getWorkshopStock(partId)).toBe("0");
    await workshop.createWorkshopPurchase({ requestKey: key(), proveedor: "Proveedor prueba", paid: true, method: "EFECTIVO", lines: [{ partId, cantidad: "3", costoUnitarioNeto: "400.00" }] });
    const purchase = await prisma.workshopPurchase.findFirstOrThrow({ where: { organizationId: org } });
    expect(money(purchase.total)).toBe("1392.00");
    expect(await getWorkshopStock(partId)).toBe("3");
    expect(money((await prisma.workshopCashMovement.findFirstOrThrow({ where: { organizationId: org, tipo: "EGRESO" } })).monto)).toBe("1392.00");
  });

  it("anticipo de $1,000 sobre una orden de $2,204: saldo $1,204, movimiento en Caja e ingreso en el Panel", async () => {
    const vehicle = await workshop.createWorkshopVehicle({ customerId: "", newCustomer: { name: "PRUEBA AMBAR 23DIC", phone: "8100000023" }, marca: "Nissan", modelo: "Versa", anio: "2022", placas: "PRB23D", kilometrajeActual: "50000" });
    quoteId = await sentQuote(vehicle.id!, [
      { tipo: "SERVICIO", concepto: "Servicio de prueba", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "1250.00" },
      { tipo: "REFACCION", partId, concepto: "Balata cerámica ámbar", cantidad: "1", unidad: "pza", precioUnitarioNeto: "650.00", costoUnitarioNeto: "400.00" },
    ]);
    const quote = await prisma.workshopQuote.findUniqueOrThrow({ where: { id: quoteId } });
    expect([quote.subtotalNeto, quote.iva, quote.total].map(money)).toEqual(["1900.00", "304.00", "2204.00"]);
    // Enviarla abre un seguimiento en el CRM; autorizarla lo cierra.
    expect(await prisma.task.findUniqueOrThrow({ where: { id: `cotizacion-${quoteId}` } })).toMatchObject({ status: "OPEN", organizationId: org, assigneeId: userId });
    await workshop.approveWorkshopQuote(quoteId, { via: "WhatsApp", reference: "Prueba" });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: `cotizacion-${quoteId}` } })).status).toBe("DONE");
    orderId = (await workshop.convertWorkshopQuote(quoteId)).id;
    expect(money((await order()).saldo)).toBe("2204.00");
    expect((await workshopNumbers(prisma, org, TZ, new Date())).receivable).toBe("2204");

    const requestKey = key();
    await workshop.recordWorkshopOrderPayment(orderId, { requestKey, monto: "1000.00", metodo: "EFECTIVO" });
    await workshop.recordWorkshopOrderPayment(orderId, { requestKey, monto: "1000.00", metodo: "EFECTIVO" }); // reintento: no cobra dos veces
    expect(money((await order()).saldo)).toBe("1204.00");
    const income = await prisma.workshopCashMovement.findMany({ where: { organizationId: org, tipo: "INGRESO" } });
    expect(income.map((row) => money(row.monto))).toEqual(["1000.00"]);
    const now = new Date(), numbers = await workshopNumbers(prisma, org, TZ, now), board = await loadPanelBoard(prisma, org, TZ, now, true);
    expect([numbers.receivable, numbers.receivableOrders, numbers.incomeToday, numbers.incomeMonth]).toEqual(["1204", 1, "1000", "1000"]);
    // Las pantallas de fuera de Talleres dicen lo mismo que el Panel.
    expect(board.incomeToday).toBe(numbers.incomeToday);
    expect([board.quote.count, board.approve.count, board.shop.count, board.collect.count]).toEqual([numbers.toQuote, numbers.approve, numbers.shop, numbers.collect]);
    expect((await getWorkshopBellItems(org, "OWNER")).find((item) => item.type === "workshop_payment")).toMatchObject({ label: "Pago registrado", detail: expect.stringContaining("$1,000.00") });
  });

  it("devolver el pago regresa el saldo y sale de Caja; cancelar regresa la pieza y conserva el historial", async () => {
    await workshop.refundWorkshopOrder(orderId, { requestKey: key(), reason: "Cobro equivocado", amount: "1000.00", method: "EFECTIVO", version: (await order()).updatedAt.toISOString() });
    expect(money((await order()).saldo)).toBe("2204.00");
    // Iniciar la reparación descuenta la pieza.
    await prisma.workshopWorkOrder.update({ where: { id: orderId }, data: { estado: "DIAGNOSTICO", diagnostico: "Balatas gastadas" } });
    await workshop.advanceWorkshopOrder(orderId, "EN_REPARACION", (await order()).updatedAt.toISOString());
    expect(await getWorkshopStock(partId)).toBe("2");
    const issued = await prisma.workshopInventoryMovement.findFirstOrThrow({ where: { workOrderId: orderId, tipo: "SALIDA_ORDEN" } });
    await workshop.cancelWorkshopOrder(orderId, { requestKey: key(), reason: "Cliente canceló", amount: "0", method: "EFECTIVO", version: (await order()).updatedAt.toISOString(), returns: [{ movementId: issued.id, quantity: "1" }], confirmed: true });
    expect(await order()).toMatchObject({ estado: "CANCELADA" });
    expect(await getWorkshopStock(partId)).toBe("3");
    const cash = await prisma.workshopCashMovement.findMany({ where: { workOrderId: orderId }, orderBy: { fecha: "asc" } });
    expect(cash.map((row) => [row.tipo, money(row.monto)])).toEqual([["INGRESO", "1000.00"], ["EGRESO", "1000.00"]]);
    expect(await prisma.workshopInventoryMovement.count({ where: { workOrderId: orderId } })).toBe(2);
    expect((await workshopNumbers(prisma, org, TZ, new Date())).receivable).toBe("0");
  });

  it("el PDF lee teléfono, dirección y horario de la configuración, y si falta algo lo dice", async () => {
    expect(await workshopBusiness(org)).toEqual({ phone: "8711079931", address: "Burocratas 515, Col. Burócratas del Estado, 64380 Monterrey, N.L.", hours: "Lun a Vie 9:00 a 19:00 · Sáb 9:00 a 15:00", timezone: TZ });
    const pdf = await quotePdf(new Request("http://localhost/q"), { params: Promise.resolve({ id: quoteId }) });
    expect([pdf.status, pdf.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    expect(await workshopBusiness(other)).toEqual({ phone: null, address: null, hours: null, timezone: TZ });
  });

  it("los festivos cierran de fábrica en el sitio y en la agenda interna, y abrir uno lo vuelve a ofrecer", async () => {
    // Un festivo oficial dentro de los próximos 30 días cuando lo hay; la regla general se prueba en holidays.test.ts.
    const now = new Date("2026-12-20T18:00:00Z");
    vi.useFakeTimers({ now, toFake: ["Date"] });
    try {
      const both = async (day: string) => [(await getArrivalSlots(day, now)).slots.length, (await getWorkshopSlots(serviceId, day)).length];
      expect(officialHolidays(2026)).toContain("2026-12-25");
      expect(await both("2026-12-25")).toEqual([0, 0]);
      expect(await both("2027-01-01")).toEqual([0, 0]);
      expect(await both("2026-12-28")).toEqual([20, 20]);
      const settings = { vigenciaDias: 15, garantiaDias: 90, garantiaKm: 5000, diasCerrados: [] };
      await workshop.saveWorkshopSettings({ ...settings, festivosAbiertos: ["2026-12-25"] });
      expect(await both("2026-12-25")).toEqual([20, 20]);
      expect(await both("2027-01-01")).toEqual([0, 0]);
      await workshop.saveWorkshopSettings({ ...settings, festivosAbiertos: [] });
      expect(await both("2026-12-25")).toEqual([0, 0]);
    } finally { vi.useRealTimers(); }
  });

  it("un teléfono que ya existe se avisa al dar de alta un auto y al agendar, también si solo es contacto del CRM", async () => {
    const vehicle = { customerId: "", newCustomer: { name: "Otra Persona", phone: "81 0000 0023" }, marca: "Kia", modelo: "Rio", anio: "2021", placas: "PRB27X" };
    const cars = () => prisma.workshopVehicle.count({ where: { organizationId: org } });
    const total = await cars();
    expect(await workshop.createWorkshopVehicle(vehicle)).toMatchObject({ owner: { name: "PRUEBA AMBAR 23DIC", customer: true, vehicles: ["Nissan Versa 2022 PRB23D"] } });
    const appointment = { serviceId, startsAt: new Date(Date.now() + 86_400_000).toISOString(), vehicle };
    expect(await createWorkshopAppointment(appointment)).toMatchObject({ owner: { name: "PRUEBA AMBAR 23DIC" } });
    expect(await cars()).toBe(total);
    await prisma.lead.create({ data: { organizationId: org, name: "Solo Contacto", phone: "+528100000099", phoneKey: "8100000099" } });
    expect(await workshop.createWorkshopVehicle({ ...vehicle, newCustomer: { name: "Alguien", phone: "8100000099" } })).toMatchObject({ owner: { name: "Solo Contacto", customer: false } });
    expect(await workshop.createWorkshopVehicle({ ...vehicle, phoneConfirmed: true })).toMatchObject({ id: expect.any(String) });
    expect(await cars()).toBe(total + 1);
    // Con el teléfono de otra organización no se avisa ni se revela de quién es.
    as(other, otherUser);
    try { expect(await workshop.createWorkshopVehicle({ ...vehicle, placas: "OTRA1" })).toMatchObject({ id: expect.any(String) }); } finally { as(org, userId); }
  });

  it("la cita pedida en el sitio aparece en «Por atender» aunque el contacto ya exista, y al confirmarla sale", async () => {
    const day = async () => { for (let i = 2; i < 12; i++) { const date = new Date(Date.now() + i * 86_400_000).toISOString().slice(0, 10), { slots } = await getArrivalSlots(date); if (slots.length) return slots[0]; } throw new Error("sin horarios"); };
    const booking = { requestKey: key(), name: "Solo Contacto", phone: "8100000099", startsAt: await day(), consent: true as const, source: "web" as const, marca: "Mazda", modelo: "3" };
    await bookArrival(booking as Parameters<typeof bookArrival>[0]);
    await bookArrival(booking as Parameters<typeof bookArrival>[0]);
    const pending = await listWebAppointments(prisma, org, new Date());
    expect(pending).toMatchObject([{ name: "Solo Contacto", origin: "web", needsDecision: false }]);
    expect((await workshopNumbers(prisma, org, TZ, new Date())).webAppointments).toBe(1);
    expect((await getWorkshopBellItems(org, "OWNER")).filter((item) => item.type === "workshop_appointment")).toHaveLength(1);
    expect(await getWorkshopBellItems(org, "AGENT")).toEqual([]);
    expect(await getWorkshopBellItems(other, "OWNER")).toEqual([]);
    await updateAppointmentStatus(pending[0].id, "CONFIRMED");
    expect(await listWebAppointments(prisma, org, new Date())).toEqual([]);
  });

  it("apagar un aviso lo quita de la campana sin tocar los demás", async () => {
    const quote = await sentQuote((await prisma.workshopVehicle.findFirstOrThrow({ where: { organizationId: org, placas: "PRB23D" } })).id, [{ tipo: "SERVICIO", concepto: "Revisión", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "900.00" }]);
    await workshop.approveWorkshopQuote(quote, { via: "WhatsApp", reference: "Prueba" });
    const kinds = async () => (await getWorkshopBellItems(org, "OWNER")).map((item) => item.type);
    expect(await kinds()).toEqual(expect.arrayContaining(["workshop_approved", "workshop_payment"]));
    await workshop.saveWorkshopSettings({ vigenciaDias: 15, garantiaDias: 90, garantiaKm: 5000, avisosApagados: ["approved"] });
    expect(await kinds()).not.toContain("workshop_approved");
    expect(await kinds()).toContain("workshop_payment");
  });

  it("escalar una conversación deja una sola tarea en el CRM y resolverla la cierra", async () => {
    const { id } = await prisma.conversation.create({ data: { organizationId: org, channel: "webchat", contactName: "Visitante", contactPhone: "8100000050" } });
    await escalateConversation(id);
    const { taskForEscalation } = await import("@/lib/workshop/auto-tasks");
    await taskForEscalation(org, id);
    expect(await prisma.task.findMany({ where: { organizationId: org, title: { contains: "Visitante" } } })).toMatchObject([{ id: `escalada-${id}`, status: "OPEN", priority: "HIGH", assigneeId: userId }]);
    await resolveConversation(id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: `escalada-${id}` } })).status).toBe("DONE");
  });

  it("la IA lee precios, horario y teléfono vivos, y nunca inventa el precio que falta", async () => {
    await workshop.saveWorkshopService(null, { nameEs: "Afinación mayor", nameEn: "Tune-up", precioVentaNeto: "1250.00", duracionMin: "60", active: true });
    await workshop.saveWorkshopService(null, { nameEs: "Diagnóstico eléctrico", nameEn: "Electrical", active: true });
    const facts = await workshopFacts(org);
    expect(facts).toContain("- Afinación mayor: $1,250.00 MXN, about 60 min");
    expect(facts).toContain("- Diagnóstico eléctrico: price to be set");
    expect(facts).toContain("8711079931");
    expect(facts).toContain("Lun a Vie 9:00 a 19:00");
    await prisma.organizationModule.updateMany({ where: { organizationId: other, module: "WORKSHOP" }, data: { status: "SUSPENDED" } });
    expect(await workshopFacts(other)).toBe("");
  });

  it("abrir un festivo manda aunque la misma fecha siga en la lista de cerrados: sitio, cita interna y chat dicen lo mismo", async () => {
    const now = new Date("2026-12-28T16:00:00Z");
    vi.useFakeTimers({ now, toFake: ["Date"] });
    try {
      const { liveChatText } = await import("@/lib/workshop/chat-live");
      const both = async () => [(await getArrivalSlots("2027-01-01", now)).slots.length, (await getWorkshopSlots(serviceId, "2027-01-01")).length];
      const chat = async (text: string, lang: "es" | "en" = "es") => (await liveChatText(org, "day", text, lang, now))?.text;
      const settings = { vigenciaDias: 15, garantiaDias: 90, garantiaKm: 5000 };
      await prisma.workshopSettings.update({ where: { organizationId: org }, data: { diasCerrados: ["2027-01-01"], festivosAbiertos: [] } });
      expect(await both()).toEqual([0, 0]);
      expect(await chat("¿Abren el 1 de enero?")).toBe("El viernes 1 de enero estamos cerrados. Nuestro horario normal: Lun a Vie 9:00 a 19:00 · Sáb 9:00 a 15:00.");
      expect(await chat("Are you open on January 1?", "en")).toContain("we are closed. Our regular hours: Mon to Fri 9:00 to 19:00");
      // Como lo dejó Muse: la fecha en las dos listas.
      await prisma.workshopSettings.update({ where: { organizationId: org }, data: { festivosAbiertos: ["2027-01-01"] } });
      expect(await both()).toEqual([20, 20]);
      expect(await chat("¿Abren el 1 de enero?")).toBe("El viernes 1 de enero sí abrimos: 9:00 a 19:00.");
      await workshop.saveWorkshopSettings({ ...settings, festivosAbiertos: ["2027-01-01"], diasCerrados: ["2027-01-01", "2027-01-08"] });
      expect((await prisma.workshopSettings.findUniqueOrThrow({ where: { organizationId: org } })).diasCerrados).toEqual(["2027-01-08"]);
      await workshop.saveWorkshopSettings({ ...settings, festivosAbiertos: [], diasCerrados: [] });
      expect(await both()).toEqual([0, 0]);
      expect(await chat("¿Abren mañana?")).toBe("El martes 29 de diciembre sí abrimos: 9:00 a 19:00.");
      expect(await chat("¿abren en el puente?")).toContain("Próximos días cerrados: viernes 1 de enero");
    } finally { vi.useRealTimers(); }
  });

  it("cita interna con servicio del catálogo: 60 min editables, y ocupa ese tiempo en el sitio", async () => {
    const now = new Date("2026-12-28T16:00:00Z");
    vi.useFakeTimers({ now, toFake: ["Date"] });
    try {
      const catalog = await prisma.workshopService.findFirstOrThrow({ where: { organizationId: org, nameEs: "Afinación mayor" } });
      const vehicle = await prisma.workshopVehicle.findFirstOrThrow({ where: { organizationId: org } });
      const day = "2027-01-06", at = (hour: string) => new Date(`${day}T${hour}:00-06:00`).toISOString();
      const long = await getWorkshopSlots(serviceId, day, 60);
      expect([long.length, long.at(-1)]).toEqual([19, at("18:00")]);
      const book = (startsAt: string, durationMinutes?: number) => createWorkshopAppointment({ serviceId, catalogServiceId: catalog.id, durationMinutes, startsAt, vehicleId: vehicle.id });
      const first = await book(at("09:00")), second = await book(at("11:00"), 90);
      const rows = await prisma.appointment.findMany({ where: { id: { in: [first, second].map((r) => ("id" in r ? r.id : "")) } }, orderBy: { startTime: "asc" } });
      expect(rows.map((r) => [r.title, (r.endTime.getTime() - r.startTime.getTime()) / 60_000])).toEqual([["Afinación mayor", 60], ["Afinación mayor", 90]]);
      expect(rows[0]).toMatchObject({ leadId: expect.any(String), metadata: { workshopService: { id: catalog.id, minutes: 60 }, customerId: vehicle.customerId, vehicle: { id: vehicle.id } } });
      const web = (await getArrivalSlots(day, now)).slots;
      for (const hour of ["09:00", "09:30", "11:00", "11:30", "12:00"]) expect(web).not.toContain(at(hour));
      for (const hour of ["10:00", "10:30", "12:30"]) expect(web).toContain(at(hour));
      await expect(getWorkshopSlots(serviceId, day, 1000)).rejects.toThrow("La duración va de 5 minutos a 10 horas");
      expect(await getWorkshopSlots(serviceId, "2027-01-01", 60)).toEqual([]);
      await prisma.appointment.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    } finally { vi.useRealTimers(); }
  });

  it("el chat da el precio del catálogo o dice que se cotiza, y usa la dirección de Configuración", async () => {
    const { liveChatText } = await import("@/lib/workshop/chat-live");
    const say = async (id: string, text: string) => (await liveChatText(org, id, text, "es"))!.text;
    expect(await say("service:afinacion-mayor", "¿Cuánto cuesta la afinación mayor?")).toContain("precio de lista $1,250.00 MXN más IVA");
    const oil = await say("service:aceite-filtros", "precio del cambio de aceite");
    expect(oil).toContain("se cotiza según tu vehículo"); expect(oil).not.toMatch(/\$|\d/);
    expect(await say("location", "¿dónde están?")).toContain("Burocratas 515");
    await prisma.workshopSettings.update({ where: { organizationId: org }, data: { direccion: "Calle Nueva 1, Monterrey" } });
    expect(await say("hours_location", "horario y dirección")).toContain("Estamos en Calle Nueva 1, Monterrey. Teléfono y WhatsApp: 871 107 9931.");
    await prisma.workshopSettings.update({ where: { organizationId: org }, data: { direccion: null } });
  });

  it("dejar los datos en el chat se liga al contacto que ya tiene ese teléfono y no crea otro", async () => {
    const { saveChatContact } = await import("@/lib/workshop/web-chat");
    const phoneKey = "8100000961";
    const { id } = await prisma.lead.create({ data: { organizationId: org, name: "PRUEBA MUSE", phone: "+528100000961", phoneKey, source: "landing" } });
    const leave = (n: number, name: string) => saveChatContact(org, { sessionId: `sesion-ronda-chat-${n}`, name, phone: "+528100000961", message: "Quiero cotizar cambio de aceite", operationId: `operacion-ronda-${n}`, contactVersion: 0, privacyVersion: "wolf-2026-12" });
    for (const [n, name] of [[1, "PRUEBA-MUSE"], [2, "Otro Nombre"]] as const) {
      const saved = await leave(n, name);
      if (saved.status !== "saved") throw new Error("no se guardó");
      const conversation = await prisma.conversation.findUniqueOrThrow({ where: { id: saved.conversationId }, include: { messages: true } });
      expect(conversation).toMatchObject({ leadId: id, status: "ESCALATED" });
      expect(conversation.messages.some((m) => m.content.includes("Dejaron otros datos en este chat: Otro Nombre"))).toBe(n === 2);
    }
    expect(await prisma.lead.findMany({ where: { organizationId: org, phoneKey } })).toMatchObject([{ id, name: "PRUEBA MUSE" }]);
  });

  it("fusionar duplicados conserva autos, cotizaciones, citas, tareas y notas en el contacto que queda", async () => {
    const customer = await prisma.customer.findFirstOrThrow({ where: { organizationId: org, phoneKey: "8100000023" }, include: { workshopVehicles: true } });
    const [keep, extra] = await Promise.all(["PRUEBA AMBAR", "PRUEBA AMBAR 23DIC (repetido)"].map((name) => prisma.lead.create({ data: { organizationId: org, name, phone: "+528100000023", phoneKey: "8100000023" } })));
    await prisma.customer.update({ where: { id: customer.id }, data: { leadId: extra.id } });
    await prisma.appointment.create({ data: { organizationId: org, leadId: extra.id, title: "Visita", startTime: new Date(), endTime: new Date(Date.now() + 1_800_000) } });
    await prisma.task.create({ data: { organizationId: org, leadId: extra.id, title: "Llamar" } });
    const quotes = await prisma.workshopQuote.count({ where: { organizationId: org, customerId: customer.id } });
    await mergeLeads(keep.id, extra.id);
    const after = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id }, include: { workshopVehicles: true } });
    expect(after.leadId).toBe(keep.id);
    expect(after.workshopVehicles).toHaveLength(customer.workshopVehicles.length);
    expect(await prisma.workshopQuote.count({ where: { organizationId: org, customerId: customer.id } })).toBe(quotes);
    expect(quotes).toBeGreaterThan(1);
    expect([await prisma.appointment.count({ where: { leadId: keep.id } }), await prisma.task.count({ where: { leadId: keep.id, title: "Llamar" } })]).toEqual([1, 1]);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: extra.id } })).deletedAt).not.toBeNull();
    await expect(mergeLeads(keep.id, extra.id)).rejects.toThrow();
  });

  it("los seguimientos de taller se abren y se cierran solos: auto listo, saldo a crédito y cita", async () => {
    const { syncOrderTasks, syncAppointmentTask } = await import("@/lib/workshop/auto-tasks");
    const status = async (id: string) => (await prisma.task.findUnique({ where: { id }, select: { status: true } }))?.status;
    const vehicle = await workshop.createWorkshopVehicle({ customerId: "", newCustomer: { name: "Seguimiento Prueba", phone: "8100000123" }, marca: "Kia", modelo: "Rio", anio: "2020", placas: "SEG001", kilometrajeActual: "1000" });
    const id = await sentQuote(vehicle.id!, [{ tipo: "SERVICIO", concepto: "Afinación", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "1000.00" }]);
    await workshop.approveWorkshopQuote(id, { via: "WhatsApp", reference: "Prueba" });
    const work = (await workshop.convertWorkshopQuote(id)).id, ready = `orden-lista-${work}`, credit = `orden-saldo-${work}`;
    const to = (estado: "LISTA_PARA_ENTREGA" | "ENTREGADA") => prisma.workshopWorkOrder.update({ where: { id: work }, data: { estado, creditoAutorizadoEn: new Date() } });
    await to("LISTA_PARA_ENTREGA"); await syncOrderTasks(org, work); await syncOrderTasks(org, work);
    expect([await status(ready), await status(credit)]).toEqual(["OPEN", undefined]);
    await to("ENTREGADA"); await syncOrderTasks(org, work);
    expect([await status(ready), await status(credit)]).toEqual(["DONE", "OPEN"]);
    await workshop.recordWorkshopOrderPayment(work, { requestKey: key(), monto: "1160.00", metodo: "EFECTIVO" });
    expect(await status(credit)).toBe("DONE");

    const start = new Date(Date.now() + 5 * 86_400_000), later = new Date(start.getTime() + 86_400_000);
    const visit = await prisma.appointment.create({ data: { organizationId: org, title: "Visita", startTime: start, endTime: new Date(start.getTime() + 1_800_000), status: "SCHEDULED" } });
    await syncAppointmentTask(org, visit.id);
    const reminder = () => prisma.task.findUniqueOrThrow({ where: { id: `cita-${visit.id}` } });
    expect((await reminder()).dueAt?.getTime()).toBe(start.getTime() - 86_400_000);
    await prisma.appointment.update({ where: { id: visit.id }, data: { startTime: later } }); await syncAppointmentTask(org, visit.id);
    expect((await reminder()).dueAt?.getTime()).toBe(later.getTime() - 86_400_000);
    await prisma.appointment.update({ where: { id: visit.id }, data: { status: "CANCELLED" } }); await syncAppointmentTask(org, visit.id);
    expect((await reminder()).status).toBe("DONE");
    await syncOrderTasks(other, work); // otro negocio no toca nada
    expect(await prisma.task.count({ where: { organizationId: other } })).toBe(0);
  });

  it("entregar una orden suma una visita de lealtad al cliente inscrito, y repetirlo no suma otra", async () => {
    const { loyaltyVisitForDelivery } = await import("@/lib/workshop/loyalty-visit");
    const work = await prisma.workshopWorkOrder.findFirstOrThrow({ where: { organizationId: org, estado: "ENTREGADA" }, select: { id: true, customerId: true } });
    expect(await loyaltyVisitForDelivery(org, work.id, userId)).toBe(false); // sin inscribirse no hay visita
    const program = await prisma.loyaltyProgram.create({ data: { organizationId: org, name: "Cliente frecuente", isPrimary: true, versions: { create: { organizationId: org, version: 1, visitGoal: 5, rewardType: "FREE_ITEM", rewardName: "Revisión sin costo" } } } });
    const member = await prisma.loyaltyMember.create({ data: { organizationId: org, programId: program.id, customerId: work.customerId, name: "Seguimiento Prueba", whatsapp: "+528100000123", whatsappKey: "8100000123", postalCode: "64000", publicToken: key(), consentTextVersion: "prueba", consentAt: new Date() } });
    expect(await loyaltyVisitForDelivery(org, work.id, userId)).toBe(true);
    await loyaltyVisitForDelivery(org, work.id, userId);
    expect(await prisma.loyaltyMember.findUniqueOrThrow({ where: { id: member.id }, select: { cycleVisits: true, totalVisits: true } })).toEqual({ cycleVisits: 1, totalVisits: 1 });
    expect(await loyaltyVisitForDelivery(other, work.id, otherUser)).toBe(false);
  });
});
