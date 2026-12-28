// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestUser, takeWolfSlug } from "@/test/helpers";

const auth = vi.fn();
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const workshop = await import("./workshop");
const { mergeLeads } = await import("./leads");
const { POST: uploadPhoto } = await import("@/app/api/workshop/orders/[id]/photos/route");
const { GET: publicBusiness } = await import("@/app/api/workshop/public/business/route");
const { bookArrival, getArrivalSlots } = await import("@/lib/workshop/arrival-booking");
const { submitWolfInquiry } = await import("@/lib/workshop/landing");
const { saveChatContact } = await import("@/lib/workshop/web-chat");
const { workshopBusiness } = await import("@/lib/workshop/business");
const { liveChatText } = await import("@/lib/workshop/chat-live");
const { listWebAppointments } = await import("@/lib/workshop/web-appointments");

const key = () => crypto.randomUUID();
const PUBLIC = "https://apptest.reymen.mx";

/** Correcciones tras la segunda vuelta en TEST del 28 de diciembre de 2026. */
describe("Taller Wolf · correcciones de la segunda vuelta", () => {
  let org = "", userId = "", png: Buffer;
  let release = async () => {};
  beforeAll(async () => {
    release = await takeWolfSlug();
    org = (await createTestOrg("Taller Wolf Vuelta")).id;
    await prisma.organization.update({ where: { id: org }, data: { timezone: "America/Monterrey", customPlan: true, slug: "taller-wolf" } });
    for (const mod of ["WORKSHOP", "AI_WHATSAPP"] as const) await prisma.organizationModule.upsert({ where: { organizationId_module: { organizationId: org, module: mod } }, update: { status: "ACTIVE" }, create: { organizationId: org, module: mod, status: "ACTIVE", source: "ADMIN_GRANTED" } });
    userId = (await createTestUser(org, "OWNER", "vuelta")).id;
    auth.mockResolvedValue({ user: { id: userId, role: "OWNER", organizationId: org } });
    const serviceId = (await prisma.service.create({ data: { organizationId: org, name: "Recepción", durationMinutes: 30, bufferMinutes: 0 } })).id;
    for (const [name, value] of [["WORKSHOP_WOLF_ORG_ID", org], ["WORKSHOP_WOLF_LANDING_ENABLED", "true"], ["WORKSHOP_WOLF_BOOKING_ENABLED", "true"], ["WORKSHOP_WOLF_ARRIVAL_SERVICE_ID", serviceId]]) vi.stubEnv(name, value);
    await prisma.availabilityRule.createMany({ data: [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ organizationId: org, dayOfWeek, startMinute: 540, endMinute: dayOfWeek === 6 ? 900 : 1140 })) });
    png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "white" } }).png().toBuffer();
  }, 60_000);
  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const id of [org]) {
      if (!id) continue;
      const where = { organizationId: id };
      for (const table of ["auditLog", "task", "workshopCashMovement", "workshopInventoryMovement", "workshopPurchaseLine", "workshopPurchase", "workshopPhoto", "workshopOrderItem", "workshopWorkOrder", "workshopQuoteItem", "workshopQuote", "workshopLeadRequest", "workshopVehicle", "workshopPart", "workshopFolioCounter", "workshopSettings", "workshopService", "loyaltyVisit", "loyaltyReward", "loyaltyMember", "loyaltyProgramVersion", "loyaltyProgram"] as const)
        await (prisma[table] as unknown as { deleteMany(args: object): Promise<unknown> }).deleteMany({ where: table === "loyaltyProgramVersion" ? { program: where } : where });
      await cleanupOrg(id);
    }
    await release();
  });

  /** Como llega en TEST: Next arma la URL con el host interno y el navegador manda el dominio público. */
  const send = (id: string, bytes: Uint8Array, { origin = PUBLIC, phase = "RECEPCION", name = "foto.png" } = {}) => {
    const form = new FormData(); form.set("phase", phase); form.set("file", new File([Uint8Array.from(bytes)], name));
    return uploadPhoto(new Request(`https://0.0.0.0:3000/api/workshop/orders/${id}/photos`, { method: "POST", headers: { origin, host: "apptest.reymen.mx" }, body: form }), { params: Promise.resolve({ id }) });
  };

  it("recepción con foto → diagnóstico → iniciar baja 3 a 2 → cancelar con 1 pieza regresa a 3, con historial", async () => {
    const { id: partId } = await workshop.createWorkshopPart({ sku: "PRUEBA-AMBAR-23DIC", nombre: "Balata cerámica ámbar", unidad: "pza", costoNeto: "400.00", precioVentaNeto: "650.00", stockMinimo: "1" });
    await workshop.createWorkshopPurchase({ requestKey: key(), proveedor: "Proveedor prueba", paid: false, lines: [{ partId, cantidad: "3", costoUnitarioNeto: "400.00" }] });
    const vehicle = await workshop.createWorkshopVehicle({ customerId: "", newCustomer: { name: "PRUEBA FOTO", phone: "8100000071" }, marca: "Nissan", modelo: "Versa", anio: "2022", placas: "FOTO01", kilometrajeActual: "50000" });
    const quote = await workshop.createWorkshopQuote({ creationKey: key(), vehicleId: vehicle.id!, servicioTitulo: "PRUEBA", items: [{ tipo: "REFACCION", partId, concepto: "Balata", cantidad: "1", unidad: "pza", precioUnitarioNeto: "650.00", costoUnitarioNeto: "400.00" }] });
    await workshop.issueWorkshopQuote(quote.id); await workshop.markWorkshopQuoteSent(quote.id); await workshop.approveWorkshopQuote(quote.id, { via: "WhatsApp", reference: "Prueba" });
    const { id } = await workshop.convertWorkshopQuote(quote.id);
    const version = async () => (await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id } })).updatedAt.toISOString();
    const stock = () => workshop.getWorkshopPartStock(partId);
    const reception = async (diagnostico?: string) => workshop.saveWorkshopReception(id, { version: await version(), kilometrajeIngreso: 50100, nivelCombustible: "medio", fallaReportada: "Rechinan", diagnostico, danosPrevios: "ninguno", testigos: "ninguno", pertenencias: "ninguna" });
    await reception();
    // Con todo capturado, el aviso dice que solo falta la foto y dónde subirla.
    await expect(workshop.advanceWorkshopOrder(id, "DIAGNOSTICO", await version())).rejects.toThrow("Solo falta la foto de recepción. Súbela en «Subir foto · recepción»");

    const cause = async (response: Response) => [response.status, (await response.json()).error];
    expect(await cause(await send(id, png, { origin: "https://ajeno.example" }))).toEqual([403, "origin"]);
    expect(await cause(await send(id, Buffer.from("esto no es una foto")))).toEqual([415, "format"]);
    expect(await cause(await send(id, Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1")))).toEqual([415, "heic"]);
    expect(await cause(await send(id, png.subarray(0, 40)))).toEqual([400, "unreadable"]);
    expect(await cause(await send(id, png, { phase: "PROCESO" }))).toEqual([409, "state"]);
    expect(await prisma.workshopPhoto.count({ where: { workOrderId: id } })).toBe(0);
    expect((await send(id, png)).status).toBe(201);

    await workshop.advanceWorkshopOrder(id, "DIAGNOSTICO", await version());
    expect(await stock()).toBe("3");
    await reception("Balatas gastadas");
    await workshop.advanceWorkshopOrder(id, "EN_REPARACION", await version());
    expect(await stock()).toBe("2");
    const issued = await prisma.workshopInventoryMovement.findFirstOrThrow({ where: { workOrderId: id, tipo: "SALIDA_ORDEN" } });
    await workshop.cancelWorkshopOrder(id, { requestKey: key(), reason: "Prueba de cancelación", amount: "0", method: "EFECTIVO", version: await version(), returns: [{ movementId: issued.id, quantity: "1" }], confirmed: true });
    expect(await stock()).toBe("3");
    const history = await prisma.workshopInventoryMovement.findMany({ where: { partId }, orderBy: { createdAt: "asc" } });
    expect(history.map((row) => [row.tipo, row.cantidad.toString()])).toEqual([["ENTRADA_COMPRA", "3"], ["SALIDA_ORDEN", "1"], ["DEVOLUCION", "1"]]);
  });

  it("fusionar el par PRUEBA-MUSE deja un contacto con citas, solicitudes, tareas, chat y auto, y los envíos nuevos no crean otro", async () => {
    const phone = "+528100000099", phoneKey = "8100000099";
    const [keep, extra] = [
      await prisma.lead.create({ data: { organizationId: org, name: "PRUEBA-MUSE", phone, phoneKey, source: "landing", notes: "Primera nota", createdAt: new Date(Date.now() - 86_400_000) } }),
      await prisma.lead.create({ data: { organizationId: org, name: "PRUEBA-MUSE", phone, phoneKey, source: "webchat", notes: "Segunda nota", externalId: "webchat:sesion-vieja-muse" } }),
    ];
    const start = new Date("2026-12-29T16:30:00Z");
    for (const lead of [keep, extra]) {
      await prisma.workshopLeadRequest.create({ data: { organizationId: org, leadId: lead.id, requestKey: key(), marca: "Mazda", modelo: "3", anio: 2020, servicioFalla: "Cambio de aceite" } });
      await prisma.task.create({ data: { organizationId: org, leadId: lead.id, title: "Contestar a PRUEBA-MUSE" } });
    }
    const visit = await prisma.appointment.create({ data: { organizationId: org, leadId: extra.id, title: "Afinación", startTime: start, endTime: new Date(start.getTime() + 3_600_000) } });
    const chat = await prisma.conversation.create({ data: { organizationId: org, leadId: extra.id, channel: "webchat", contactHandle: "web:sesion-vieja-muse", contactPhone: phone, phoneKey } });
    const customer = await prisma.customer.create({ data: { organizationId: org, leadId: extra.id, name: "PRUEBA-MUSE", phone, phoneKey, workshopVehicles: { create: { organizationId: org, marca: "Mazda", modelo: "3", placas: "MUSE01" } } } });
    const pending = async () => (await prisma.workshopLeadRequest.findMany({ where: { organizationId: org, lead: { deletedAt: null, phoneKey } } })).length;

    await mergeLeads(keep.id, extra.id);

    const alive = () => prisma.lead.findMany({ where: { organizationId: org, phoneKey, deletedAt: null } });
    expect(await alive()).toMatchObject([{ id: keep.id, notes: "Primera nota\n\nSegunda nota" }]);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: visit.id } }))).toMatchObject({ leadId: keep.id, startTime: start });
    expect((await prisma.conversation.findUniqueOrThrow({ where: { id: chat.id } })).leadId).toBe(keep.id);
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: customer.id }, include: { workshopVehicles: true } })).toMatchObject({ leadId: keep.id, workshopVehicles: [{ placas: "MUSE01" }] });
    expect(await prisma.task.count({ where: { leadId: keep.id, title: "Contestar a PRUEBA-MUSE" } })).toBe(2);
    expect(await pending()).toBe(2);

    // Cotizar, agendar y chat (también desde la misma pestaña que creó el contacto fusionado).
    await submitWolfInquiry(org, { requestKey: key(), name: "Prueba Muse", phone: "8100000099", marca: "Mazda", modelo: "3", anio: 2020, servicioFalla: "Frenos rechinan", consent: true } as Parameters<typeof submitWolfInquiry>[1]);
    let slot = "";
    for (let i = 2; !slot && i < 12; i++) slot = (await getArrivalSlots(new Date(Date.now() + i * 86_400_000).toISOString().slice(0, 10))).slots[0] ?? "";
    await bookArrival({ requestKey: key(), name: "PRUEBA-MUSE", phone: "8100000099", startsAt: slot, consent: true, source: "smartcard" } as Parameters<typeof bookArrival>[0]);
    for (const session of ["sesion-vieja-muse", "sesion-nueva-muse"]) expect(await saveChatContact(org, { sessionId: session, name: "PRUEBA-MUSE", phone, message: "Hola", operationId: `op-${session}`, contactVersion: 0, privacyVersion: "wolf-2026-12" })).toMatchObject({ status: "saved" });
    expect((await alive()).map((lead) => lead.id)).toEqual([keep.id]);
    expect(await pending()).toBe(3);
    expect((await listWebAppointments(prisma, org, new Date())).map((row) => row.leadId)).toEqual([keep.id]);
  });

  it("cambiar dirección u horario en su única fuente cambia a la vez sitio, chat, horarios y PDF", async () => {
    const site = async () => (await publicBusiness(new Request("https://0.0.0.0:3000/api/workshop/public/business"))).json();
    expect(await site()).toMatchObject({ address: "Burocratas 515, Col. Burócratas del Estado, 64380 Monterrey, N.L.", timezone: "America/Monterrey", week: { 1: [[540, 1140]], 6: [[540, 900]] } });
    await workshop.saveWorkshopSettings({ vigenciaDias: 15, garantiaDias: 90, garantiaKm: 5000, direccion: "Calle de Prueba 1, Monterrey" });
    await prisma.availabilityRule.updateMany({ where: { organizationId: org, dayOfWeek: 6 }, data: { endMinute: 840 } });
    const saturday = new Date(); saturday.setUTCDate(saturday.getUTCDate() + ((6 - saturday.getUTCDay() + 7) % 7 || 7));
    const slots = (await getArrivalSlots(saturday.toISOString().slice(0, 10))).slots;
    const last = slots.at(-1) && new Date(slots.at(-1)!).toLocaleTimeString("es-MX", { timeZone: "America/Monterrey", hour12: false, hour: "2-digit", minute: "2-digit" });
    expect(last).toBe("13:30");
    expect(await site()).toMatchObject({ address: "Calle de Prueba 1, Monterrey", week: { 6: [[540, 840]] } });
    expect((await workshopBusiness(org)).hours).toBe("Lun a Vie 9:00 a 19:00 · Sáb 9:00 a 14:00");
    const chat = (await liveChatText(org, "hours_location", "horario y dirección", "es"))!.text;
    expect(chat).toContain("Sáb 9:00 a 14:00"); expect(chat).toContain("Calle de Prueba 1, Monterrey");
  });
});
