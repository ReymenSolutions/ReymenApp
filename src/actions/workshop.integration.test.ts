// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { collectionAlertsWhere, DAY_MS } from "@/lib/workshop/collection-reminders";
import { createTestOrg, createTestUser, cleanupOrg } from "@/test/helpers";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";

const auth = vi.fn();
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));

const { reviseWorkshopQuote, closeWorkshopQuote, refundWorkshopOrder, cancelWorkshopOrder, settleWorkshopQuote, takeWorkshopOrder, toggleWorkshopCash, createWorkshopVehicle, createWorkshopQuote, setWorkshopQuoteIva, issueWorkshopQuote, markWorkshopQuoteSent, approveWorkshopQuote, convertWorkshopQuote, createWorkshopPart, previewWorkshopPurchase, createWorkshopPurchase, getWorkshopPartStock, saveWorkshopReception, advanceWorkshopOrder, addWorkshopAuthorizedLine, recordWorkshopOrderPayment, authorizeWorkshopCredit, deliverWorkshopOrder, setWorkshopInvoiceRequested, saveWorkshopSettings, setWorkshopNextService, saveWorkshopService } = await import("./workshop");
const { reportWorkshopPayment, reviewWorkshopPayment, postponeWorkshopCollection } = await import("./workshop");
const { seedWorkshopServices } = await import("@/lib/workshop/services");
const { GET: downloadQuotePdf } = await import("@/app/api/workshop/quotes/[id]/pdf/route");
const { GET: downloadOrderPdf } = await import("@/app/api/workshop/orders/[id]/pdf/route");
const { POST: uploadPhoto } = await import("@/app/api/workshop/orders/[id]/photos/route");
const { GET: readPhoto } = await import("@/app/api/workshop/photos/[id]/route");
const { POST: beforeAfter } = await import("@/app/api/workshop/orders/[id]/before-after/route");
const { loadOrderProfits } = await import("@/lib/workshop/profit");
const { submitWolfInquiry, wolfInquirySchema, getWolfLandingOrg } = await import("@/lib/workshop/landing");
const { createWorkshopVehicleFromRequest, markWorkshopRequestViewed, discardWorkshopRequest } = await import("./workshop");
const { POST: submitPublicInquiry } = await import("@/app/api/workshop/public/inquiries/route");

describe("workshop tenant integration", () => {
  let orgA: { id: string };
  let orgB: { id: string };
  let customerA: { id: string };
  let customerB: { id: string };
  let quoteId: string;
  let ownerId: string;
  async function orderVersion(id: string) {
    return (await prisma.workshopWorkOrder.findUniqueOrThrow({where:{id}})).updatedAt.toISOString();
  }

  beforeAll(async () => {
    orgA = await createTestOrg("Workshop A");
    orgB = await createTestOrg("Workshop B");
    await prisma.organizationModule.create({ data: { organizationId: orgA.id, module: "WORKSHOP", status: "ACTIVE", source: "ADMIN_GRANTED" } });
    await prisma.organizationModule.create({ data: { organizationId: orgB.id, module: "WORKSHOP", status: "ACTIVE", source: "ADMIN_GRANTED" } });
    customerA = await prisma.customer.create({ data: { organizationId: orgA.id, phone: "+528110000001", phoneKey: "8110000001", name: "Client A" } });
    customerB = await prisma.customer.create({ data: { organizationId: orgB.id, phone: "+528110000002", phoneKey: "8110000002", name: "Client B" } });
    ownerId = (await createTestUser(orgA.id, "OWNER", "workshop-owner")).id;
    auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
  });

  it("keeps shift changes idempotent and separate from cash income", async () => {
    const open = new FormData(); open.set("action","open");
    await toggleWorkshopCash(open);
    const read = () => prisma.workshopSettings.findUniqueOrThrow({where:{organizationId:orgA.id}});
    const started = (await read()).cajaAbiertaEn!;
    await toggleWorkshopCash(open);
    const close = new FormData(); close.set("action","close"); close.set("opened",started.toISOString());
    await toggleWorkshopCash(close);
    const ended = (await read()).cajaCerradaEn;
    expect(ended).toBeInstanceOf(Date);
    await toggleWorkshopCash(close);
    expect((await read()).cajaCerradaEn).toEqual(ended);
    expect(await prisma.workshopCashMovement.count({where:{organizationId:orgA.id}})).toBe(0);
  });

  afterAll(async () => {
    if (orgA) {
      await prisma.rateLimitHit.deleteMany({ where: { OR: [
        { key: { startsWith: `workshop-wolf-inquiry:${orgA.id}:` } },
        { key: `workshop-wolf-inquiry-total:${orgA.id}` },
        { key: { startsWith: `workshop-wolf-inquiry-phone:${orgA.id}:` } },
        { key: { startsWith: `workshop-photo:${orgA.id}:` } },
        { key: { startsWith: `workshop-before-after:${orgA.id}:` } },
      ] } });
      await prisma.auditLog.deleteMany({where:{organizationId:orgA.id}});
      await prisma.workshopReminderLog.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopReminderConsent.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopPhoto.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopCashMovement.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopInventoryMovement.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopPurchaseLine.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopPurchase.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopOrderItem.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopWorkOrder.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopMechanicDraft.deleteMany({where:{organizationId:orgA.id}});
      await prisma.workshopQuoteItem.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopQuote.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopLeadRequest.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopVehicle.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopPart.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopFolioCounter.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopSettings.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.workshopService.deleteMany({ where: { organizationId: orgA.id } });
      await prisma.organizationModule.deleteMany({ where: { organizationId: orgA.id, module: "WORKSHOP" } });
      await prisma.customer.deleteMany({ where: { organizationId: orgA.id } });
      await cleanupOrg(orgA.id);
    }
    if (orgB) {
      await prisma.workshopPart.deleteMany({where:{organizationId:orgB.id}});
      await prisma.workshopLeadRequest.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.lead.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.workshopReminderConsent.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.workshopVehicle.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.workshopSettings.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.workshopService.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.organizationModule.deleteMany({ where: { organizationId: orgB.id, module: "WORKSHOP" } });
      await prisma.customer.deleteMany({ where: { organizationId: orgB.id } });
      await cleanupOrg(orgB.id);
    }
  });

  it("rejects a customer from another organization", async () => {
    await expect(createWorkshopVehicle({ customerId: customerB.id, placas: "WRONG1", vin: "1HGCM82633A004352", marca: "Honda", modelo: "Accord", anio: "2020", kilometrajeActual: "10" })).rejects.toThrow(/organización/i);
  });

  it("seeds provisional services without prices and permits tenant-only edits", async () => {
    await prisma.$transaction((tx) => seedWorkshopServices(tx, orgA.id));
    expect(await prisma.workshopService.count({ where: { organizationId: orgA.id } })).toBe(11);
    const item = await prisma.workshopService.findFirstOrThrow({ where: { organizationId: orgA.id } });
    expect(item.precioVentaNeto).toBeNull();
    expect(item.costoNeto).toBeNull();
    await saveWorkshopService(item.id, { nameEs: item.nameEs, nameEn: item.nameEn, precioVentaNeto: "100.00", costoNeto: "40.00", active: true });
    await prisma.$transaction((tx) => seedWorkshopServices(tx, orgA.id));
    expect(await prisma.workshopService.count({ where: { organizationId: orgA.id } })).toBe(11);
    expect((await prisma.workshopService.findUniqueOrThrow({ where: { id: item.id } })).precioVentaNeto?.toFixed(2)).toBe("100.00");
    const other = await prisma.workshopService.create({ data: { organizationId: orgB.id, nameEs: "Servicio ajeno", nameEn: "Other service" } });
    await expect(saveWorkshopService(other.id, { nameEs: "Cambio", nameEn: "Change", active: true })).rejects.toThrow(/no disponible/i);
    auth.mockResolvedValue({ user: { id: ownerId, role: "AGENT", organizationId: orgA.id } });
    try { await expect(saveWorkshopService(item.id, { nameEs: "Cambio", nameEn: "Change", active: true })).rejects.toThrow(/No autorizado/i); }
    finally { auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } }); }
  });

  it("keeps the Wolf landing closed by default and turns a submitted Lead into a CRM customer and vehicle", async () => {
    expect(await getWolfLandingOrg()).toBeNull();
    expect((await submitPublicInquiry(new Request("http://localhost/api/workshop/public/inquiries", { method: "POST", body: "{}" }))).status).toBe(403);
    expect((await submitPublicInquiry(new Request("http://localhost/api/workshop/public/inquiries", { method: "POST", headers: { origin: "http://localhost" }, body: "{}" }))).status).toBe(404);
    process.env.WORKSHOP_WOLF_SITE_ORIGIN = "https://wolftest.example";
    try {
      expect((await submitPublicInquiry(new Request("http://localhost/api/workshop/public/inquiries", { method: "POST", headers: { origin: "https://otro.example" }, body: "{}" }))).status).toBe(403);
      expect((await submitPublicInquiry(new Request("http://localhost/api/workshop/public/inquiries", { method: "POST", headers: { origin: "https://wolftest.example" }, body: "{}" }))).status).toBe(404);
    } finally { delete process.env.WORKSHOP_WOLF_SITE_ORIGIN; }
    const input = wolfInquirySchema.parse({ requestKey: crypto.randomUUID(), name: "María Wolf", phone: "8711079912", marca: "Nissan", modelo: "Versa", anio: 2021, placas: " WOLF 9 ", kilometraje: 42000, servicioFalla: "Revisar frenos", consent: true, maintenanceConsent: true });
    const first = await submitWolfInquiry(orgA.id, input);
    const retry = await submitWolfInquiry(orgA.id, input);
    expect("id" in first && "id" in retry && retry.id === first.id).toBe(true);
    expect(await prisma.lead.count({ where: { organizationId: orgA.id, externalId: `workshop:${input.requestKey}` } })).toBe(1);
    if (!("id" in first)) throw new Error("request missing");
    const request = await prisma.workshopLeadRequest.findUniqueOrThrow({ where: { id: first.id }, include: { lead: true } });
    expect(request.placas).toBe("WOLF9");
    expect(request.lead.source).toBe("landing");
    expect((request.lead.metadata as { consent?: { maintenanceReminders?: boolean } })?.consent?.maintenanceReminders).toBe(true);
    auth.mockResolvedValue({ user: { id: ownerId, role: "VIEWER", organizationId: orgA.id } });
    await expect(markWorkshopRequestViewed(request.id)).rejects.toThrow(/autorizado/i);
    auth.mockResolvedValue({ user: { id: ownerId, role: "AGENT", organizationId: orgA.id } });
    expect((await markWorkshopRequestViewed(request.id)).updated).toBe(true);
    auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgB.id } });
    expect((await markWorkshopRequestViewed(request.id)).updated).toBe(false);
    await expect(createWorkshopVehicleFromRequest(request.id, "3N1CN7AP9ML812345", true)).rejects.toThrow();
    auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
    expect((await markWorkshopRequestViewed(request.id)).updated).toBe(false);
    expect((await prisma.workshopLeadRequest.findUniqueOrThrow({ where: { id: request.id } })).viewedById).toBe(ownerId);
    await expect(createWorkshopVehicleFromRequest(request.id, "3N1CN7AP9ML812345", false)).rejects.toThrow(/identidad/i);
    const vehicle = await createWorkshopVehicleFromRequest(request.id, "3N1CN7AP9ML812345", true);
    expect(vehicle.servicioFalla).toBe("Revisar frenos");
    const saved = await prisma.workshopVehicle.findUniqueOrThrow({ where: { id: vehicle.id }, include: { customer: true } });
    expect(saved.kilometrajeActual).toBe(42000);
    expect(saved.customer.leadId).toBe(request.leadId);
    expect(saved.customer.consentAccepted).toBe(false);
    expect((await prisma.workshopLeadRequest.findUniqueOrThrow({ where: { id: request.id } })).vehicleId).toBe(vehicle.id);
    await submitWolfInquiry(orgA.id, { ...input, requestKey: crypto.randomUUID(), phone: "8110000001" });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customerA.id } })).leadId).toBeNull();
    const publicInput = { ...input, requestKey: crypto.randomUUID(), phone: "8110000002", maintenanceConsent: false };
    const optionalInput = { ...publicInput, requestKey: crypto.randomUUID(), phone: "8110000003", placas: null, kilometraje: null };
    process.env.WORKSHOP_WOLF_SITE_ORIGIN = "https://wolftest.example";
    process.env.WORKSHOP_WOLF_LANDING_ENABLED = "true";
    process.env.WORKSHOP_WOLF_ORG_ID = orgA.id;
    try {
      const requestFromSite = () => new Request("http://localhost/api/workshop/public/inquiries", { method: "POST", headers: { origin: "https://wolftest.example", "content-type": "application/json" }, body: JSON.stringify(publicInput) });
      expect((await submitPublicInquiry(requestFromSite())).status).toBe(200);
      expect((await submitPublicInquiry(requestFromSite())).status).toBe(200);
      expect(await prisma.lead.count({ where: { organizationId: orgA.id, externalId: `workshop:${publicInput.requestKey}` } })).toBe(1);
      const optionalResponse = await submitPublicInquiry(new Request("http://localhost/api/workshop/public/inquiries", { method: "POST", headers: { origin: "https://wolftest.example", "content-type": "application/json" }, body: JSON.stringify(optionalInput) }));
      expect(optionalResponse.status).toBe(200);
      const optionalRequest = await prisma.workshopLeadRequest.findUniqueOrThrow({ where: { organizationId_requestKey: { organizationId: orgA.id, requestKey: optionalInput.requestKey } } });
      expect(optionalRequest.placas).toBeNull();
      expect(optionalRequest.kilometraje).toBeNull();
      const completed = await createWorkshopVehicleFromRequest(optionalRequest.id, "", true);
      const completedVehicle = await prisma.workshopVehicle.findUniqueOrThrow({ where: { id: completed.id } });
      expect(completedVehicle.placas).toBeNull();
      expect(completedVehicle.vin).toBeNull();
      expect(completedVehicle.kilometrajeActual).toBeNull();
      const requestVersion = (await prisma.workshopLeadRequest.findUniqueOrThrow({where:{id:optionalRequest.id}})).updatedAt.toISOString();
      const linkedInput = { requestVersion, vehicleId: completed.id, requestId: optionalRequest.id, servicioTitulo: "Revisar frenos", items: [{ tipo: "SERVICIO" as const, concepto: "Revisión", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "100.00" }] };
      const linked = await createWorkshopQuote(linkedInput);
      expect((await createWorkshopQuote(linkedInput)).id).toBe(linked.id);
      expect(await createWorkshopQuote({...linkedInput, items:[{...linkedInput.items[0], precioUnitarioNeto:"150"}]})).toMatchObject({id:linked.id,conflict:true});
      expect((await prisma.workshopQuote.findUniqueOrThrow({ where: { id: linked.id } })).estado).toBe("BORRADOR");
      expect(await prisma.workshopQuote.count({ where: { requestId: optionalRequest.id } })).toBe(1);
      await expect(issueWorkshopQuote(linked.id)).rejects.toThrow(/Completa nombre/i);
      const {completeDraftVehicle} = await import("./workshop");
      const old = await prisma.workshopQuote.findUniqueOrThrow({where:{id:linked.id}});
      const identity = {quoteId:linked.id,quoteVersion:old.updatedAt.toISOString(),vehicleVersion:completedVehicle.updatedAt.toISOString(),
        plates:"",mileage:"",noPlates:true,unreadable:true,plateReason:"Registro pendiente",mileageReason:"Pantalla averiada",alternative:""};
      await expect(completeDraftVehicle(identity)).rejects.toThrow(/identificación/i);
      for(const alternative of ["WOLF-9","3N1CN7AP9ML812345","SIN PLACA","XXX","123"])
        await expect(completeDraftVehicle({...identity,alternative})).rejects.toThrow(/identificación/);
      await completeDraftVehicle({...identity,alternative:"UX-01-A"});
      await expect(completeDraftVehicle({...identity,alternative:"UX-01-B"})).rejects.toThrow(/cambió/i);
      await expect(issueWorkshopQuote(linked.id,identity.quoteVersion)).rejects.toThrow("vista previa");
      expect((await issueWorkshopQuote(linked.id)).id).toBe(linked.id);
      await markWorkshopQuoteSent(linked.id);
      await approveWorkshopQuote(linked.id,{via:"WhatsApp",reference:"Mensaje UX-14"});
      const unreadable = await convertWorkshopQuote(linked.id);
      expect(await prisma.workshopWorkOrder.findUniqueOrThrow({where:{id:unreadable.id}})).toMatchObject({kilometrajeIngreso:null,odometroIlegible:true,motivoOdometro:"Pantalla averiada"});
      await expect(prisma.workshopWorkOrder.update({where:{id:unreadable.id},data:{motivoOdometro:null}})).rejects.toThrow();
      expect(await prisma.workshopVehicle.findUniqueOrThrow({where:{id:completed.id}})).toMatchObject({placas:null,kilometrajeActual:null,identificacionAlterna:"UX-01-A"});
      const id = unreadable.id;
      const base = {version:await orderVersion(id),kilometrajeIngreso:null,unreadable:true,
        nivelCombustible:"1/2",fallaReportada:"Frenos",diagnostico:"Ajuste",noDamage:true,
        danosPrevios:"",testigos:"",pertenencias:"Ninguna"};
      await expect(saveWorkshopReception(id,base)).rejects.toThrow(/motivo/);
      await saveWorkshopReception(id,{...base,reason:"Pantalla averiada"});
      const image = await sharp({create:{width:4,height:4,channels:3,background:"white"}}).jpeg().toBuffer();
      const attach = (phase:"RECEPCION"|"PROCESO"|"ENTREGA") => prisma.workshopPhoto.create({data:{
        organizationId:orgA.id, workOrderId:id, phase, contentType:"image/jpeg", bytes:new Uint8Array(image)}});
      await attach("RECEPCION");
      await advanceWorkshopOrder(id,"DIAGNOSTICO",await orderVersion(id));
      await advanceWorkshopOrder(id,"EN_REPARACION",await orderVersion(id));
      await attach("PROCESO");
      await advanceWorkshopOrder(id,"LISTA_PARA_ENTREGA");
      await recordWorkshopOrderPayment(id,{requestKey:crypto.randomUUID(),monto:"116.00",metodo:"EFECTIVO"});
      await attach("ENTREGA");
      await deliverWorkshopOrder(id,{version:await orderVersion(id),confirmed:true,parts:"NONE",
        unchanged:false,unreadable:false,reason:"",mileage:43027});
      const closed=await prisma.workshopWorkOrder.findUniqueOrThrow({where:{id},include:{vehicle:true}});
      expect(closed).toMatchObject({estado:"ENTREGADA",kilometrajeIngreso:null,odometroIlegible:true,
        kilometrajeEntrega:43027,vehicle:{kilometrajeActual:43027}});
      expect(closed.saldo.toFixed(2)).toBe("0.00");
      expect(await discardWorkshopRequest(optionalRequest.id)).toEqual({updated:false,quoteId:linked.id});
      auth.mockResolvedValue({ user: { id: ownerId, role: "AGENT", organizationId: orgA.id } });
      await expect(discardWorkshopRequest(request.id)).rejects.toThrow(/No autorizado/i);
      auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgB.id } });
      expect((await discardWorkshopRequest(request.id)).updated).toBe(false);
      auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
      expect((await discardWorkshopRequest(request.id)).updated).toBe(true);
      expect((await discardWorkshopRequest(request.id)).updated).toBe(false);
      expect((await submitPublicInquiry(new Request("http://localhost/api/workshop/public/inquiries", { method: "POST", headers: { origin: "https://otro.example" }, body: JSON.stringify(publicInput) }))).status).toBe(403);
    } finally {
      delete process.env.WORKSHOP_WOLF_SITE_ORIGIN;
      delete process.env.WORKSHOP_WOLF_LANDING_ENABLED;
      delete process.env.WORKSHOP_WOLF_ORG_ID;
    }
  });

  it("rechaza placas cruzadas y pide confirmar el kilometraje antes de reutilizar", async () => {
    const original = await prisma.workshopVehicle.findFirstOrThrow({where:{organizationId:orgA.id,placas:"WOLF9"},include:{customer:true}});
    const vin = "1HGCM82633A004910";
    await prisma.workshopVehicle.create({data:{organizationId:orgA.id,customerId:original.customerId,vin,placas:"OTRO911"}});
    const request = await prisma.workshopLeadRequest.create({data:{organizationId:orgA.id,leadId:original.customer.leadId!,marca:"Auto",modelo:"Prueba",anio:2020,requestKey:crypto.randomUUID(),servicioFalla:"Cambio"}});
    await expect(createWorkshopVehicleFromRequest(request.id,vin,true,"WOLF9")).rejects.toThrow("no coinciden");
    const check = await createWorkshopVehicleFromRequest(request.id,"",true,"WOLF9","43,000");
    expect(check.review?.newMileage).toBe(43000);
    expect((await prisma.workshopLeadRequest.findUniqueOrThrow({where:{id:request.id}})).vehicleId).toBeNull();
    await createWorkshopVehicleFromRequest(request.id,"",true,"WOLF9","43,000",check.review?.version);
    expect((await prisma.workshopVehicle.findUniqueOrThrow({where:{id:original.id}})).kilometrajeActual).toBe(43000);
  });

  it("limits landing submissions per visitor without using another visitor's quota", async () => {
    vi.stubEnv("WORKSHOP_WOLF_SITE_ORIGIN", "https://wolftest.example");
    vi.stubEnv("WORKSHOP_WOLF_LANDING_ENABLED", "true");
    vi.stubEnv("WORKSHOP_WOLF_ORG_ID", orgA.id);
    let seq = 0;
    const submit = (ip: string, opts: { phone?: string; requestKey?: string } = {}) => submitPublicInquiry(new Request("http://localhost/api/workshop/public/inquiries", {
      method: "POST",
      headers: { origin: "https://wolftest.example", "x-real-ip": ip, "content-type": "application/json" },
      body: JSON.stringify({
        requestKey: opts.requestKey ?? crypto.randomUUID(), name: "Cliente QA", phone: opts.phone ?? `81100${String(10000 + seq++).slice(-5)}`,
        marca: "Nissan", modelo: "Versa", anio: 2021, servicioFalla: "Revisar frenos", consent: true,
      }),
    }));
    try {
      for (let n = 0; n < 6; n++) expect((await submit("192.0.2.1")).status).toBe(200);
      const denied = await submit("192.0.2.1");
      expect(denied.status).toBe(429);
      expect(Number(denied.headers.get("retry-after"))).toBeGreaterThan(0);
      expect((await submit("192.0.2.2")).status).toBe(200);
      // Un reintento del mismo envío no gasta cupo ni duplica la solicitud.
      const key = crypto.randomUUID();
      expect((await submit("192.0.2.3", { requestKey: key })).status).toBe(200);
      for (let n = 0; n < 8; n++) expect((await submit("192.0.2.3", { requestKey: key })).status).toBe(200);
      expect(await prisma.workshopLeadRequest.count({ where: { organizationId: orgA.id, requestKey: key } })).toBe(1);
      // IPv6: rotar la parte del equipo dentro del mismo /64 no reinicia el cupo.
      for (let n = 0; n < 6; n++) expect((await submit(`2001:db8:1:2::${n + 1}`)).status).toBe(200);
      expect((await submit("2001:db8:1:2:aaaa::99")).status).toBe(429);
      // Mismo teléfono desde distintas IPs: máximo 5 al día.
      for (let n = 0; n < 5; n++) expect((await submit(`198.51.100.${n + 1}`, { phone: "8110009999" })).status).toBe(200);
      expect((await submit("198.51.100.50", { phone: "8110009999" })).status).toBe(429);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("creates a CRM-linked vehicle and a net-priced quote only in the session organization", async () => {
    const vehicle = await createWorkshopVehicle({ customerId: customerA.id, placas: "WOLF1", vin: "1HGCM82633A004352", marca: "Honda", modelo: "Accord", anio: "2020", kilometrajeActual: "30000" }) as { id: string };
    const quote = await createWorkshopQuote({ creationKey:crypto.randomUUID(), vehicleId: vehicle.id, servicioTitulo: "Cambio de aceite", items: [{ tipo: "SERVICIO", concepto: "Cambio de aceite", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "100.00", costoUnitarioNeto: "60.00" }] });
    quoteId = quote.id;
    const saved = await prisma.workshopQuote.findUniqueOrThrow({ where: { id: quote.id }, include: { items: true } });
    expect(saved.organizationId).toBe(orgA.id);
    expect(saved.customerId).toBe(customerA.id);
    expect(saved.folio).toBeNull();
    expect(saved.total.toFixed(2)).toBe("116.00");
    expect(saved.utilidadNeta?.toFixed(2)).toBe("40.00");
    expect(saved.items).toHaveLength(1);
    expect(await prisma.workshopQuote.count({ where: { organizationId: orgB.id } })).toBe(0);
  });

  it("rejects a quote for another organization's vehicle", async () => {
    const otherVehicle = await prisma.workshopVehicle.create({ data: { organizationId: orgB.id, customerId: customerB.id, placas: "OTHER1", vin: "2HGCM82633A004352" } });
    await expect(createWorkshopQuote({ creationKey:crypto.randomUUID(), vehicleId: otherVehicle.id, servicioTitulo: "Cambio de aceite", items: [{ tipo: "SERVICIO", concepto: "Cambio de aceite", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "100.00" }] })).rejects.toThrow(/organización/i);
    expect(await prisma.workshopQuote.count({ where: { organizationId: orgA.id, vehicleId: otherVehicle.id } })).toBe(0);
  });

  it("keeps IVA disabled through quote, order, and authorized extra work", async () => {
    const vehicle = await createWorkshopVehicle({ customerId: customerA.id, placas: "WOLFIVA0", vin: "3N1CN7AP9ML812347", marca: "Nissan", modelo: "Versa", anio: "2021", kilometrajeActual: "50000" }) as { id: string };
    const quote = await createWorkshopQuote({ creationKey:crypto.randomUUID(), vehicleId: vehicle.id, incluyeIva: false, servicioTitulo: "Revisión", items: [{ tipo: "SERVICIO", concepto: "Revisión", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "100.00", costoUnitarioNeto: "40.00" }] });
    const saved = await prisma.workshopQuote.findUniqueOrThrow({ where: { id: quote.id }, include: { items: true } });
    expect(saved.incluyeIva).toBe(false);
    expect(saved.iva.toFixed(2)).toBe("0.00");
    expect(saved.total.toFixed(2)).toBe("100.00");
    expect(saved.utilidadNeta?.toFixed(2)).toBe("60.00");
    expect(saved.items[0].ivaImporte.toFixed(2)).toBe("0.00");
    await setWorkshopQuoteIva(quote.id, true);
    expect((await prisma.workshopQuote.findUniqueOrThrow({ where: { id: quote.id } })).total.toFixed(2)).toBe("116.00");
    await setWorkshopQuoteIva(quote.id, false);
    expect((await prisma.workshopQuote.findUniqueOrThrow({ where: { id: quote.id } })).total.toFixed(2)).toBe("100.00");
    auth.mockResolvedValue({ user: { id: ownerId, role: "AGENT", organizationId: orgA.id } });
    await expect(setWorkshopQuoteIva(quote.id, true)).rejects.toThrow(/No autorizado/i);
    auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgB.id } });
    await expect(setWorkshopQuoteIva(quote.id, true)).rejects.toThrow(/folio/i);
    auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
    await issueWorkshopQuote(quote.id);
    await expect(setWorkshopQuoteIva(quote.id, true)).rejects.toThrow(/folio/i);
    await markWorkshopQuoteSent(quote.id);
    await approveWorkshopQuote(quote.id,{via:"WhatsApp",reference:"Mensaje de prueba"});
    const order = await convertWorkshopQuote(quote.id);
    expect((await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id } })).saldo.toFixed(2)).toBe("100.00");
    await prisma.workshopWorkOrder.update({ where: { id: order.id }, data: { estado: "DIAGNOSTICO" } });
    await addWorkshopAuthorizedLine(order.id, { requestKey: crypto.randomUUID(), tipo: "SERVICIO", concepto: "Trabajo adicional", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "50.00", autorizadaVia: "WhatsApp" });
    const updated = await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
    expect(updated.saldo.toFixed(2)).toBe("150.00");
    expect(updated.items.every((item) => item.ivaImporte.toFixed(2) === "0.00")).toBe(true);
  });

  it("saves workshop defaults and next service only for the session organization", async () => {
    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({ where: { organizationId: orgA.id, placas: "WOLF1" } });
    await saveWorkshopSettings({ vigenciaDias: 20, garantiaDias: 100, garantiaKm: 6000 });
    expect((await prisma.workshopSettings.findUniqueOrThrow({ where: { organizationId: orgA.id } })).vigenciaDias).toBe(20);
    await saveWorkshopSettings({ vigenciaDias: 15, garantiaDias: 90, garantiaKm: 5000 });
    await setWorkshopNextService(vehicle.id, 35000, "2027-02-15");
    expect((await prisma.workshopVehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).proximoServicioFecha?.toISOString().slice(0, 10)).toBe("2027-02-15");
    await expect(setWorkshopNextService(vehicle.id, 35000, "2027-02-30")).rejects.toThrow(/Fecha/i);
    auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgB.id } });
    await expect(setWorkshopNextService(vehicle.id, 40000, null)).rejects.toThrow(/organización/i);
    auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
  });

  it("issues one folio only with complete identity and serves an authorized PDF", async () => {
    await prisma.customer.update({ where: { id: customerA.id }, data: { name: null } });
    await expect(issueWorkshopQuote(quoteId)).rejects.toThrow(/Completa nombre/i);
    await prisma.customer.update({ where: { id: customerA.id }, data: { name: "Client A" } });
    const first = await issueWorkshopQuote(quoteId);
    const second = await issueWorkshopQuote(quoteId);
    expect(first.folio).toMatch(/^TW-\d{4}-\d{4}$/);
    expect(second.folio).toBe(first.folio);
    const response = await downloadQuotePdf(new Request("http://localhost/api/workshop/quotes/x/pdf"), { params: Promise.resolve({ id: quoteId }) });
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).subarray(0, 4).toString()).toBe("%PDF");
    process.env.WORKSHOP_WOLF_ORG_ID = orgA.id;
    try {
      const branded = await downloadQuotePdf(new Request("http://localhost/api/workshop/quotes/x/pdf"), { params: Promise.resolve({ id: quoteId }) });
      expect(branded.status).toBe(200);
      expect(branded.headers.get("content-disposition")).toContain("cotizacion-cambio-de-aceite-honda-accord-2020-tallerwolf.pdf");
      expect((await PDFDocument.load(await branded.arrayBuffer())).getTitle()).toBe("cotizacion-cambio-de-aceite-honda-accord-2020-tallerwolf");
    } finally { delete process.env.WORKSHOP_WOLF_ORG_ID; }
    const otherResponse = await downloadQuotePdf(new Request("http://localhost/api/workshop/quotes/x/pdf"), { params: Promise.resolve({ id: "does-not-belong-here" }) });
    expect(otherResponse.status).toBe(404);
  });

  it("issues a numbered quote for a vehicle without VIN", async () => {
    const noVin = await prisma.workshopVehicle.create({ data: { organizationId: orgA.id, customerId: customerA.id, placas: `NOVIN${Date.now() % 100000}`, marca: "Nissan", modelo: "Versa", anio: 2019, kilometrajeActual: 1000 } });
    const draft = await createWorkshopQuote({ creationKey:crypto.randomUUID(), vehicleId: noVin.id, servicioTitulo: "Revisión sin VIN", items: [{ tipo: "SERVICIO", concepto: "Revisión", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "100.00" }] });
    expect((await issueWorkshopQuote(draft.id)).folio).toMatch(/^TW-\d{4}-\d{4}$/);
    const pdf = await downloadQuotePdf(new Request("http://localhost/api/workshop/quotes/x/pdf"), { params: Promise.resolve({ id: draft.id }) });
    expect(pdf.status).toBe(200);
  });

  it("requires recorded approval and converts the quote exactly once", async () => {
    await expect(convertWorkshopQuote(quoteId)).rejects.toThrow(/aprobada/i);
    await markWorkshopQuoteSent(quoteId);
    await expect(approveWorkshopQuote(quoteId,{via:"WhatsApp"})).rejects.toThrow("evidencia");
    await approveWorkshopQuote(quoteId,{via:"WhatsApp",reference:"Mensaje de prueba"});
    const results = await Promise.allSettled([convertWorkshopQuote(quoteId), convertWorkshopQuote(quoteId)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    const order = await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { quoteId }, include: { items: true } });
    expect(order.items).toHaveLength(1);
    const pdf = await downloadOrderPdf(new Request("http://localhost/order"), { params: Promise.resolve({ id: order.id }) });
    expect(pdf.status).toBe(200);
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe("%PDF");
    expect(order.saldo.toFixed(2)).toBe("116.00");
    expect(await prisma.workshopWorkOrder.count({ where: { quoteId } })).toBe(1);
    expect((await prisma.workshopQuote.findUniqueOrThrow({ where: { id: quoteId } })).estado).toBe("CONVERTIDA");
  });

  it("expires a quote past its validity instead of allowing approval or conversion", async () => {
    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({ where: { organizationId: orgA.id, placas: { not: null }, kilometrajeActual: { not: null } }, orderBy: { createdAt: "asc" } });
    const quote = await createWorkshopQuote({ creationKey:crypto.randomUUID(), vehicleId: vehicle.id, servicioTitulo: "Diagnóstico", items: [{ tipo: "SERVICIO", concepto: "Diagnóstico", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "100.00" }] });
    await issueWorkshopQuote(quote.id);
    await markWorkshopQuoteSent(quote.id);
    await prisma.workshopQuote.update({ where: { id: quote.id }, data: { enviadaEn: new Date(Date.now() - 16 * 86_400_000) } });
    await expect(approveWorkshopQuote(quote.id,{via:"WhatsApp",reference:"Mensaje de prueba"})).rejects.toThrow(/venció/i);
    expect((await prisma.workshopQuote.findUniqueOrThrow({ where: { id: quote.id } })).estado).toBe("VENCIDA");
    await expect(convertWorkshopQuote(quote.id)).rejects.toThrow(/aprobada/i);
  });

  it("derives stock from purchase movements and records paid purchases once in cash", async () => {
    const part = await createWorkshopPart({ sku: "OIL-FILTER", nombre: "Filtro de aceite", unidad: "pza", costoNeto: "50.00", precioVentaNeto: "100.00", stockMinimo: "2" });
    const requestKey = crypto.randomUUID();
    expect(await createWorkshopPart({sku:"oil-filter",nombre:"Otro filtro",unidad:"pza",costoNeto:"1",precioVentaNeto:"3",stockMinimo:"0"})).toEqual({id:part.id,duplicate:true});
    const input = { requestKey, proveedor: "Proveedor local", paid: true, method: "EFECTIVO" as const, lines: [{ partId: part.id, cantidad: "3", costoUnitarioNeto: "50.00" }] };
    const scope = JSON.stringify([orgA.id,ownerId]);
    const line = {...input.lines[0], cantidad:"1", costoUnitarioNeto:"100.03"};
    expect(await previewWorkshopPurchase(scope,[line,line])).toEqual({subtotal:"200.06",iva:"32.01",total:"232.07"});
    const [first, concurrent] = await Promise.all([createWorkshopPurchase(input), createWorkshopPurchase(input)]);
    expect(concurrent.id).toBe(first.id);
    await expect(createWorkshopPurchase({...input, paid:false})).resolves.toMatchObject({id:first.id,conflict:true});
    const retry = await createWorkshopPurchase(input);
    expect(retry.id).toBe(first.id);
    expect(await getWorkshopPartStock(part.id)).toBe("3");
    expect(await prisma.workshopInventoryMovement.count({ where: { organizationId: orgA.id, purchaseId: first.id } })).toBe(1);
    const cash = await prisma.workshopCashMovement.findMany({ where: { organizationId: orgA.id, purchaseId: first.id } });
    expect(cash).toHaveLength(1);
    expect(cash[0].monto.toFixed(2)).toBe("174.00");
  });

  it("advierte el folio repetido y permite una compra nueva expresa", async () => {
    const part = await createWorkshopPart({ sku: "P0-02", nombre: "Prueba", unidad: "pza", costoNeto: "1", precioVentaNeto: "1", stockMinimo: "0" });
    const data = { proveedor: "Prueba", folioProveedor: "A-2", paid: false, lines: [{partId:part.id, cantidad:"1", costoUnitarioNeto:"1"}] };
    const one = await createWorkshopPurchase({...data, requestKey:crypto.randomUUID()});
    const next = {...data, requestKey:crypto.randomUUID()};
    expect((await createWorkshopPurchase(next)).warning).toBe(true);
    expect((await createWorkshopPurchase({...next,confirmReference:true})).id).not.toBe(one.id);
  });

  it("requires photos and stock, records a payment once, and blocks delivery until credit is explicit", async () => {
    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({ where: { organizationId: orgA.id, placas: { not: null }, kilometrajeActual: { not: null } }, orderBy: { createdAt: "asc" } });
    const part = await prisma.workshopPart.findFirstOrThrow({ where: { organizationId: orgA.id } });
    const quote = await createWorkshopQuote({ creationKey:crypto.randomUUID(), vehicleId: vehicle.id, servicioTitulo: "Servicio con refacción", items: [{ tipo: "REFACCION", partId: part.id, concepto: "Filtro de aceite", cantidad: "4", unidad: "pza", precioUnitarioNeto: "100.00", costoUnitarioNeto: "50.00" }] });
    await issueWorkshopQuote(quote.id); await markWorkshopQuoteSent(quote.id); await approveWorkshopQuote(quote.id,{via:"WhatsApp",reference:"Mensaje de prueba"});
    const order = await convertWorkshopQuote(quote.id);
    await setWorkshopInvoiceRequested(order.id, true);
    expect((await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id } })).facturaSolicitada).toBe(true);
    await expect(advanceWorkshopOrder(order.id, "DIAGNOSTICO", await orderVersion(order.id))).rejects.toThrow(/fotos/i);
    const beforeReception = await orderVersion(order.id);
    await saveWorkshopReception(order.id, { version:beforeReception, kilometrajeIngreso: 30000, nivelCombustible: "medio", fallaReportada: "Cambio de filtro", danosPrevios: "ninguno", testigos: "ninguno", pertenencias: "ninguna" });
    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "white" } }).png().toBuffer();
    async function addPhoto(phase: string) {
      const form = new FormData(); form.set("phase", phase); form.set("file", new File([png], "photo.png", { type: "image/png" }));
      return uploadPhoto(new Request(`http://localhost/api/workshop/orders/${order.id}/photos`, { method: "POST", headers: { origin: "http://localhost" }, body: form }), { params: Promise.resolve({ id: order.id }) });
    }
    const oversized = new Request(`http://localhost/api/workshop/orders/${order.id}/photos`, { method: "POST", headers: { origin: "http://localhost", "content-type": "multipart/form-data; boundary=test" }, body: new Uint8Array(5 * 1024 * 1024 + 16 * 1024 + 1) });
    expect((await uploadPhoto(oversized, { params: Promise.resolve({ id: order.id }) })).status).toBe(413);
    expect((await addPhoto("RECEPCION")).status).toBe(201);
    expect(await saveWorkshopReception(order.id, {version:beforeReception,kilometrajeIngreso:30000,nivelCombustible:"lleno",fallaReportada:"Cambio de filtro",danosPrevios:"",testigos:"",pertenencias:""}))
      .toMatchObject({conflict:true,fields:{nivelCombustible:"medio"}});
    await advanceWorkshopOrder(order.id, "DIAGNOSTICO", await orderVersion(order.id));
    await saveWorkshopReception(order.id, { version:await orderVersion(order.id), kilometrajeIngreso: 30000, nivelCombustible: "medio", fallaReportada: "Cambio de filtro", diagnostico: "Filtro requiere reemplazo", danosPrevios: "ninguno", testigos: "ninguno", pertenencias: "ninguna" });
    await expect(advanceWorkshopOrder(order.id, "EN_REPARACION", beforeReception)).rejects.toThrow(/cambió/i);
    await expect(advanceWorkshopOrder(order.id, "EN_REPARACION", await orderVersion(order.id))).rejects.toThrow(/existencias/i);
    await createWorkshopPurchase({ requestKey: crypto.randomUUID(), proveedor: "Proveedor local", paid: false, lines: [{ partId: part.id, cantidad: "1", costoUnitarioNeto: "50.00" }] });
    await advanceWorkshopOrder(order.id, "EN_REPARACION", await orderVersion(order.id));
    expect(await getWorkshopPartStock(part.id)).toBe("0");
    await expect(advanceWorkshopOrder(order.id, "EN_REPARACION", await orderVersion(order.id))).rejects.toThrow(/Transición/i);
    const readOrderState = () => prisma.workshopWorkOrder.findUniqueOrThrow({
      where: { id: order.id },
      select: { estado: true, saldo: true, entregadaEn: true },
    });
    const before = await readOrderState();
    const advanceFromClient = advanceWorkshopOrder as (id: string, state: unknown) => Promise<void>;
    auth.mockResolvedValue({ user: { id: ownerId, role: "AGENT", organizationId: orgA.id } });
    try {
      await expect(advanceWorkshopOrder(order.id,"LISTA_PARA_ENTREGA")).rejects.toThrow(/Orden no encontrada/);
      const claim = new FormData();
      claim.set("id",order.id);
      await takeWorkshopOrder(claim);
      const other = await createTestUser(orgA.id,"AGENT","workshop-other");
      auth.mockResolvedValue({user:{id:other.id,role:"AGENT",organizationId:orgA.id}});
      await takeWorkshopOrder(claim);
      await expect(advanceWorkshopOrder(order.id,"LISTA_PARA_ENTREGA")).rejects.toThrow(/Orden no encontrada/);
      auth.mockResolvedValue({user:{id:ownerId,role:"AGENT",organizationId:orgA.id}});
      for (const input of ["ESTADO_DESCONOCIDO", { state: "LISTA_PARA_ENTREGA" }]) {
        await expect(advanceFromClient(order.id, input)).rejects.toThrow(/Transición de estado no permitida/i);
      }
      await expect(advanceWorkshopOrder(order.id, "LISTA_PARA_ENTREGA")).rejects.toThrow(/foto/i);
      expect(await readOrderState()).toEqual(before);
      auth.mockResolvedValue({ user: { id: ownerId, role: "VIEWER", organizationId: orgA.id } });
      await expect(advanceWorkshopOrder(order.id, "LISTA_PARA_ENTREGA")).rejects.toThrow(/autorizado/i);
      auth.mockResolvedValue({ user: { id: ownerId, role: "AGENT", organizationId: orgB.id } });
      await expect(advanceWorkshopOrder(order.id, "LISTA_PARA_ENTREGA")).rejects.toThrow(/Orden no encontrada/i);
      expect(await readOrderState()).toEqual(before);
    } finally {
      auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
    }
    const extraPart = { requestKey: crypto.randomUUID(), tipo: "REFACCION" as const, partId: part.id, concepto: "Filtro adicional", cantidad: "1", unidad: "pza", precioUnitarioNeto: "10.00", costoUnitarioNeto: "5.00", autorizadaVia: "WhatsApp" };
    await expect(addWorkshopAuthorizedLine(order.id, extraPart)).rejects.toThrow(/existencias/i);
    const extra = { requestKey: crypto.randomUUID(), tipo: "SERVICIO" as const, concepto: "Trabajo adicional", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "10.00", costoUnitarioNeto: "5.00", autorizadaVia: "WhatsApp" };
    const [added, retried] = await Promise.all([addWorkshopAuthorizedLine(order.id, extra), addWorkshopAuthorizedLine(order.id, extra)]);
    expect(retried.id).toBe(added.id);
    expect(await prisma.workshopOrderItem.count({ where: { organizationId: orgA.id, requestKey: extra.requestKey } })).toBe(1);
    await expect(addWorkshopAuthorizedLine(order.id, { ...extra, concepto: "Otro trabajo" })).rejects.toThrow(/clave de solicitud/i);
    expect((await addPhoto("PROCESO")).status).toBe(201);
    auth.mockResolvedValue({ user: { id: ownerId, role: "AGENT", organizationId: orgA.id } });
    try {
      await advanceWorkshopOrder(order.id, "LISTA_PARA_ENTREGA");
    } finally {
      auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
    }
    expect((await addPhoto("ENTREGA")).status).toBe(201);
    const delivery = {version:await orderVersion(order.id),confirmed:true as const,mileage:30001,parts:"RETURNED" as const,unchanged:false,unreadable:false,reason:""};
    await expect(deliverWorkshopOrder(order.id,{...delivery,mileage:29999})).rejects.toThrow(/menor/);
    await expect(deliverWorkshopOrder(order.id,{...delivery,mileage:30000})).rejects.toThrow(/Confirma/);
    await expect(deliverWorkshopOrder(order.id,delivery)).rejects.toThrow(/saldo/i);
    const paymentKey = crypto.randomUUID();
    const payment = await recordWorkshopOrderPayment(order.id, { requestKey: paymentKey, monto: "400.00", metodo: "EFECTIVO" });
    expect((await recordWorkshopOrderPayment(order.id, { requestKey: paymentKey, monto: "400.00", metodo: "EFECTIVO" })).id).toBe(payment.id);
    expect((await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id } })).saldo.toFixed(2)).toBe("75.60");
    const creditVersion = await orderVersion(order.id);
    await authorizeWorkshopCredit(order.id, "Pago restante en siete días",creditVersion);
    await expect(authorizeWorkshopCredit(order.id,"Cambio sin autorización",creditVersion)).rejects.toThrow("cambió");
    await expect(authorizeWorkshopCredit(order.id,"Cambio sin autorización",await orderVersion(order.id))).rejects.toThrow("motivo");
    await authorizeWorkshopCredit(order.id,"Pago en ocho días",await orderVersion(order.id),"Solicitud escrita del cliente");
    await deliverWorkshopOrder(order.id,{...delivery,version:await orderVersion(order.id)});
    expect((await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id } })).estado).toBe("ENTREGADA");
    await expect(setWorkshopInvoiceRequested(order.id, false)).rejects.toThrow(/no disponible/i);
    await recordWorkshopOrderPayment(order.id, { requestKey: crypto.randomUUID(), monto: "75.60", metodo: "TARJETA" });
    expect((await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id } })).saldo.toFixed(2)).toBe("0.00");
    await expect(saveWorkshopReception(order.id, { version:await orderVersion(order.id), kilometrajeIngreso: 30001, nivelCombustible: "medio", fallaReportada: "Editar", danosPrevios: "", testigos: "", pertenencias: "" })).rejects.toThrow(/no disponible/i);
    const photo = await prisma.workshopPhoto.findFirstOrThrow({ where: { organizationId: orgA.id, workOrderId: order.id } });
    const response = await readPhoto(new Request("http://localhost/photo"), { params: Promise.resolve({ id: photo.id }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    // Orden de trabajo: el taller piloto recibe su formato propio.
    process.env.WORKSHOP_WOLF_ORG_ID = orgA.id;
    try {
      const orderPdf = await downloadOrderPdf(new Request("http://localhost/api/workshop/orders/x/pdf"), { params: Promise.resolve({ id: order.id }) });
      expect(orderPdf.status).toBe(200);
      expect(orderPdf.headers.get("content-disposition")).toMatch(/orden-WO-\d{4}-\d{4}-tallerwolf\.pdf/);
      expect((await PDFDocument.load(new Uint8Array(await orderPdf.arrayBuffer()))).getTitle()).toMatch(/^orden-WO-\d{4}-\d{4}-tallerwolf$/);
    } finally { delete process.env.WORKSHOP_WOLF_ORG_ID; }

    // Utilidad real: refacciones al costo promedio de compra; servicio con su costo capturado.
    const profit = (await loadOrderProfits(prisma, orgA.id, [order.id])).get(order.id)!;
    expect(profit.ingresoNeto.toFixed(2)).toBe("410.00");
    expect(profit.costoOtros.toFixed(2)).toBe("5.00");
    expect(profit.salidasSinCompra).toBe(0);
    expect(profit.utilidadReal.toFixed(2)).toBe(profit.ingresoNeto.minus(profit.costoRealRefacciones).minus(profit.costoOtros).toFixed(2));
    expect((await loadOrderProfits(prisma, orgB.id, [order.id])).size).toBe(0);

    // Antes y después: solo finanzas, mismo origen, fotos de esta orden y organización.
    const photoIds = (await prisma.workshopPhoto.findMany({ where: { organizationId: orgA.id, workOrderId: order.id }, select: { id: true } })).map((p) => p.id);
    const shareRequest = (ids: string[], headers: Record<string, string> = { origin: "http://localhost" }) => beforeAfter(
      new Request(`http://localhost/api/workshop/orders/${order.id}/before-after`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ lang: "es", photos: ids.map((id) => ({ id, caption: "Detalle del trabajo" })) }) }),
      { params: Promise.resolve({ id: order.id }) });
    const shared = await shareRequest(photoIds);
    expect(shared.status).toBe(200);
    expect(shared.headers.get("content-type")).toBe("application/pdf");
    expect((await PDFDocument.load(new Uint8Array(await shared.arrayBuffer()))).getPageCount()).toBe(1);
    expect((await shareRequest(photoIds, {})).status).toBe(403);
    expect((await shareRequest([photoIds[0], photoIds[0]])).status).toBe(400);
    expect((await shareRequest([photoIds[0], "foto-de-otra-orden"])).status).toBe(404);
    for (const user of [{ id: ownerId, role: "AGENT", organizationId: orgA.id }, { id: ownerId, role: "OWNER", organizationId: orgB.id }]) {
      auth.mockResolvedValue({ user });
      try { expect([403, 404]).toContain((await shareRequest(photoIds)).status); }
      finally { auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } }); }
    }
  });

  it("impide al mecánico descargar precios incluso mediante el enlace de impresión", async () => {
    const quote = await prisma.workshopQuote.findUniqueOrThrow({ where: { id: quoteId } });
    const order = await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { quoteId } });
    const photo = await prisma.workshopPhoto.findFirstOrThrow({ where: { organizationId: orgA.id } });
    try {
      auth.mockResolvedValue({ user: { id: ownerId, role: "AGENT", organizationId: orgA.id } });
      expect((await downloadQuotePdf(new Request("http://localhost/quote"), { params: Promise.resolve({ id: quote.id }) })).status).toBe(403);
      expect((await downloadQuotePdf(new Request("http://localhost/quote?print=1"), { params: Promise.resolve({ id: quote.id }) })).status).toBe(403);
      expect((await downloadOrderPdf(new Request("http://localhost/order"), { params: Promise.resolve({ id: order.id }) })).status).toBe(403);
      await expect(issueWorkshopQuote(quote.id)).rejects.toThrow(/No autorizado/i);
      await expect(setWorkshopInvoiceRequested(order.id, false)).rejects.toThrow(/No autorizado/i);
      await expect(addWorkshopAuthorizedLine(order.id, { requestKey: crypto.randomUUID(), tipo: "SERVICIO", concepto: "Cambio extra", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "1.00", autorizadaVia: "WhatsApp" })).rejects.toThrow(/No autorizado/i);
      auth.mockResolvedValue({ user: { id: ownerId, role: "VIEWER", organizationId: orgA.id } });
      expect((await downloadQuotePdf(new Request("http://localhost/quote"), { params: Promise.resolve({ id: quote.id }) })).status).toBe(403);
      auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgB.id } });
      expect((await downloadQuotePdf(new Request("http://localhost/quote"), { params: Promise.resolve({ id: quote.id }) })).status).toBe(404);
      expect((await downloadOrderPdf(new Request("http://localhost/order"), { params: Promise.resolve({ id: order.id }) })).status).toBe(404);
      expect((await readPhoto(new Request("http://localhost/photo"), { params: Promise.resolve({ id: photo.id }) })).status).toBe(404);
      await expect(addWorkshopAuthorizedLine(order.id, { requestKey: crypto.randomUUID(), tipo: "SERVICIO", concepto: "Cambio extra", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "1.00", autorizadaVia: "WhatsApp" })).rejects.toThrow(/estado/i);
      auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
      expect((await readPhoto(new Request("http://localhost/photo"), { params: Promise.resolve({ id: "other-org-photo" }) })).status).toBe(404);
    } finally {
      auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
    }
  });

  it("keeps stock, purchases, payments and order updates inside the tenant and owner role", async () => {
    const part = await prisma.workshopPart.findFirstOrThrow({ where: { organizationId: orgA.id } });
    const order = await prisma.workshopWorkOrder.findFirstOrThrow({ where: { organizationId: orgA.id } });
    const purchases = await prisma.workshopPurchase.count({ where: { organizationId: orgA.id } });
    const cash = await prisma.workshopCashMovement.count({ where: { organizationId: orgA.id } });
    const purchaseInput = { requestKey: crypto.randomUUID(), proveedor: "Proveedor externo", paid: true, method: "EFECTIVO" as const, lines: [{ partId: part.id, cantidad: "1", costoUnitarioNeto: "10.00" }] };
    try {
      auth.mockResolvedValue({ user: { id: ownerId, role: "AGENT", organizationId: orgA.id } });
      await expect(createWorkshopPurchase(purchaseInput)).rejects.toThrow(/No autorizado/i);
      await expect(recordWorkshopOrderPayment(order.id, { requestKey: crypto.randomUUID(), monto: "1.00", metodo: "EFECTIVO" })).rejects.toThrow(/No autorizado/i);
      auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgB.id } });
      await expect(getWorkshopPartStock(part.id)).rejects.toThrow(/no encontrada/i);
      await expect(createWorkshopPurchase(purchaseInput)).rejects.toThrow(/organización/i);
      await expect(recordWorkshopOrderPayment(order.id, { requestKey: crypto.randomUUID(), monto: "1.00", metodo: "EFECTIVO" })).rejects.toThrow(/no disponible/i);
      await expect(saveWorkshopReception(order.id, { version:await orderVersion(order.id), kilometrajeIngreso: 30001, nivelCombustible: "medio", fallaReportada: "Editar", danosPrevios: "", testigos: "", pertenencias: "" })).rejects.toThrow(/no disponible/i);
      expect(await prisma.workshopPurchase.count({ where: { organizationId: orgA.id } })).toBe(purchases);
      expect(await prisma.workshopCashMovement.count({ where: { organizationId: orgA.id } })).toBe(cash);
    } finally {
      auth.mockResolvedValue({ user: { id: ownerId, role: "OWNER", organizationId: orgA.id } });
    }
  });

  it("authorizes the order early and enforces the photo quota with simultaneous uploads", async () => {
    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({ where: { organizationId: orgA.id, placas: { not: null }, kilometrajeActual: { not: null } }, orderBy: { createdAt: "asc" } });
    const quote = await prisma.workshopQuote.create({
      data: { organizationId: orgA.id, customerId: vehicle.customerId, vehicleId: vehicle.id, servicioTitulo: "Prueba de fotos" },
    });
    const order = await prisma.workshopWorkOrder.create({
      data: { organizationId: orgA.id, folio: "QA-PHOTOS", quoteId: quote.id, customerId: vehicle.customerId, vehicleId: vehicle.id, kilometrajeIngreso: 0 },
    });
    const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: "white" } }).jpeg().toBuffer();
    const upload = (id: string) => {
      const form = new FormData();
      form.set("phase", "RECEPCION");
      form.set("file", new File([image], "photo.jpg", { type: "image/jpeg" }));
      return uploadPhoto(new Request(`http://localhost/api/workshop/orders/${id}/photos`, {
        method: "POST", headers: { origin: "http://localhost" }, body: form,
      }), { params: Promise.resolve({ id }) });
    };
    const where = { organizationId: orgA.id, workOrderId: order.id };
    await prisma.workshopPhoto.createMany({ data: Array.from({ length: 29 }, () => ({
      ...where, phase: "RECEPCION", contentType: "image/jpeg", bytes: new Uint8Array(image),
    })) });
    const invalidBody = new Request("http://localhost/photo", { method: "POST", headers: { origin: "http://localhost" }, body: "{}" });
    expect((await uploadPhoto(invalidBody, { params: Promise.resolve({ id: "missing-order" }) })).status).toBe(404);
    const results = await Promise.all([upload(order.id), upload(order.id)]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 422]);
    expect(await prisma.workshopPhoto.count({ where })).toBe(30);
  });
  it("settles an approved quote atomically and posts one income for concurrent retries", async () => {
    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({where:{organizationId:orgA.id,placas:{not:null},vin:{not:null},kilometrajeActual:{not:null}},orderBy:{createdAt:"asc"}});
    const quote = await createWorkshopQuote({creationKey:crypto.randomUUID(),vehicleId:vehicle.id,servicioTitulo:"Servicio de prueba local",items:[{tipo:"SERVICIO",concepto:"Servicio",cantidad:"1",unidad:"serv.",precioUnitarioNeto:"100"}]});
    await issueWorkshopQuote(quote.id);
    await markWorkshopQuoteSent(quote.id);
    const payment = {requestKey:crypto.randomUUID(),metodo:"TARJETA" as const,monto:"116.00"};
    await expect(settleWorkshopQuote(quote.id,payment)).rejects.toThrow();
    await approveWorkshopQuote(quote.id,{via:"WhatsApp",reference:"Mensaje de prueba"});
    await expect(settleWorkshopQuote(quote.id,{...payment,monto:"115"})).rejects.toThrow();
    expect(await prisma.workshopWorkOrder.findUnique({where:{quoteId:quote.id}})).toBeNull();
    const [one,two] = await Promise.all([settleWorkshopQuote(quote.id,payment),settleWorkshopQuote(quote.id,payment)]);
    expect(one.id).toBe(two.id);
    const order = await prisma.workshopWorkOrder.findUniqueOrThrow({where:{quoteId:quote.id},include:{cashMovements:true}});
    expect(order.saldo.toFixed(2)).toBe("0.00");
    expect(order.cashMovements).toHaveLength(1);
    expect(order.cashMovements[0].monto.toFixed(2)).toBe("116.00");
    expect(order.cashMovements[0].tipo).toBe("INGRESO");
  });

  describe("deposits and collection reminders", () => {
    let vehicleId: string;
    let mechanicId: string;
    beforeAll(async () => {
      const vehicle = await prisma.workshopVehicle.create({
        data: { organizationId: orgA.id, customerId: customerA.id, placas: "QADEPOSIT", vin: "1HGCM82633A004555", kilometrajeActual: 14000 },
      });
      vehicleId = vehicle.id;
      mechanicId = (await createTestUser(orgA.id, "AGENT", "workshop-payments")).id;
    });

    async function approvedQuote() {
      const quote = await createWorkshopQuote({ creationKey:crypto.randomUUID(), vehicleId, servicioTitulo: "Revisión", items: [
        { tipo: "SERVICIO", concepto: "Revisión", cantidad: "1", unidad: "serv.", precioUnitarioNeto: "100.00" },
      ] });
      await issueWorkshopQuote(quote.id);
      await markWorkshopQuoteSent(quote.id);
      await approveWorkshopQuote(quote.id, {via:"En persona",name:"Cliente",when:"2026-12-19T10:15",note:"Acepta el servicio"});
      return quote;
    }

    it("posts a retried partial deposit before repair exactly once and settles only the balance", async () => {
      const quote = await approvedQuote();
      const deposit = { monto: "20.50", metodo: "EFECTIVO" as const, requestKey: crypto.randomUUID() };
      const [first, retry] = await Promise.all([
        settleWorkshopQuote(quote.id, deposit, "partial"),
        settleWorkshopQuote(quote.id, deposit, "partial"),
      ]);
      expect(retry.id).toBe(first.id);
      const order = await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { quoteId: quote.id } });
      expect(order.estado).toBe("RECEPCION");
      expect(order.saldo.toFixed(2)).toBe("95.50");
      expect(order.anticipo.toFixed(2)).toBe("20.50");
      const where = { workOrderId: order.id, organizationId: orgA.id };
      expect(await prisma.workshopCashMovement.count({ where })).toBe(1);
      await expect(settleWorkshopQuote(quote.id, { ...deposit, monto: "200.00", requestKey: crypto.randomUUID() }, "partial")).rejects.toThrow();
      await settleWorkshopQuote(quote.id, { ...deposit, monto: "95.50", requestKey: crypto.randomUUID() });
      const cash = await prisma.workshopCashMovement.aggregate({ where: { ...where, tipo: "INGRESO" }, _sum: { monto: true }, _count: true });
      expect(cash._count).toBe(2);
      expect(cash._sum.monto?.toFixed(2)).toBe("116.00");
      expect((await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id } })).saldo.toFixed(2)).toBe("0.00");
    });

    it("recupera el abono entre cotización y orden y distingue un segundo pago", async () => {
      const { recoverWorkshopPayment } = await import("./workshop");
      const quote = await approvedQuote();
      const scope = JSON.stringify([orgA.id,ownerId]);
      const input = {scope, requestKey:crypto.randomUUID(), monto:"20", metodo:"EFECTIVO" as const, expectedBalance:"116"};
      const saved = await settleWorkshopQuote(quote.id,input,"partial");
      const order = await prisma.workshopWorkOrder.findUniqueOrThrow({where:{quoteId:quote.id}});
      expect((await recordWorkshopOrderPayment(order.id,input)).id).toBe(saved.id);
      expect((await recoverWorkshopPayment(scope,input.requestKey,quote.id))?.id).toBe(saved.id);
      expect(await recoverWorkshopPayment(scope,input.requestKey,"ajena")).toBeNull();
      const next = {...input, requestKey:crypto.randomUUID()};
      await expect(recordWorkshopOrderPayment(order.id,next)).rejects.toThrow("saldo cambió");
      await recordWorkshopOrderPayment(order.id,{...next,expectedBalance:"96"});
      expect((await prisma.workshopWorkOrder.findUniqueOrThrow({where:{id:order.id}})).saldo.toFixed(2)).toBe("76.00");
    });

    it("requires mechanic assignment and cashier confirmation, including retries and dismissed notices", async () => {
      const order = await convertWorkshopQuote((await approvedQuote()).id);
      const receipt = { monto: "50.00", metodo: "EFECTIVO" as const, requestKey: crypto.randomUUID() };
      const where = { orderId: order.id, organizationId: orgA.id };
      const ledger = { workOrderId: order.id, organizationId: orgA.id };
      const useOwner = () => auth.mockResolvedValue({ user: { id: ownerId, organizationId: orgA.id, role: "OWNER" } });
      try {
        auth.mockResolvedValue({ user: { id: mechanicId, organizationId: orgA.id, role: "AGENT" } });
        await expect(reportWorkshopPayment(order.id, receipt)).rejects.toThrow();
        const take = new FormData(); take.set("id", order.id);
        await takeWorkshopOrder(take);
        await Promise.all([reportWorkshopPayment(order.id, receipt), reportWorkshopPayment(order.id, receipt)]);
        expect(await prisma.workshopPaymentNotice.count({ where })).toBe(1);
        expect(await prisma.workshopCashMovement.count({ where: ledger })).toBe(0);
        expect((await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id } })).saldo.toFixed(2)).toBe("116.00");
        const [largeA, largeB] = await Promise.allSettled([
          reportWorkshopPayment(order.id, { ...receipt, monto: "60.00", requestKey: crypto.randomUUID() }),
          reportWorkshopPayment(order.id, { ...receipt, monto: "60.00", requestKey: crypto.randomUUID() }),
        ]);
        expect([largeA.status, largeB.status].sort()).toEqual(["fulfilled", "rejected"]);
        const notice = await prisma.workshopPaymentNotice.findFirstOrThrow({ where: { ...where, requestKey: receipt.requestKey } });
        const dismissed = await prisma.workshopPaymentNotice.findFirstOrThrow({ where: { ...where, amount: "60.00" } });
        await expect(reviewWorkshopPayment(notice.id, true)).rejects.toThrow();
        auth.mockResolvedValue({ user: { id: ownerId, organizationId: orgB.id, role: "OWNER" } });
        await expect(reviewWorkshopPayment(notice.id, true)).rejects.toThrow();
        useOwner();
        await expect(recordWorkshopOrderPayment(order.id, { ...receipt, requestKey: crypto.randomUUID() })).rejects.toThrow();
        await reviewWorkshopPayment(dismissed.id, false);
        await expect(reviewWorkshopPayment(dismissed.id, true)).rejects.toThrow();
        expect(await prisma.workshopCashMovement.count({ where: ledger })).toBe(0);
        await Promise.all([reviewWorkshopPayment(notice.id, true), reviewWorkshopPayment(notice.id, true)]);
        expect(await prisma.workshopCashMovement.count({ where: ledger })).toBe(1);
        const cash = await prisma.workshopCashMovement.findFirstOrThrow({ where: ledger });
        expect(cash).toMatchObject({ tipo: "INGRESO", metodo: "EFECTIVO", registradoPorId: ownerId, fecha: notice.createdAt, requestKey: `workshop-notice:${notice.id}` });
        expect(cash.monto.toFixed(2)).toBe("50.00");
        expect((await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id } })).saldo.toFixed(2)).toBe("66.00");
        const reviewed = await prisma.workshopPaymentNotice.findUniqueOrThrow({where:{id:dismissed.id}});
        const correction = {version:reviewed.reviewedAt!.toISOString(),reason:"Comprobante recuperado"};
        await expect(reviewWorkshopPayment(dismissed.id,true,{...correction,reason:""})).rejects.toThrow("motivo");
        await Promise.all([reviewWorkshopPayment(dismissed.id,true,correction),reviewWorkshopPayment(dismissed.id,true,correction)]);
        expect(await prisma.workshopCashMovement.count({where:ledger})).toBe(2);
        expect(await prisma.auditLog.count({where:{resourceId:dismissed.id,action:"workshop.payment.correct"}})).toBe(1);
      } finally { useOwner(); }
    });

    it("sin lectura de ingreso, no baja el kilometraje del vehículo al entregar", async () => {
      const order = await convertWorkshopQuote((await approvedQuote()).id);
      await prisma.workshopVehicle.update({ where: { id: (await prisma.workshopWorkOrder.findUniqueOrThrow({ where: { id: order.id } })).vehicleId }, data: { kilometrajeActual: 5000 } });
      const saved = await prisma.workshopWorkOrder.update({ where: { id: order.id }, data: { estado: "LISTA_PARA_ENTREGA", saldo: 0, kilometrajeIngreso: null, odometroIlegible: true, motivoOdometro: "Pantalla apagada" } });
      const input = { version: saved.updatedAt.toISOString(), confirmed: true as const, unchanged: false, parts: "NONE" as const, unreadable: false, reason: "" };
      await expect(deliverWorkshopOrder(order.id, { ...input, mileage: 4999 })).rejects.toThrow("actual del vehículo");
      // Igual al actual pasa esta regla y se detiene en la siguiente (foto de entrega).
      await expect(deliverWorkshopOrder(order.id, { ...input, mileage: 5000 })).rejects.toThrow("foto de entrega");
    });

    it("advierte un cobro manual igual antes de recuperar un aviso descartado", async () => {
      const order = await convertWorkshopQuote((await approvedQuote()).id);
      await prisma.workshopWorkOrder.update({ where: { id: order.id }, data: { mecanicoAsignadoId: ownerId } });
      const pay = () => ({ monto: "20.00", metodo: "EFECTIVO" as const, requestKey: crypto.randomUUID() });
      await reportWorkshopPayment(order.id, pay());
      const notice = await prisma.workshopPaymentNotice.findFirstOrThrow({ where: { orderId: order.id } });
      await reviewWorkshopPayment(notice.id, false);
      await recordWorkshopOrderPayment(order.id, pay());
      const reviewed = await prisma.workshopPaymentNotice.findUniqueOrThrow({ where: { id: notice.id } });
      const correction = { version: reviewed.reviewedAt!.toISOString(), reason: "Comprobante recuperado" };
      const count = () => prisma.workshopCashMovement.count({ where: { workOrderId: order.id } });
      const warning = await reviewWorkshopPayment(notice.id, true, correction);
      expect(warning?.duplicates).toHaveLength(1);
      expect(await count()).toBe(1);
      await reviewWorkshopPayment(notice.id, true, { ...correction, acknowledged: warning!.duplicates });
      expect(await count()).toBe(2);
    });

    it("reminds at 24 hours, snoozes for a day, and combines late pickup with pending collection", async () => {
      const order = await convertWorkshopQuote((await approvedQuote()).id);
      const now = new Date();
      const readyAt = new Date(now.getTime() - DAY_MS);
      const where = { id: order.id };
      const alerts = (at: Date, orgId = orgA.id) => prisma.workshopWorkOrder.count({ where: { ...collectionAlertsWhere(orgId, at), id: order.id } });
      await prisma.workshopWorkOrder.update({ where, data: { estado: "LISTA_PARA_ENTREGA", listaEn: readyAt } });
      expect(await alerts(new Date(now.getTime()-1))).toBe(0);
      expect(await alerts(now)).toBe(1);
      expect(await alerts(now, orgB.id)).toBe(0);
      await postponeWorkshopCollection(order.id);
      const snooze = (await prisma.workshopWorkOrder.findUniqueOrThrow({ where })).remindAfter!;
      expect(snooze.getTime()).toBeGreaterThanOrEqual(now.getTime() + DAY_MS);
      expect(await alerts(now)).toBe(0);
      expect(await alerts(new Date(now.getTime() + DAY_MS - 1))).toBe(0);
      expect(await alerts(snooze)).toBe(1);
      await prisma.workshopWorkOrder.update({ where, data: { remindAfter: null, listaEn: new Date(now.getTime() - 3 * DAY_MS) } });
      expect(await alerts(now)).toBe(1);
      await recordWorkshopOrderPayment(order.id, { monto: "116.00", metodo: "TARJETA", requestKey: crypto.randomUUID() });
      expect(await alerts(now)).toBe(1); // Paid, still waiting for pickup.
      await prisma.workshopWorkOrder.update({ where, data: { listaEn: readyAt } });
      expect(await alerts(now)).toBe(0); // No collection alert after payment.
      await prisma.workshopWorkOrder.update({ where, data: { estado: "ENTREGADA" } });
      expect(await alerts(now)).toBe(0);
    });
  });

  it("busca con paginación por organización más allá de la pieza 200", async () => {
    const { searchWorkshopParts } = await import("./workshop");
    const data = Array.from({length:201},(_,n) => ({organizationId:orgA.id,sku:"UX-"+n,
      nombre:"Catálogo UX "+String(n).padStart(3,"0"),unidad:"pza",costoNeto:10,precioVentaNeto:20}));
    await prisma.workshopPart.createMany({data:[...data,{...data[200],organizationId:orgB.id}]});
    const page = await searchWorkshopParts("catálogo ux",11);
    expect(page).toHaveLength(1);
    expect(page[0].sku).toBe("UX-200");
    expect(await searchWorkshopParts("ux-200",1)).toEqual(page);
    const partId = page[0].id;
    await createWorkshopPurchase({requestKey:crypto.randomUUID(),proveedor:"Prueba",paid:false,lines:[{partId,cantidad:"2",costoUnitarioNeto:"10"}]});
    expect(await getWorkshopPartStock(partId)).toBe("2");
    const vehicle = await prisma.workshopVehicle.findFirstOrThrow({where:{organizationId:orgA.id}});
    const quote = await createWorkshopQuote({creationKey:crypto.randomUUID(), vehicleId:vehicle.id, servicioTitulo:"Pieza final",
      items:[{tipo:"REFACCION",partId,concepto:"Pieza",cantidad:"1",unidad:"pza",precioUnitarioNeto:"20"}]});
    expect((await prisma.workshopQuoteItem.findFirstOrThrow({where:{quoteId:quote.id}})).partId).toBe(partId);
  });

  it("edits only current drafts, creates independent revisions and closes quotes with a reason", async()=>{
    const vehicle=await prisma.workshopVehicle.findFirstOrThrow({where:{organizationId:orgA.id,placas:{not:null},vin:{not:null},kilometrajeActual:{not:null}},orderBy:{createdAt:"asc"}});
    const input={creationKey:crypto.randomUUID(),vehicleId:vehicle.id,servicioTitulo:"Servicio para corregir",incluyeIva:true,items:[{tipo:"SERVICIO" as const,concepto:"Revisión",cantidad:"1",unidad:"serv.",precioUnitarioNeto:"100",costoUnitarioNeto:"20"}]};
    const [quote,retry] = await Promise.all([createWorkshopQuote(input),createWorkshopQuote(input)]);
    expect(retry.id).toBe(quote.id);
    await expect(createWorkshopQuote({...input,servicioTitulo:"Otro servicio"})).resolves.toMatchObject({id:quote.id,conflict:true});
    const another = await createWorkshopQuote({...input,creationKey:crypto.randomUUID()});
    expect(another.id).not.toBe(quote.id);
    const initial=await prisma.workshopQuote.findUniqueOrThrow({where:{id:quote.id}});
    const edit={id:quote.id,updatedAt:initial.updatedAt.toISOString()};
    // Un requestId de otra organización al editar no debe escribir en esa solicitud.
    const foreignLead=await prisma.lead.create({data:{organizationId:orgB.id,name:"Ajeno",phone:"+528110000099",source:"landing"}});
    const foreignRequest=await prisma.workshopLeadRequest.create({data:{organizationId:orgB.id,leadId:foreignLead.id,requestKey:crypto.randomUUID(),marca:"Ford",modelo:"Fiesta",anio:2015,servicioFalla:"Revisión ajena"}});
    await createWorkshopQuote({...input,requestId:foreignRequest.id,items:[{...input.items[0],precioUnitarioNeto:"200"}]},edit);
    expect((await prisma.workshopLeadRequest.findUniqueOrThrow({where:{id:foreignRequest.id}})).viewedAt).toBeNull();
    expect((await prisma.workshopQuote.findUniqueOrThrow({where:{id:quote.id}})).total.toFixed(2)).toBe("232.00");
    await expect(createWorkshopQuote(input,edit)).rejects.toThrow(/cambió/);
    await issueWorkshopQuote(quote.id);
    const issued=await prisma.workshopQuote.findUniqueOrThrow({where:{id:quote.id}});
    await expect(createWorkshopQuote(input,{id:quote.id,updatedAt:issued.updatedAt.toISOString()})).rejects.toThrow(/borrador/);
    const key=crypto.randomUUID(), scope=JSON.stringify([orgA.id,ownerId]);
    const revision=await reviseWorkshopQuote(quote.id,key,scope);
    expect((await reviseWorkshopQuote(quote.id,key,scope)).id).toBe(revision.id);
    const newQuote=await prisma.workshopQuote.findUniqueOrThrow({where:{id:revision.id},include:{items:true}});
    expect(newQuote.folio).toBeNull();expect(newQuote.estado).toBe("BORRADOR");
    expect(newQuote.items[0].precioUnitarioNeto.toFixed(2)).toBe("200.00");
    await closeWorkshopQuote(quote.id,"El cliente autorizó la nueva versión");
    expect((await prisma.workshopQuote.findUniqueOrThrow({where:{id:quote.id}})).estado).toBe("RECHAZADA");
  });

  it("refunds and cancels atomically, preserves cash history and returns only selected stock",async()=>{
    const vehicle=await prisma.workshopVehicle.findFirstOrThrow({where:{organizationId:orgA.id,placas:{not:null},vin:{not:null},kilometrajeActual:{not:null}},orderBy:{createdAt:"asc"}});
    const quote=await createWorkshopQuote({creationKey:crypto.randomUUID(),vehicleId:vehicle.id,servicioTitulo:"Cancelación local",items:[{tipo:"SERVICIO",concepto:"Trabajo",cantidad:"1",unidad:"serv.",precioUnitarioNeto:"100"}]});
    await issueWorkshopQuote(quote.id);await markWorkshopQuoteSent(quote.id);await approveWorkshopQuote(quote.id,{via:"WhatsApp",reference:"Mensaje de prueba"});
    const order=await convertWorkshopQuote(quote.id);
    await recordWorkshopOrderPayment(order.id,{requestKey:crypto.randomUUID(),monto:"100",metodo:"EFECTIVO"});
    const read=()=>prisma.workshopWorkOrder.findUniqueOrThrow({where:{id:order.id}});
    const refund={requestKey:crypto.randomUUID(),amount:"10",method:"EFECTIVO" as const,reason:"Corrección de importe recibido",version:(await read()).updatedAt.toISOString()};
    await Promise.all([refundWorkshopOrder(order.id,refund),refundWorkshopOrder(order.id,refund)]);
    expect((await read()).anticipo.toFixed(2)).toBe("90.00");
    expect((await read()).saldo.toFixed(2)).toBe("26.00");
    const part=await createWorkshopPart({sku:"RETURN-TEST",nombre:"Refacción para devolver",unidad:"pza",costoNeto:"20",precioVentaNeto:"40",stockMinimo:"0"});
    await createWorkshopPurchase({requestKey:crypto.randomUUID(),proveedor:"Prueba local",paid:false,lines:[{partId:part.id,cantidad:"2",costoUnitarioNeto:"20"}]});
    const out=await prisma.workshopInventoryMovement.create({data:{organizationId:orgA.id,workOrderId:order.id,partId:part.id,tipo:"SALIDA_ORDEN",cantidad:2,costoUnitarioNeto:20}});
    const cancel={requestKey:crypto.randomUUID(),amount:"30",method:"TRANSFERENCIA" as const,reason:"Acuerdo de cancelación con cliente",version:(await read()).updatedAt.toISOString(),returns:[{movementId:out.id,quantity:"1"}],confirmed:true as const};
    await expect(cancelWorkshopOrder(order.id,{...cancel,returns:[{movementId:out.id,quantity:"3"}]})).rejects.toThrow(/refacciones/);
    expect((await read()).estado).not.toBe("CANCELADA");
    await Promise.all([cancelWorkshopOrder(order.id,cancel),cancelWorkshopOrder(order.id,cancel)]);
    const final=await read();
    expect(final.estado).toBe("CANCELADA");expect(final.saldo.toFixed(2)).toBe("0.00");
    expect(final.anticipo.toFixed(2)).toBe("30.00");expect(await getWorkshopPartStock(part.id)).toBe("1");
    const cash=await prisma.workshopCashMovement.findMany({where:{organizationId:orgA.id,workOrderId:order.id}});
    expect(cash).toHaveLength(3);
    expect(cash.filter(c=>c.tipo==="EGRESO").reduce((n,c)=>n+Number(c.monto),0)).toBe(70);
    await expect(cancelWorkshopOrder(order.id,{...cancel,requestKey:crypto.randomUUID()})).rejects.toThrow(/cerrada/);
    auth.mockResolvedValue({user:{id:ownerId,role:"OWNER",organizationId:orgB.id}});
    await expect(cancelWorkshopOrder(order.id,cancel)).rejects.toThrow(/encontrada/);
    auth.mockResolvedValue({user:{id:ownerId,role:"AGENT",organizationId:orgA.id}});
    await expect(refundWorkshopOrder(order.id,refund)).rejects.toThrow(/autorizado/i);
    auth.mockResolvedValue({user:{id:ownerId,role:"OWNER",organizationId:orgA.id}});
  });

  it("separa la propuesta técnica, protege precios y permite cotizarla una sola vez",async()=>{
    const {saveMechanicDraft,recoverMechanicDraft,searchWorkshopParts}=await import("./workshop");
    const author=await createTestUser(orgA.id,"AGENT","mechanic-draft");
    const scope=JSON.stringify([orgA.id,author.id]), key=crypto.randomUUID();
    const line={tipo:"MANO_DE_OBRA" as const,concepto:"Cambiar filtro",cantidad:"1",unidad:"hora"};
    const content={vehicle:"UX-232",title:"Servicio",lines:[line]};
    const vehicle=await prisma.workshopVehicle.findFirstOrThrow({where:{organizationId:orgA.id}});
    const priced={vehicleId:vehicle.id,servicioTitulo:content.title,items:[{...line,precioUnitarioNeto:"100"}]};
    try {
      auth.mockResolvedValue({user:{id:author.id,role:"AGENT",organizationId:orgA.id}});
      await expect(saveMechanicDraft(scope,key,{...content,lines:priced.items})).rejects.toThrow();
      const result=await saveMechanicDraft(scope,key,content);
      expect(await saveMechanicDraft(scope,key,content)).toEqual(result);
      expect(result).toEqual({id:expect.any(String),label:"Servicio",conflict:false});
      expect(await recoverMechanicDraft(scope,key)).toEqual({id:result.id,label:"Servicio"});
      const input={...priced,mechanicDraftId:result.id};
      await expect(searchWorkshopParts("Filtro",1)).rejects.toThrow(/autorizado/);
      await expect(createWorkshopQuote(input)).rejects.toThrow(/autorizado/);
      await expect(markWorkshopQuoteSent(quoteId)).rejects.toThrow(/autorizado/);
      await expect(convertWorkshopQuote(quoteId)).rejects.toThrow(/autorizado/);
      auth.mockResolvedValue({user:{id:ownerId,role:"OWNER",organizationId:orgB.id}});
      const other=await prisma.workshopVehicle.findFirstOrThrow({where:{organizationId:orgB.id}});
      await expect(createWorkshopQuote({...input,vehicleId:other.id})).rejects.toThrow();
      auth.mockResolvedValue({user:{id:ownerId,role:"OWNER",organizationId:orgA.id}});
      const [one,two]=await Promise.all([createWorkshopQuote(input),createWorkshopQuote(input)]);
      expect(one.id).toBe(two.id);
      expect(await prisma.workshopMechanicDraft.findUnique({where:{id:result.id}})).toMatchObject({quoteId:one.id});
      auth.mockResolvedValue({user:{id:author.id,role:"AGENT",organizationId:orgA.id}});
      expect(await recoverMechanicDraft(scope,key)).toEqual({id:result.id,label:"Servicio"});
    } finally {auth.mockResolvedValue({user:{id:ownerId,role:"OWNER",organizationId:orgA.id}});}
  });

  it("descarta borradores técnicos sin borrarlos y pagina los pendientes",async()=>{
    const {saveMechanicDraft,discardMechanicDraft}=await import("./workshop");
    const {listPendingDrafts}=await import("@/lib/workshop/pending-drafts");
    const author=await createTestUser(orgA.id,"AGENT","discard-author");
    const other=await createTestUser(orgA.id,"AGENT","discard-other");
    const scope=JSON.stringify([orgA.id,author.id]);
    const content={vehicle:"UX-DESC",title:"Servicio",lines:[{tipo:"SERVICIO" as const,concepto:"Ajuste",cantidad:"1",unidad:"serv."}]};
    const as=(id:string,role:string,organizationId=orgA.id)=>auth.mockResolvedValue({user:{id,role,organizationId}});
    try {
      as(author.id,"AGENT");
      const ids:string[]=[];
      const key=crypto.randomUUID();
      ids.push((await saveMechanicDraft(scope,key,content)).id);
      for (let i=0;i<20;i++) ids.push((await saveMechanicDraft(scope,crypto.randomUUID(),content)).id);
      expect(await listPendingDrafts(prisma,orgA.id,author.id,2)).toMatchObject({total:21,page:2,pages:2,drafts:[expect.anything()]});
      expect((await listPendingDrafts(prisma,orgA.id,other.id,1)).total).toBe(0);
      as(other.id,"AGENT");
      await expect(discardMechanicDraft(ids[0])).rejects.toThrow("No autorizado");
      as(ownerId,"OWNER",orgB.id);
      await expect(discardMechanicDraft(ids[0])).rejects.toThrow("No autorizado");
      as(author.id,"AGENT");
      await discardMechanicDraft(ids[0]);
      expect((await saveMechanicDraft(scope,key,content)).conflict).toBe(true);
      as(ownerId,"OWNER");
      await discardMechanicDraft(ids[1]);
      expect(await listPendingDrafts(prisma,orgA.id,author.id,2)).toMatchObject({total:19,page:1,pages:1});
      expect(await prisma.workshopMechanicDraft.count({where:{authorId:author.id}})).toBe(21);
      const vehicle=await prisma.workshopVehicle.findFirstOrThrow({where:{organizationId:orgA.id}});
      await expect(createWorkshopQuote({vehicleId:vehicle.id,mechanicDraftId:ids[0],servicioTitulo:"Servicio",
        items:[{...content.lines[0],precioUnitarioNeto:"100"}]})).rejects.toThrow("descartado");
    } finally { as(ownerId,"OWNER"); await prisma.workshopMechanicDraft.deleteMany({where:{authorId:author.id}}); }
  });

  it("B4 · emite con los datos actuales sin cambiar las excepciones de un folio anterior",async()=>{
    const {completeDraftVehicle}=await import("./workshop");
    const v=await prisma.workshopVehicle.create({data:{organizationId:orgA.id,customerId:customerA.id,marca:"Auto",modelo:"UX4"}});
    const draft=()=>createWorkshopQuote({vehicleId:v.id,creationKey:crypto.randomUUID(),servicioTitulo:"Servicio B4",
      items:[{tipo:"SERVICIO",concepto:"Ajuste",cantidad:"1",unidad:"serv.",precioUnitarioNeto:"100"}]});
    const fill=async(quoteId:string,missing:boolean)=>{
      const q=await prisma.workshopQuote.findUniqueOrThrow({where:{id:quoteId},include:{vehicle:true}});
      await completeDraftVehicle({quoteId,quoteVersion:q.updatedAt.toISOString(),vehicleVersion:q.vehicle.updatedAt.toISOString(),
        plates:missing?"":"UX-B4-REAL",mileage:missing?"":"4321",unreadable:missing,noPlates:missing,
        plateReason:"En trámite",mileageReason:"Pantalla apagada",alternative:"UX-B4-ID"});
    };
    const prior=await draft();
    await fill(prior.id,true);
    await issueWorkshopQuote(prior.id);
    const a=await draft(), b=await draft();
    await fill(a.id,true);
    await fill(b.id,false);
    await issueWorkshopQuote(a.id);
    await issueWorkshopQuote(prior.id);
    expect(await prisma.workshopQuote.findUniqueOrThrow({where:{id:a.id},include:{vehicle:true}})).toMatchObject({
      vehicle:{placas:"UX-B4-REAL",kilometrajeActual:4321},identificacionSinPlacas:null,sinPlacasMotivo:null,odometroMotivo:null,excepcionPorId:null});
    expect(await prisma.workshopQuote.findUniqueOrThrow({where:{id:prior.id}})).toMatchObject({
      identificacionSinPlacas:"UX-B4-ID",odometroMotivo:"Pantalla apagada"});
    expect((await downloadQuotePdf(new Request("http://localhost/quote"),{params:Promise.resolve({id:a.id})})).status).toBe(200);
  });
});
