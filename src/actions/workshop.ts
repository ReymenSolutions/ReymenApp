"use server";

import { isDiscardedDraft, mechanicContent, readDraft, type MechanicContent } from "@/lib/workshop/mechanic-draft";
import { identifierKey, placeholderIdentifier } from "@/lib/workshop/vehicle-identity";
import { completeChecklist } from "@/lib/workshop/reception";
import { approval } from "@/lib/workshop/approval";
import { parseWorkshopMileage } from "@/lib/workshop/mileage";
import { createHash } from "node:crypto";
import { setMaintenanceConsent } from "@/lib/workshop/maintenance-reminders";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/user-error";
import { logAudit } from "@/lib/audit";
import { calculateNetLines } from "@/lib/workshop/money";
import { Prisma, type WorkshopOrderStatus } from "@prisma/client";
import { workshopStock } from "@/lib/workshop/inventory";
import { normalizeLine } from "@/lib/text";
import { phoneKey } from "@/lib/phone";
import { closeQuoteTask, syncOrderTasks, taskForSentQuote } from "@/lib/workshop/auto-tasks";
import { loyaltyVisitForDelivery } from "@/lib/workshop/loyalty-visit";
import { BELL_KINDS } from "@/lib/workshop/bell-kinds";
import { customerFromWonLead, ensureWorkshopCustomer, phoneOwner, type PhoneOwner } from "@/lib/workshop/customers";
import { vehicleYear } from "@/lib/workshop/vehicle-year";
import { boardCar } from "@/lib/workshop/panel-board";

const serviceInput = z.object({
  nameEs: z.string().trim().min(2).max(120),
  nameEn: z.string().trim().min(2).max(120),
  costoNeto: z.string().optional(),
  precioVentaNeto: z.string().optional(),
  duracionMin: z.string().trim().regex(/^\d{0,4}$/).optional(),
  active: z.boolean(),
});

/** Configura conceptos del taller sin inferir precios ni costos. */
export async function saveWorkshopService(id: string | null, input: z.input<typeof serviceInput>) {
  const { orgId, userId } = await requireWorkshopOwner();
  const parsed = serviceInput.safeParse(input);
  if (!parsed.success) throw new UserError("Revisa el servicio");
  const d = parsed.data;
  const money = (value?: string) => {
    if (!value?.trim()) return null;
    try {
      const amount = new Prisma.Decimal(value);
      if (!amount.isFinite() || amount.lt(0) || amount.decimalPlaces() > 2 || amount.gt(9999999999.99)) throw new Error();
      return amount;
    } catch { throw new UserError("Revisa el costo y precio netos"); }
  };
  const data = { nameEs: d.nameEs, nameEn: d.nameEn, costoNeto: money(d.costoNeto), precioVentaNeto: money(d.precioVentaNeto), ...(d.duracionMin === undefined ? {} : { duracionMin: Number(d.duracionMin) || null }), active: d.active, provisional: false };
  let serviceId: string;
  try {
    if (id) {
      const updated = await prisma.workshopService.updateMany({ where: { id, organizationId: orgId }, data });
      if (!updated.count) throw new UserError("Servicio no disponible");
      serviceId = id;
    } else {
      serviceId = (await prisma.workshopService.create({ data: { ...data, organizationId: orgId }, select: { id: true } })).id;
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new UserError("Ya existe un servicio con ese nombre");
    throw error;
  }
  await logAudit({ organizationId: orgId, userId, action: id ? "workshop.service.update" : "workshop.service.create", resource: "WorkshopService", resourceId: serviceId });
  revalidatePath("/portal/workshop");
  revalidatePath("/taller-wolf");
  return { id: serviceId };
}

// Las tres columnas comparten identidad. Serializar también las altas que compiten con el borrador.
async function reserveIdentifiers(tx:Prisma.TransactionClient, orgId:string, vehicleId:string|null, values:(string|null)[]) {
  const keys=values.filter((v):v is string=>!!v).map(identifierKey);
  if (!keys.length) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('workshop.identity'), hashtext(${orgId}))`;
  const matches=await tx.$queryRaw<{id:string}[]>`
    SELECT id FROM "WorkshopVehicle"
    WHERE "organizationId"=${orgId} AND id IS DISTINCT FROM ${vehicleId}
      AND EXISTS (SELECT 1 FROM unnest(ARRAY[placas,vin,"identificacionAlterna"]) AS ids(value)
        WHERE regexp_replace(upper(value),'[^A-Z0-9]','','g') IN (${Prisma.join(keys)}))
    LIMIT 1`;
  if (matches.length) throw new UserError("Esa placa o identificación ya pertenece a otro vehículo.");
}

/** Prospecto → cliente del taller. Repetirlo devuelve al mismo cliente: nunca duplica. */
export async function convertLeadToCustomer(leadId: string) {
  const { orgId, userId } = await requireWorkshopOwner();
  const lead = await prisma.lead.findFirst({ where: { id: leadId, organizationId: orgId, deletedAt: null }, select: { id: true, status: true } });
  if (!lead) throw new UserError("Contacto no encontrado");
  const customer = await customerFromWonLead(orgId, lead.id, userId);
  if (!customer) throw new UserError("Agrega un teléfono de 10 dígitos al contacto para convertirlo en cliente");
  if (lead.status !== "WON") {
    await prisma.lead.update({ where: { id: lead.id }, data: { status: "WON" } });
    await logAudit({ organizationId: orgId, userId, action: "lead.status_change", resource: "Lead", resourceId: lead.id, metadata: { from: lead.status, to: "WON", via: "workshop" } });
  }
  revalidatePath("/portal/workshop");
  revalidatePath("/portal/leads");
  revalidatePath(`/portal/leads/${lead.id}`);
  return customer;
}

const vehicleInput = z.object({
  phoneConfirmed: z.boolean().optional(),
  customerId: z.string(),
  newCustomer: z.object({ name: z.string().trim().min(2).max(120), phone: z.string().trim().min(10).max(30) }).optional(),
  placas: z.string().trim().max(20).optional(),
  vin: z.string().trim().max(17).optional(),
  marca: z.string().trim().min(1).max(80),
  modelo: z.string().trim().min(1).max(80),
  anio: vehicleYear,
  kilometrajeActual: z.string().optional(),
});

/** Si el teléfono del cliente nuevo ya es de alguien, no guarda nada y devuelve de quién es; se repite con `phoneConfirmed`. */
export async function createWorkshopVehicle(input: z.input<typeof vehicleInput>): Promise<{ id: string; owner?: undefined } | { id?: undefined; owner: PhoneOwner }> {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId || !["OWNER", "ADMIN", "SUPER_ADMIN"].includes(session.user.role)) throw new UserError("No autorizado");
  await assertModuleEnabled(orgId, "WORKSHOP");
  const parsed = vehicleInput.safeParse(input);
  if (!parsed.success) throw new UserError("Revisa los datos del vehículo");
  const data = parsed.data;
  const known = data.newCustomer ? null : await prisma.customer.findFirst({ where: { id: data.customerId, organizationId: orgId }, select: { id: true } });
  if (!known && !data.newCustomer) throw new UserError("Cliente del CRM no encontrado en tu organización");

  const plates = data.placas?.toUpperCase().replace(/\s+/g, "") || null;
  const vin = data.vin?.toUpperCase().replace(/\s+/g, "") || null;
  if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) throw new UserError("El VIN debe tener 17 caracteres válidos o quedar vacío");
  const mileage = data.kilometrajeActual?.trim() ? z.coerce.number().int().min(0).max(10_000_000).safeParse(data.kilometrajeActual.trim()) : null;
  if (mileage && !mileage.success) throw new UserError("Revisa el kilometraje");
  const identifiers = [...(plates ? [{ placas: plates }] : []), ...(vin ? [{ vin }] : [])];
  const existing = identifiers.length ? await prisma.workshopVehicle.findFirst({
    where: { organizationId: orgId, OR: identifiers },
    select: { id: true },
  }) : null;
  if (existing) throw new UserError("Las placas o el VIN ya están registrados; reutiliza ese vehículo");

  if (plates && placeholderIdentifier(plates)) throw new UserError("Revisa las placas o déjalas vacías");
  if (data.newCustomer && !data.phoneConfirmed) {
    const owner = await phoneOwner(prisma, orgId, data.newCustomer.phone);
    if (owner) return { owner };
  }
  const vehicle = await prisma.$transaction(async tx=>{
    const customer = known ?? await ensureWorkshopCustomer(tx, orgId, data.newCustomer!);
    if (!customer) throw new UserError("Escribe un teléfono de 10 dígitos para el cliente");
    await reserveIdentifiers(tx,orgId,null,[plates,vin]);
    return tx.workshopVehicle.create({
    data: { organizationId: orgId, customerId: customer.id, placas: plates, vin, marca: data.marca, modelo: data.modelo, anio: data.anio, kilometrajeActual: mileage?.data ?? null },
    select: { id: true },
  });
  });
  await logAudit({ organizationId: orgId, userId: session.user.id, action: "workshop.vehicle.create", resource: "WorkshopVehicle", resourceId: vehicle.id });
  revalidatePath("/portal/workshop");
  return { id: vehicle.id };
}

/** Convierte una solicitud pública tras verificar los datos que exige una ficha completa. */
export async function markWorkshopRequestViewed(requestId: string) {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId || !["OWNER", "ADMIN", "SUPER_ADMIN", "MANAGER", "AGENT"].includes(session.user.role)) throw new UserError("No autorizado");
  await assertModuleEnabled(orgId, "WORKSHOP");
  const userId = session.user.id;
  const result = await prisma.workshopLeadRequest.updateMany({
    where: { id: requestId, organizationId: orgId, viewedAt: null },
    data: { viewedAt: new Date(), viewedById: userId },
  });
  if (result.count) {
    await logAudit({ organizationId: orgId, userId, action: "workshop.inquiry.view", resource: "WorkshopLeadRequest", resourceId: requestId });
  }
  revalidatePath("/portal/workshop");
  return { updated: result.count > 0 };
}

export async function discardWorkshopRequest(requestId: string) {
  const { orgId, userId } = await requireWorkshopOwner();
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "WorkshopLeadRequest" WHERE id=${requestId} AND "organizationId"=${orgId} FOR UPDATE`;
    const row = await tx.workshopLeadRequest.findFirst({where:{id:requestId,organizationId:orgId},select:{discardedAt:true,quote:{select:{id:true}}}});
    if (!row || row.discardedAt || row.quote) return { count:0, quoteId:row?.quote?.id };
    await tx.workshopLeadRequest.update({where:{id:requestId},data:{discardedAt:new Date(),discardedById:userId,viewedAt:new Date(),viewedById:userId}});
    return { count:1, quoteId:undefined };
  });
  if (result.count) await logAudit({ organizationId: orgId, userId, action: "workshop.inquiry.discard", resource: "WorkshopLeadRequest", resourceId: requestId });
  revalidatePath("/portal/workshop");
  return { updated: result.count > 0, quoteId: result.quoteId };
}

export async function createWorkshopVehicleFromRequest(requestId: string, rawVin: string, confirmedIdentity: boolean, rawPlacas?: string, rawKilometraje?: string, approvedVersion?: string) {
  const { orgId, userId } = await requireWorkshopOwner();
  if (confirmedIdentity !== true) throw new UserError("Verifica la identidad del cliente antes de vincular la solicitud");
  const vinText = rawVin.trim().toUpperCase().replace(/\s+/g, "");
  const vinResult = vinText ? z.string().length(17).regex(/^[A-HJ-NPR-Z0-9]+$/).safeParse(vinText) : null;
  if (vinResult && !vinResult.success) throw new UserError("El VIN debe tener 17 caracteres válidos o quedar vacío");
  const vin = vinResult?.data ?? null;
  const request = await prisma.workshopLeadRequest.findFirst({
    where: { id: requestId, organizationId: orgId },
    select: { id: true, vehicleId:true,leadId: true, placas: true, marca: true, modelo: true, anio: true, kilometraje: true, servicioFalla: true, lead: { select: { id: true, name: true, phone: true, phoneKey: true, deletedAt: true, metadata: true } } },
  });
  if (!request || !request.lead.phone || !request.lead.phoneKey) throw new UserError("Solicitud del taller no disponible");
  if (request.vehicleId) return {id:request.vehicleId,servicioFalla:request.servicioFalla};
  const platesText = rawPlacas?.trim() || request.placas?.trim() || "";
  const platesResult = platesText ? z.string().min(4).max(12).regex(/^[A-Za-z0-9 -]+$/).safeParse(platesText) : null;
  if (platesResult && !platesResult.success) throw new UserError("Revisa las placas o déjalas vacías");
  const plates = platesResult?.data.toUpperCase().replace(/\s+/g, "") ?? null;
  if (plates && placeholderIdentifier(plates)) throw new UserError("Revisa las placas o déjalas vacías");
  const mileage = parseWorkshopMileage(rawKilometraje?.trim() || String(request.kilometraje ?? ""));
  if (mileage === undefined) throw new UserError("Revisa el kilometraje o déjalo vacío");
  const identifiers = [...(plates ? [{ placas: plates }] : []), ...(vin ? [{ vin }] : [])];
  const matches = identifiers.length ? await prisma.workshopVehicle.findMany({
    where:{organizationId:orgId,OR:identifiers},include:{customer:{select:{phoneKey:true}}},take:2,
  }) : [];
  const match = matches[0];
  if (matches.length > 1 || (match && ((match.placas && plates && match.placas !== plates) || (match.vin && vin && match.vin !== vin))))
    throw new UserError("Placas y VIN no coinciden con el mismo vehículo. Revisa ambos.");
  if (match && match.customer.phoneKey !== request.lead.phoneKey)
    throw new UserError("Las placas o el VIN pertenecen a otro cliente; revisa el vehículo existente");
  if (match && mileage !== null && match.kilometrajeActual !== null && mileage < match.kilometrajeActual)
    throw new UserError("La lectura es menor que la registrada. Revisa el kilometraje.");
  const confirmation = match && createHash("sha256").update(JSON.stringify([orgId,userId,requestId,match.id,match.updatedAt,plates,vin,mileage])).digest("hex");
  if (match && confirmation !== approvedVersion) return {id:match.id,servicioFalla:request.servicioFalla,
    review:{version:confirmation, name:[match.marca,match.modelo,match.anio].filter(Boolean).join(" "),
      plates:match.placas,vin:match.vin,mileage:match.kilometrajeActual, newPlates:plates,newVin:vin,newMileage:mileage}};
  const activeLeads = request.lead.deletedAt ? await prisma.lead.findMany({ where: { organizationId: orgId, phoneKey: request.lead.phoneKey, deletedAt: null }, select: { id: true }, take: 2 }) : [];
  if (request.lead.deletedAt && activeLeads.length !== 1) throw new UserError("El contacto fue fusionado. Revisa su ficha del CRM antes de vincular esta solicitud");
  const leadId = request.lead.deletedAt ? activeLeads[0].id : request.lead.id;
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "WorkshopLeadRequest" WHERE id = ${requestId} AND "organizationId" = ${orgId} FOR UPDATE`;
    const locked = await tx.workshopLeadRequest.findFirst({ where: { id: requestId, organizationId: orgId }, select: { vehicleId: true, discardedAt: true } });
    if (!locked || locked.discardedAt) throw new UserError("Solicitud del taller no disponible");
    if (locked.vehicleId) return { id: locked.vehicleId, created: false };
    const customer = await tx.customer.upsert({
      where: { organizationId_phoneKey: { organizationId: orgId, phoneKey: request.lead.phoneKey! } },
      create: { organizationId: orgId, phone: request.lead.phone!, phoneKey: request.lead.phoneKey!, name: request.lead.name, leadId, consentAccepted: false },
      update: {}, select: { id: true },
    });
    await tx.customer.updateMany({ where: { id: customer.id, organizationId: orgId, leadId: null }, data: { leadId } });
    // La casilla opcional del formulario web se vuelve el permiso del cliente, sin reactivar una baja previa.
    const webConsent = (request.lead.metadata as { consent?: { maintenanceReminders?: unknown; at?: unknown } } | null)?.consent;
    if (webConsent?.maintenanceReminders === true && !(await tx.workshopReminderConsent.findUnique({ where: { organizationId_customerId: { organizationId: orgId, customerId: customer.id } }, select: { id: true } }))) {
      const at = typeof webConsent.at === "string" && !Number.isNaN(Date.parse(webConsent.at)) ? new Date(webConsent.at) : new Date();
      await setMaintenanceConsent(tx, orgId, customer.id, true, "web", null, at);
    }
    if (request.leadId !== leadId) await tx.workshopLeadRequest.update({ where: { id: requestId }, data: { leadId } });
    await reserveIdentifiers(tx,orgId,match?.id ?? null,[plates,vin]);
    if (match) {
      const changed = await tx.workshopVehicle.updateMany({where:{id:match.id,customerId:customer.id,organizationId:orgId,updatedAt:match.updatedAt},
        data:{placas:match.placas || plates,vin:match.vin || vin,kilometrajeActual:mileage ?? match.kilometrajeActual}});
      if (!changed.count) throw new UserError("El vehículo cambió. Vuelve a comprobar la ficha.");
      await tx.workshopLeadRequest.update({where:{id:request.id},data:{vehicleId:match.id}});
      return {id:match.id,created:false};
    }
    const vehicle = await tx.workshopVehicle.create({ data: {
      organizationId: orgId, customerId: customer.id, placas: plates, vin,
      marca: request.marca, modelo: request.modelo, anio: request.anio, kilometrajeActual: mileage,
    }, select: { id: true } });
    await tx.workshopLeadRequest.update({ where: { id: request.id }, data: { vehicleId: vehicle.id } });
    return { id: vehicle.id, created: true };
  });
  if (result.created) await logAudit({ organizationId: orgId, userId, action: "workshop.vehicle.from_request", resource: "WorkshopVehicle", resourceId: result.id, metadata: { requestId, identityConfirmed: true } });
  revalidatePath("/portal/workshop");
  return { id: result.id, servicioFalla: request.servicioFalla };
}

export async function recoverManualQuote(scope: string, key: string) {
  const { orgId, userId } = await requireWorkshopOwner();
  checkScope(scope, orgId, userId);
  const row = await prisma.workshopQuote.findFirst({ where: { organizationId: orgId, creadoPorId: userId, requestId: null,
    creationKey: z.string().uuid().parse(key) }, select: { id: true, servicioTitulo: true, total: true } });
  return row && { id: row.id, label: row.servicioTitulo + " · $" + row.total.toFixed(2) };
}

async function mechanicSession(scope:string) {
  const {orgId,userId,assignment}=await requireWorkshopOperator();
  if (!assignment.mecanicoAsignadoId || !scope) throw new UserError("No autorizado");
  checkScope(scope,orgId,userId);
  return {organizationId:orgId,authorId:userId};
}

export async function recoverMechanicDraft(scope:string,key:string) {
  const actor=await mechanicSession(scope);
  const row=await prisma.workshopMechanicDraft.findFirst({where:{...actor,requestKey:z.string().uuid().parse(key)},
    select:{id:true,content:true}});
  return row && {id:row.id,label:readDraft(row.content).title};
}

export async function saveMechanicDraft(scope:string,key:string,input:MechanicContent) {
  const actor=await mechanicSession(scope);
  const parsed=mechanicContent.safeParse(input);
  if (!parsed.success) throw new UserError("Revisa el vehículo, el trabajo y las cantidades del borrador.");
  const requestKey=z.string().uuid().parse(key);
  const result=await prisma.$transaction(async tx=>{
    const {organizationId}=actor;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}),hashtext(${requestKey}))`;
    const prior=await tx.workshopMechanicDraft.findUnique({where:{organizationId_requestKey:{organizationId,requestKey}},
      select:{id:true,authorId:true,content:true}});
    if (prior) {
      if (prior.authorId!==actor.authorId) throw new UserError("No autorizado");
      const old=readDraft(prior.content);
      // Un borrador descartado no cuenta como enviado: se ofrece guardarlo como otro.
      return {id:prior.id,label:old.title,conflict:isDiscardedDraft(prior.content) || JSON.stringify(old)!==JSON.stringify(parsed.data)};
    }
    const row=await tx.workshopMechanicDraft.create({data:{...actor,requestKey,content:parsed.data},select:{id:true}});
    return {id:row.id,label:parsed.data.title,conflict:false};
  });
  revalidatePath("/portal/workshop");
  return result;
}

/** Lo descarta su autor o quien pone precios. No borra: marca quién y cuándo. */
export async function discardMechanicDraft(draftId:string) {
  const {orgId,userId,assignment}=await requireWorkshopOperator();
  const id=z.string().min(1).parse(draftId);
  const changed=await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "WorkshopMechanicDraft" WHERE id=${id} AND "organizationId"=${orgId} FOR UPDATE`;
    const row=await tx.workshopMechanicDraft.findFirst({where:{id,organizationId:orgId,...(assignment.mecanicoAsignadoId ? {authorId:userId} : {})},
      select:{content:true,quoteId:true}});
    if (!row) throw new UserError("No autorizado");
    if (row.quoteId) throw new UserError("Este borrador ya se cotizó.");
    if (isDiscardedDraft(row.content)) return false;
    await tx.workshopMechanicDraft.update({where:{id},data:{content:{...readDraft(row.content),discarded:{at:new Date().toISOString(),by:userId}}}});
    return true;
  });
  if (changed) await logAudit({organizationId:orgId,userId,action:"workshop.draft.discard",resource:"WorkshopMechanicDraft",resourceId:id});
  revalidatePath("/portal/workshop");
}

const quoteInput = z.object({
  mechanicDraftId:z.string().min(1).optional(),
  scope: z.string().optional(),
  creationKey: z.string().uuid().optional(),
  requestVersion: z.string().datetime().optional(),
  vehicleId: z.string().min(1),
  incluyeIva: z.boolean().default(true),
  requestId: z.string().optional(),
  servicioTitulo: z.string().trim().min(2).max(160),
  tiempoEstimado: z.string().trim().max(100).optional(),
  notas: z.string().trim().max(2000).optional(),
  items: z.array(z.object({
    claveProdServ: z.string().regex(/^\d{8}$/).optional(),
    claveUnidad: z.string().regex(/^[A-Z0-9]{2,3}$/).optional(),
    objetoImp: z.enum(["01","02","03","04"]).optional(),
    tipo: z.enum(["REFACCION", "MANO_DE_OBRA", "SERVICIO"]),
    partId: z.string().optional(),
    concepto: z.string().trim().min(2).max(160),
    detalle: z.string().trim().max(1000).optional(),
    cantidad: z.string(),
    unidad: z.string().trim().min(1).max(24),
    precioUnitarioNeto: z.string(),
    costoUnitarioNeto: z.string().optional(),
  })).min(1).max(100),
});

export async function createWorkshopQuote(input: z.input<typeof quoteInput>, edit?: {id:string; updatedAt:string}) {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId || !["OWNER", "ADMIN", "SUPER_ADMIN"].includes(session.user.role)) throw new UserError("No autorizado");
  await assertModuleEnabled(orgId, "WORKSHOP");
  const parsed = quoteInput.safeParse(input);
  if (!parsed.success) throw new UserError("Revisa los datos de la cotización");
  const data = parsed.data;
  checkScope(data.scope, orgId, session.user.id);
  if (data.mechanicDraftId && (edit || data.requestId)) throw new UserError("Revisa los datos de la cotización");
  const manual = !edit && !data.requestId && !data.mechanicDraftId;
  if (manual && !data.creationKey) throw new UserError("Vuelve a abrir el formulario para crear una cotización.");
  const creationHash = createHash("sha256").update(JSON.stringify({ ...data, scope: undefined, creationKey: undefined, requestVersion: undefined })).digest("hex");
  const vehicle = await prisma.workshopVehicle.findFirst({ where: { id: data.vehicleId, organizationId: orgId }, select: { id: true, customerId: true } });
  if (!vehicle) throw new UserError("Vehículo no encontrado en tu organización");
  const partIds = [...new Set(data.items.filter((item) => item.tipo === "REFACCION").map((item) => item.partId).filter((id): id is string => !!id))];
  if (data.items.some((item) => item.tipo === "REFACCION" && !item.partId)) throw new UserError("Selecciona una refacción del inventario para cada línea de refacción");
  const parts = await prisma.workshopPart.findMany({ where: { organizationId: orgId, id: { in: partIds } }, select: { id: true, claveProdServ: true, claveUnidad: true, objetoImp: true } });
  if (parts.length !== partIds.length) throw new UserError("Una refacción no pertenece a tu organización");
  let totals;
  try {
    totals = calculateNetLines(data.items.map((item) => ({ cantidad: item.cantidad, precioUnitarioNeto: item.precioUnitarioNeto, costoUnitarioNeto: item.costoUnitarioNeto || null })), data.incluyeIva);
  } catch {
    throw new UserError("Revisa cantidades, costos y precios netos");
  }
  const settings = await prisma.workshopSettings.findUnique({ where: { organizationId: orgId } });
  const quote = await prisma.$transaction(async (tx) => {
    if (data.mechanicDraftId) {
      await tx.$queryRaw`SELECT id FROM "WorkshopMechanicDraft" WHERE id=${data.mechanicDraftId} AND "organizationId"=${orgId} FOR UPDATE`;
      const pending=await tx.workshopMechanicDraft.findFirst({where:{id:data.mechanicDraftId,organizationId:orgId},
        select:{content:true,quote:{select:{id:true,organizationId:true,creationHash:true}}}});
      if (!pending || (pending.quote && pending.quote.organizationId!==orgId)) throw new UserError("Revisa los datos de la cotización");
      if (isDiscardedDraft(pending.content)) throw new UserError("Este borrador fue descartado.");
      if (pending.quote) return {id:pending.quote.id,created:false,conflict:pending.quote.creationHash!==creationHash};
    }
    if (manual && data.creationKey) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${JSON.stringify([orgId,data.creationKey])}))`;
      const prior = await tx.workshopQuote.findUnique({ where: { organizationId_creationKey: { organizationId: orgId, creationKey: data.creationKey } } });
      if (prior) {
        if (prior.creadoPorId !== session.user.id)
          throw new UserError("Este intento ya guardó otra cotización. Revisa el borrador antes de iniciar otra.");
        return { id: prior.id, created: false, conflict:prior.creationHash !== creationHash, label:prior.servicioTitulo+" · $"+prior.total.toFixed(2) };
      }
    }
    let vehicleChanged = false;
    let linkedEdit = false;
    if (edit) {
      await tx.$queryRaw`SELECT id FROM "WorkshopQuote" WHERE id=${edit.id} AND "organizationId"=${orgId} FOR UPDATE`;
      const current = await tx.workshopQuote.findFirst({where:{id:edit.id,organizationId:orgId},include:{workOrder:{select:{id:true}}}});
      if (!current || current.estado!=="BORRADOR" || current.folio || current.workOrder || current.cerradaEn) throw new UserError("Solo se puede editar un borrador sin folio");
      if(current.updatedAt.toISOString()!==edit.updatedAt) throw new UserError("La cotización cambió; recarga antes de editar");
      vehicleChanged = current.vehicleId !== vehicle.id;
      linkedEdit = !!current.requestId;
      if(current.requestId && current.vehicleId!==vehicle.id) throw new UserError("Conserva el vehículo de la solicitud");
      await tx.workshopQuoteItem.deleteMany({where:{quoteId:current.id,organizationId:orgId}});
    }
    if (data.requestId && !edit) {
      await tx.$queryRaw`SELECT id FROM "WorkshopLeadRequest" WHERE id = ${data.requestId} AND "organizationId" = ${orgId} FOR UPDATE`;
      const request = await tx.workshopLeadRequest.findFirst({ where: { id: data.requestId, organizationId: orgId }, select: { vehicleId: true, updatedAt: true, discardedAt: true, quote: { select: { id: true, creationHash: true } } } });
      if (!request || request.discardedAt || request.vehicleId !== vehicle.id) throw new UserError("Solicitud del taller no disponible para cotizar");
      if (request.quote) return { id: request.quote.id, created: false, conflict: request.quote.creationHash !== creationHash };
      if (request.updatedAt.toISOString() !== data.requestVersion)
        throw new UserError("La solicitud cambió. Abre otra pestaña para comparar antes de guardar.");
    }
    const payload = {
      organizationId: orgId,
      customerId: vehicle.customerId,
      vehicleId: vehicle.id,
      ...(!edit ? {requestId: data.requestId || null, creationKey: manual ? data.creationKey : null, creationHash, creadoPorId: session.user.id} : {}),
      incluyeIva: data.incluyeIva,
      servicioTitulo: data.servicioTitulo,
      tiempoEstimado: data.tiempoEstimado || null,
      notas: data.notas || null,
      vigenciaDias: settings?.vigenciaDias ?? 15,
      garantiaDias: settings?.garantiaDias ?? 90,
      garantiaKm: settings?.garantiaKm ?? 5000,
      subtotalNeto: totals.subtotalNeto,
      iva: totals.iva,
      total: totals.total,
      costoTotalNeto: totals.costoTotalNeto,
      utilidadNeta: totals.utilidadNeta,
      items: { create: data.items.map((item, index) => ({
        organizationId: orgId,
        tipo: item.tipo,
        claveProdServ: item.claveProdServ ?? parts.find(p=>p.id===item.partId)?.claveProdServ, claveUnidad: item.claveUnidad ?? parts.find(p=>p.id===item.partId)?.claveUnidad, objetoImp: item.objetoImp ?? parts.find(p=>p.id===item.partId)?.objetoImp,
        partId: item.tipo === "REFACCION" ? item.partId : null,
        concepto: item.concepto,
        detalle: item.detalle || null,
        cantidad: item.cantidad,
        unidad: item.unidad,
        precioUnitarioNeto: item.precioUnitarioNeto,
        costoUnitarioNeto: item.costoUnitarioNeto || null,
        importeNeto: totals.lines[index].importeNeto,
        ivaImporte: totals.lines[index].ivaImporte,
        importeConIva: totals.lines[index].importeConIva,
      })) },
    };
    const saved = edit ? await tx.workshopQuote.update({where:{id:edit.id},data:{...payload,...(vehicleChanged ? {sinPlacasMotivo:null,identificacionSinPlacas:null,odometroMotivo:null,excepcionPorId:null} : {}),creationHash:linkedEdit ? null : undefined,vigenciaDias:undefined,garantiaDias:undefined,garantiaKm:undefined},select:{id:true}}) : await tx.workshopQuote.create({data:payload,select:{id:true}});
    if (data.mechanicDraftId) {
      const linked=await tx.workshopMechanicDraft.updateMany({
        where:{id:data.mechanicDraftId,organizationId:orgId,quoteId:null},data:{quoteId:saved.id}});
      if (!linked.count) throw new UserError("Revisa los datos de la cotización");
    }
    // Solo la solicitud ya validada (alta) y siempre dentro de la organización: al editar no se toca ninguna.
    if (data.requestId && !edit) await tx.workshopLeadRequest.updateMany({ where: { id: data.requestId, organizationId: orgId }, data: { viewedAt: new Date(), viewedById: session.user.id } });
    return { id: saved.id, created: true };
  });
  if ("conflict" in quote && quote.conflict) return { id: quote.id, conflict: true, label:"label" in quote ? quote.label : undefined };
  if (quote.created) await logAudit({ organizationId: orgId, userId: session.user.id, action: edit ? "workshop.quote.edit" : "workshop.quote.create", resource: "WorkshopQuote", resourceId: quote.id });
  revalidatePath("/portal/workshop");
  return { id: quote.id };
}

/** Permite corregir el tratamiento de IVA solo mientras la oferta sigue en borrador sin folio. */
export async function setWorkshopQuoteIva(quoteId: string, incluyeIva: boolean) {
  const { orgId, userId } = await requireWorkshopOwner();
  if (typeof incluyeIva !== "boolean") throw new UserError("Revisa la opción de IVA");
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "WorkshopQuote" WHERE id = ${quoteId} AND "organizationId" = ${orgId} FOR UPDATE`;
    const quote = await tx.workshopQuote.findFirst({ where: { id: quoteId, organizationId: orgId }, include: { items: { orderBy: { createdAt: "asc" } } } });
    if (!quote || quote.estado !== "BORRADOR" || quote.folio) throw new UserError("Solo puedes cambiar el IVA antes de emitir el folio");
    if (quote.incluyeIva === incluyeIva) return false;
    const totals = calculateNetLines(quote.items.map((item) => ({ cantidad: item.cantidad.toString(), precioUnitarioNeto: item.precioUnitarioNeto.toFixed(2), costoUnitarioNeto: item.costoUnitarioNeto?.toFixed(2) ?? null })), incluyeIva);
    for (const [index, item] of quote.items.entries()) {
      await tx.workshopQuoteItem.update({ where: { id: item.id }, data: { importeNeto: totals.lines[index].importeNeto, ivaImporte: totals.lines[index].ivaImporte, importeConIva: totals.lines[index].importeConIva } });
    }
    await tx.workshopQuote.update({ where: { id: quoteId }, data: { creationHash: quote.requestId ? null : undefined, incluyeIva, subtotalNeto: totals.subtotalNeto, iva: totals.iva, total: totals.total, costoTotalNeto: totals.costoTotalNeto, utilidadNeta: totals.utilidadNeta } });
    return true;
  });
  if (updated) await logAudit({ organizationId: orgId, userId, action: "workshop.quote.iva.update", resource: "WorkshopQuote", resourceId: quoteId, metadata: { incluyeIva } });
  revalidatePath("/portal/workshop");
  return { updated };
}

async function requireWorkshopOwner() {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId || !["OWNER", "ADMIN", "SUPER_ADMIN"].includes(session.user.role)) throw new UserError("No autorizado");
  await assertModuleEnabled(orgId, "WORKSHOP");
  return { orgId, userId: session.user.id, role: session.user.role };
}

const identityInput = z.object({
  quoteId:z.string().min(1), quoteVersion:z.string().datetime(), vehicleVersion:z.string().datetime(),
  plates:z.string().trim().max(20), mileage:z.string().trim(), noPlates:z.boolean(), unreadable:z.boolean(),
  plateReason:z.string().trim().max(500), mileageReason:z.string().trim().max(500), alternative:z.string().trim().max(24),
});

export async function completeDraftVehicle(raw: z.input<typeof identityInput>) {
  const { orgId, userId } = await requireWorkshopOwner();
  const parsed = identityInput.safeParse(raw);
  if (!parsed.success) throw new UserError("Revisa la identificación y los motivos del vehículo.");
  const d = parsed.data;
  try {
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "WorkshopQuote" WHERE id=${d.quoteId} AND "organizationId"=${orgId} FOR UPDATE`;
      const q = await tx.workshopQuote.findFirst({where:{id:d.quoteId,organizationId:orgId,estado:"BORRADOR",folio:null,cerradaEn:null},
        include:{vehicle:true}});
      if (!q || q.vehicle.organizationId !== orgId || q.customerId !== q.vehicle.customerId ||
        q.updatedAt.toISOString() !== d.quoteVersion || q.vehicle.updatedAt.toISOString() !== d.vehicleVersion)
        throw new UserError("El vehículo o el borrador cambió. Compara los datos antes de guardar.");
      const v = q.vehicle;
      const plates = d.plates.toUpperCase().replace(/\s+/g,"");
      const alternative = d.alternative.toUpperCase().replace(/\s+/g,"");
      const identifier = v.vin || v.identificacionAlterna || alternative;
      if ((!v.placas && (d.noPlates ? !!plates || d.plateReason.length < 3 || !identifier || !/^[A-Z0-9-]{3,24}$/.test(identifier) || placeholderIdentifier(identifier)
        : !/^[A-Z0-9-]{2,20}$/.test(plates) || placeholderIdentifier(plates))) ||
        (v.kilometrajeActual === null && (d.unreadable ? !!d.mileage || d.mileageReason.length < 3 :
          !/^\d{1,8}$/.test(d.mileage) || Number(d.mileage) > 10000000)) ||
        (v.placas && (d.noPlates || d.plates)) || (v.kilometrajeActual !== null && (d.unreadable || d.mileage)))
        throw new UserError("Revisa la identificación y los motivos del vehículo.");
      await reserveIdentifiers(tx,orgId,v.id,[plates,d.noPlates ? identifier : null]);
      const version = new Date(Math.max(Date.now(),v.updatedAt.getTime()+1,q.updatedAt.getTime()+1));
      const result = await tx.workshopVehicle.updateMany({where:{id:v.id,organizationId:orgId,customerId:q.customerId,updatedAt:v.updatedAt},
        data:{updatedAt:version,placas:v.placas || plates || null,
          kilometrajeActual:v.kilometrajeActual ?? (d.unreadable ? null : Number(d.mileage)),
          identificacionAlterna:d.noPlates && !v.vin ? identifier : undefined}});
      if (!result.count) throw new UserError("El vehículo o el borrador cambió. Compara los datos antes de guardar.");
      await tx.workshopQuote.update({where:{id:q.id},data:{updatedAt:version,
        sinPlacasMotivo:d.noPlates ? d.plateReason : null, identificacionSinPlacas:d.noPlates ? identifier : null,
        odometroMotivo:d.unreadable ? d.mileageReason : null, excepcionPorId:d.noPlates || d.unreadable ? userId : null}});
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      throw new UserError("Esa placa o identificación ya pertenece a otro vehículo.");
    throw error;
  }
  await logAudit({organizationId:orgId,userId,action:"workshop.quote.vehicle",resource:"WorkshopQuote",resourceId:d.quoteId,
    metadata:{noPlates:d.noPlates,unreadable:d.unreadable}});
  revalidatePath("/portal/workshop");
}

/** El folio se asigna solo cuando el PDF puede mostrar todos los datos obligatorios. */
export async function issueWorkshopQuote(quoteId: string, version?: string) {
  const { orgId, userId } = await requireWorkshopOwner();
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "WorkshopQuote" WHERE id = ${quoteId} AND "organizationId" = ${orgId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "WorkshopVehicle" WHERE "organizationId"=${orgId}
      AND id=(SELECT "vehicleId" FROM "WorkshopQuote" WHERE id=${quoteId} AND "organizationId"=${orgId}) FOR SHARE`;
    const quote = await tx.workshopQuote.findFirst({ where: { id: quoteId, organizationId: orgId }, include: { customer: true, vehicle: true, items: true } });
    if (!quote) throw new UserError("Cotización no encontrada");
    if (quote.estado !== "BORRADOR") throw new UserError("Solo se puede emitir una cotización en borrador");
    if (quote.folio) return { id: quote.id, folio: quote.folio, created: false };
    if (version && quote.updatedAt.toISOString() !== version)
      throw new UserError("La cotización cambió. Revisa la vista previa antes de emitir.");
    // El VIN es opcional: muchos clientes no lo traen. Placas y kilometraje identifican el vehículo en el PDF.
    if (!quote.customer.name?.trim() || !quote.customer.phone.trim() || quote.vehicle.customerId !== quote.customerId || quote.vehicle.organizationId !== orgId ||
      (!quote.vehicle.placas?.trim() && !(quote.sinPlacasMotivo && quote.identificacionSinPlacas)) ||
      (quote.vehicle.kilometrajeActual === null && !quote.odometroMotivo)) {
      throw new UserError("Completa nombre, teléfono, placas y kilometraje antes de emitir el PDF con folio");
    }
    if (!quote.items.length) throw new UserError("La cotización necesita líneas");
    const year = new Date().getUTCFullYear();
    const counter = await tx.workshopFolioCounter.upsert({
      where: { organizationId_year_kind: { organizationId: orgId, year, kind: "QUOTE" } },
      create: { organizationId: orgId, year, kind: "QUOTE", lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    const folio = `TW-${year}-${String(counter.lastNumber).padStart(4, "0")}`;
    // Al emitir por primera vez, otra captura ya pudo completar el mismo auto.
    const withPlates=!!quote.vehicle.placas?.trim();
    const withReading=quote.vehicle.kilometrajeActual !== null;
    await tx.workshopQuote.update({ where: { id: quote.id }, data: { folio,
      ...(withPlates ? {sinPlacasMotivo:null,identificacionSinPlacas:null} : {}),
      ...(withReading ? {odometroMotivo:null} : {}),
      ...(withPlates && withReading ? {excepcionPorId:null} : {}),
    } });
    return { id: quote.id, folio, created: true };
  });
  if (result.created) await logAudit({ organizationId: orgId, userId, action: "workshop.quote.issue", resource: "WorkshopQuote", resourceId: quoteId, metadata: { folio: result.folio } });
  revalidatePath("/portal/workshop");
  return { id: result.id, folio: result.folio, pdfUrl: `/api/workshop/quotes/${quoteId}/pdf` };
}

export async function markWorkshopQuoteSent(quoteId: string) {
  const { orgId, userId } = await requireWorkshopOwner();
  const updated = await prisma.workshopQuote.updateMany({ where: { id: quoteId, organizationId: orgId, estado: "BORRADOR", folio: { not: null } }, data: { estado: "ENVIADA", enviadaEn: new Date() } });
  if (!updated.count) throw new UserError("Emite primero el PDF o revisa el estado de la cotización");
  await logAudit({ organizationId: orgId, userId, action: "workshop.quote.sent", resource: "WorkshopQuote", resourceId: quoteId });
  await taskForSentQuote(orgId, quoteId);
  revalidatePath("/portal/workshop");
}

export async function approveWorkshopQuote(quoteId: string, evidence: unknown) {
  const { orgId, userId } = await requireWorkshopOwner();
  const medium = approval.safeParse(evidence);
  if (!medium.success) throw new UserError("Elige el medio y completa la evidencia de autorización.");
  const quote = await prisma.workshopQuote.findFirst({ where: { id: quoteId, organizationId: orgId }, select: { enviadaEn: true, vigenciaDias: true, estado: true, aprobacionDetalle:true, updatedAt:true } });
  if (!quote || !(quote.estado === "ENVIADA" || (quote.estado === "APROBADA" && !quote.aprobacionDetalle)) || !quote.enviadaEn) throw new UserError("Solo se puede aprobar una cotización enviada");
  if (quote.enviadaEn.getTime() + quote.vigenciaDias * 86_400_000 < Date.now()) {
    await prisma.workshopQuote.updateMany({ where: { id: quoteId, organizationId: orgId, estado: "ENVIADA" }, data: { estado: "VENCIDA" } });
    throw new UserError("La cotización venció; crea una nueva con precios actualizados");
  }
  const updated = await prisma.workshopQuote.updateMany({ where: { id: quoteId, organizationId: orgId, estado: quote.estado, updatedAt:quote.updatedAt }, data: { estado: "APROBADA", aprobacionDetalle:medium.data,...(quote.estado === "ENVIADA" ? {aprobadaEn: new Date(), aprobadaVia: medium.data.via} : {}) } });
  if (!updated.count) throw new UserError("Solo se puede aprobar una cotización enviada");
  await logAudit({ organizationId: orgId, userId, action: "workshop.quote.approved", resource: "WorkshopQuote", resourceId: quoteId, metadata: { via: medium.data.via } });
  await closeQuoteTask(orgId, quoteId);
  revalidatePath("/portal/workshop");
}

/** Bloquea la cotización para que dos solicitudes no creen órdenes duplicadas. */
export async function convertWorkshopQuote(quoteId: string) {
  const { orgId, userId } = await requireWorkshopOwner();
  const result = await prisma.$transaction(tx => convertApprovedQuote(tx, orgId, quoteId));
  await logAudit({ organizationId: orgId, userId, action: "workshop.quote.convert", resource: "WorkshopWorkOrder", resourceId: result.id, metadata: { quoteId, folio: result.folio } });
  revalidatePath("/portal/workshop");
  return result;
}

async function convertApprovedQuote(tx: Prisma.TransactionClient, orgId:string, quoteId:string) {
    await tx.$queryRaw`SELECT id FROM "WorkshopQuote" WHERE id = ${quoteId} AND "organizationId" = ${orgId} FOR UPDATE`;
    const quote = await tx.workshopQuote.findFirst({ where: { id: quoteId, organizationId: orgId }, include: { vehicle: true, items: true } });
    if (!quote || quote.estado !== "APROBADA" || !quote.aprobadaEn || !quote.aprobadaVia) throw new UserError("Solo una cotización aprobada se puede convertir");
    if (!approval.safeParse(quote.aprobacionDetalle).success)
      throw new UserError("Elige el medio y completa la evidencia de autorización.");
    if (!quote.enviadaEn || quote.enviadaEn.getTime() + quote.vigenciaDias * 86_400_000 < Date.now()) throw new UserError("La cotización venció; crea una nueva con precios actualizados");
    if (!quote.folio || (!quote.vehicle.placas && !(quote.sinPlacasMotivo && quote.identificacionSinPlacas)) || (quote.vehicle.kilometrajeActual === null && !quote.odometroMotivo)) throw new UserError("Faltan datos obligatorios del vehículo");
    const year = new Date().getUTCFullYear();
    const counter = await tx.workshopFolioCounter.upsert({
      where: { organizationId_year_kind: { organizationId: orgId, year, kind: "ORDER" } },
      create: { organizationId: orgId, year, kind: "ORDER", lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    const folio = `WO-${year}-${String(counter.lastNumber).padStart(4, "0")}`;
    const order = await tx.workshopWorkOrder.create({
      data: {
        organizationId: orgId,
        folio,
        quoteId: quote.id,
        customerId: quote.customerId,
        vehicleId: quote.vehicleId,
        kilometrajeIngreso: quote.vehicle.kilometrajeActual,
        odometroIlegible: quote.vehicle.kilometrajeActual === null,
        motivoOdometro: quote.vehicle.kilometrajeActual === null ? quote.odometroMotivo : null,
        saldo: quote.total,
        garantiaDias: quote.garantiaDias,
        garantiaKm: quote.garantiaKm,
        items: { create: quote.items.map((item) => ({
          organizationId: orgId,
          partId: item.partId,
          tipo: item.tipo,
          claveProdServ: item.claveProdServ, claveUnidad: item.claveUnidad, objetoImp: item.objetoImp,
          concepto: item.concepto,
          detalle: item.detalle,
          cantidad: item.cantidad,
          unidad: item.unidad,
          precioUnitarioNeto: item.precioUnitarioNeto,
          costoUnitarioNeto: item.costoUnitarioNeto,
          importeNeto: item.importeNeto,
          ivaImporte: item.ivaImporte,
          importeConIva: item.importeConIva,
          autorizadaEn: quote.aprobadaEn,
          autorizadaVia: quote.aprobadaVia,
        })) },
      },
      select: { id: true, folio: true },
    });
    await tx.workshopQuote.update({ where: { id: quote.id }, data: { estado: "CONVERTIDA" } });
    return order;
}

const partInput = z.object({
    claveProdServ: z.string().regex(/^\d{8}$/).optional(),
    claveUnidad: z.string().regex(/^[A-Z0-9]{2,3}$/).optional(),
    objetoImp: z.enum(["01","02","03","04"]).optional(),
  sku: z.string().trim().min(1).max(60),
  nombre: z.string().transform(normalizeLine).pipe(z.string().min(2).max(160)),
  unidad: z.string().trim().min(1).max(24),
  costoNeto: z.string(),
  precioVentaNeto: z.string(),
  stockMinimo: z.string(),
});

export async function createWorkshopPart(input: z.input<typeof partInput>) {
  const { orgId, userId } = await requireWorkshopOwner();
  const parsed = partInput.safeParse(input);
  if (!parsed.success) throw new UserError("Revisa los datos de la refacción");
  const d = parsed.data;
  let cost: Prisma.Decimal, price: Prisma.Decimal, min: Prisma.Decimal;
  try {
    cost = new Prisma.Decimal(d.costoNeto);
    price = new Prisma.Decimal(d.precioVentaNeto);
    min = new Prisma.Decimal(d.stockMinimo);
    if (cost.lt(0) || price.lt(0) || min.lt(0) || cost.decimalPlaces() > 2 || price.decimalPlaces() > 2 || min.decimalPlaces() > 3) throw new Error();
  } catch { throw new UserError("Costo, precio o mínimo inválido"); }
  let part: { id: string };
  try {
    part = await prisma.workshopPart.create({ data: { organizationId: orgId, claveProdServ: d.claveProdServ, claveUnidad: d.claveUnidad, objetoImp: d.objetoImp, sku: d.sku.toUpperCase(), nombre: d.nombre, unidad: d.unidad, costoNeto: cost, precioVentaNeto: price, stockMinimo: min }, select: { id: true } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing=await prisma.workshopPart.findFirst({where:{organizationId:orgId,sku:d.sku.toUpperCase()},select:{id:true}});
      if (existing) return {id:existing.id,duplicate:true};
      throw new UserError("Ya existe una refacción con ese SKU");
    }
    throw error;
  }
  await logAudit({ organizationId: orgId, userId, action: "workshop.part.create", resource: "WorkshopPart", resourceId: part.id });
  revalidatePath("/portal/workshop");
  return part;
}

function checkScope(scope: string | undefined, orgId: string, userId: string) {
  if (scope !== undefined && scope !== JSON.stringify([orgId, userId])) throw new UserError("La sesión cambió. Recarga antes de continuar.");
}

export async function recoverPurchase(scope: string, key: string) {
  const { orgId, userId } = await requireWorkshopOwner();
  checkScope(scope, orgId, userId);
  const row = await prisma.workshopPurchase.findFirst({ where: { organizationId: orgId, creadoPorId: userId, requestKey: z.string().uuid().parse(key) },
    select: { id: true, proveedor: true, folioProveedor: true, total: true } });
  return row && { id: row.id, label: [row.proveedor, row.folioProveedor, "$" + row.total.toFixed(2)].filter(Boolean).join(" · ") };
}

const purchaseInput = z.object({
  scope: z.string().optional(),
  confirmReference: z.boolean().optional(),
  requestKey: z.string().uuid(),
  proveedor: z.string().trim().min(2).max(160),
  folioProveedor: z.string().trim().max(80).optional(),
  workOrderId: z.string().optional(),
  paid: z.boolean(),
  method: z.enum(["EFECTIVO", "TRANSFERENCIA", "TARJETA"]).optional(),
  lines: z.array(z.object({ partId: z.string().min(1), cantidad: z.string(), costoUnitarioNeto: z.string() })).min(1).max(100),
});

function purchaseTotals(lines: z.infer<typeof purchaseInput>["lines"]) {
  try {
    return calculateNetLines(lines.map(line => ({ cantidad: line.cantidad, precioUnitarioNeto: line.costoUnitarioNeto })));
  } catch { throw new UserError("Revisa los datos de la compra"); }
}

export async function previewWorkshopPurchase(scope:string, lines:z.input<typeof purchaseInput>["lines"]) {
  const {orgId,userId}=await requireWorkshopOwner();
  checkScope(scope, orgId, userId);
  const parsed = purchaseInput.shape.lines.safeParse(lines);
  if (!parsed.success) throw new UserError("Revisa los datos de la compra");
  const {subtotalNeto,iva,total}=purchaseTotals(parsed.data);
  return {subtotal:subtotalNeto.toFixed(2),iva:iva.toFixed(2),total:total.toFixed(2)};
}

export async function createWorkshopPurchase(input: z.input<typeof purchaseInput>) {
  const { orgId, userId } = await requireWorkshopOwner();
  const parsed = purchaseInput.safeParse(input);
  if (!parsed.success) throw new UserError("Revisa los datos de la compra");
  const d = parsed.data;
  if (d.paid && !d.method) throw new UserError("Selecciona el método de pago");
  checkScope(d.scope, orgId, userId);
  const requestHash = createHash("sha256").update(JSON.stringify({ ...d, scope: undefined, confirmReference: undefined })).digest("hex");
  const lookup = async (db: Prisma.TransactionClient) => {
    const prior = await db.workshopPurchase.findUnique({ where: { organizationId_requestKey: { organizationId: orgId, requestKey: d.requestKey } } });
    if (!prior) return null;
    if (prior.creadoPorId !== userId)
      throw new UserError("Este intento ya guardó otra compra. Revisa el resultado antes de iniciar una nueva.");
    return { id: prior.id, warning: false, conflict:prior.requestHash !== requestHash, label:[prior.proveedor,prior.folioProveedor,"$"+prior.total.toFixed(2)].filter(Boolean).join(" · ") };
  };
  const already = await lookup(prisma);
  if (already) return already;
  const totals = purchaseTotals(d.lines);
  const partIds = [...new Set(d.lines.map((line) => line.partId))];
  const parts = await prisma.workshopPart.findMany({ where: { organizationId: orgId, id: { in: partIds } }, select: { id: true } });
  if (parts.length !== partIds.length) throw new UserError("Una refacción no pertenece a tu organización");
  if (d.workOrderId) {
    const order = await prisma.workshopWorkOrder.findFirst({ where: { id: d.workOrderId, organizationId: orgId }, select: { id: true, estado: true } });
    if (!order || ["ENTREGADA", "CANCELADA"].includes(order.estado)) throw new UserError("Orden no disponible para esta compra");
  }
  let purchase;
  try {
    purchase = await prisma.$transaction(async (tx) => {
      if (d.folioProveedor && !d.confirmReference) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${JSON.stringify([orgId,d.proveedor.toLowerCase(),d.folioProveedor.toLowerCase()])}))`;
        const replay = await lookup(tx);
        if (replay) return { ...replay, replay: true };
        if (await tx.workshopPurchase.findFirst({ where: { organizationId: orgId,
          proveedor: { equals: d.proveedor, mode: "insensitive" }, folioProveedor: { equals: d.folioProveedor, mode: "insensitive" } }, select: { id: true } }))
          return { id: "", warning: true, replay: false };
      }
      const created = await tx.workshopPurchase.create({
        data: {
          organizationId: orgId, requestHash, creadoPorId: userId, requestKey: d.requestKey, proveedor: d.proveedor, fecha: new Date(), folioProveedor: d.folioProveedor || null,
          workOrderId: d.workOrderId || null, subtotalNeto: totals.subtotalNeto, iva: totals.iva, total: totals.total,
          lines: { create: d.lines.map((line, index) => ({ organizationId: orgId, partId: line.partId, cantidad: line.cantidad, costoUnitarioNeto: line.costoUnitarioNeto, importeNeto: totals.lines[index].importeNeto })) },
        }, select: { id: true },
      });
      for (const line of d.lines) {
        await tx.workshopInventoryMovement.create({ data: { organizationId: orgId, partId: line.partId, tipo: "ENTRADA_COMPRA", cantidad: line.cantidad, costoUnitarioNeto: line.costoUnitarioNeto, purchaseId: created.id } });
        // El costo de la refacción es el de la última compra; cotizaciones y órdenes previas guardan el suyo.
        if (new Prisma.Decimal(line.costoUnitarioNeto).gt(0)) await tx.workshopPart.updateMany({ where: { id: line.partId, organizationId: orgId }, data: { costoNeto: line.costoUnitarioNeto } });
      }
      if (d.paid && d.method) await tx.workshopCashMovement.create({ data: { organizationId: orgId, tipo: "EGRESO", concepto: `Compra: ${d.proveedor}`, monto: totals.total, metodo: d.method, purchaseId: created.id, fecha: new Date(), registradoPorId: userId } });
      return { ...created, warning: false, replay: false };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const duplicate = await lookup(prisma);
      if (duplicate) return duplicate;
    }
    throw error;
  }
  if (purchase.warning || purchase.replay) return purchase;
  await logAudit({ organizationId: orgId, userId, action: "workshop.purchase.create", resource: "WorkshopPurchase", resourceId: purchase.id });
  revalidatePath("/portal/workshop");
  return purchase;
}

/** Autos que ya han venido, para no capturarlos dos veces al recibirlos. */
export async function searchWorkshopVehicles(query: string) {
  const { orgId } = await requireWorkshopOwner();
  const term = z.string().trim().min(2).max(80).parse(query);
  const digits = phoneKey(term), text = { contains: term, mode: "insensitive" as const }, plates = { contains: term.replace(/[\s-]+/g, ""), mode: "insensitive" as const };
  const rows = await prisma.workshopVehicle.findMany({
    where: { organizationId: orgId, OR: [{ placas: text }, { placas: plates }, { vin: text }, { identificacionAlterna: text }, { marca: text }, { modelo: text }, { customer: { name: text } }, { customer: { phone: { contains: term } } }, ...(digits ? [{ customer: { phoneKey: digits } }] : [])] },
    select: { id: true, marca: true, modelo: true, anio: true, placas: true, vin: true, identificacionAlterna: true, customer: { select: { name: true, phone: true } }, orders: { where: { estado: { notIn: ["ENTREGADA", "CANCELADA"] } }, select: { id: true }, take: 1 } },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 10,
  });
  return rows.map((row) => ({ id: row.id, ...boardCar(row, row.customer, true), orderId: row.orders[0]?.id ?? null }));
}

export async function searchWorkshopParts(query: string, page: number) {
  const { orgId } = await requireWorkshopOwner();
  const term = z.string().trim().max(100).parse(query);
  const skip = z.number().int().min(1).max(1000000).parse(page) - 1;
  const rows = await prisma.workshopPart.findMany({
    where: { organizationId: orgId, ...(term ? { OR: [
      { sku: { contains: term, mode: "insensitive" } },
      { nombre: { contains: term, mode: "insensitive" } },
    ] } : {}) },
    select: { id:true, sku:true, nombre:true, unidad:true, costoNeto:true, precioVentaNeto:true },
    orderBy: [{nombre:"asc"},{id:"asc"}], skip: skip * 20, take: 21,
  });
  return rows.map(row => ({...row,costoNeto:row.costoNeto.toFixed(2),precioVentaNeto:row.precioVentaNeto.toFixed(2)}));
}

export async function getWorkshopPartStock(partId: string) {
  const { orgId } = await requireWorkshopOwner();
  const part = await prisma.workshopPart.findFirst({ where: { id: partId, organizationId: orgId }, select: { id: true } });
  if (!part) throw new UserError("Refacción no encontrada");
  return workshopStock(prisma, orgId, partId).then((value) => value.toString());
}

async function requireWorkshopOperator() {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId || !["OWNER", "ADMIN", "SUPER_ADMIN", "AGENT"].includes(session.user.role)) throw new UserError("No autorizado");
  await assertModuleEnabled(orgId, "WORKSHOP");
  return { orgId, userId: session.user.id, assignment: session.user.role === "AGENT" ? { mecanicoAsignadoId:session.user.id } : {} };
}

const receptionInput = z.object({
  version: z.string().datetime(),
  kilometrajeIngreso: z.number().int().min(0).max(10_000_000).nullable(),
  unreadable: z.boolean().default(false), reason: z.string().trim().max(500).default(""),
  noDamage: z.boolean().default(false),
  nivelCombustible: z.string().trim().min(1).max(60),
  fallaReportada: z.string().trim().max(2000),
  diagnostico: z.string().trim().max(2000).optional(),
  danosPrevios: z.string().trim().max(2000),
  testigos: z.string().trim().max(2000),
  pertenencias: z.string().trim().max(2000),
});

export async function saveWorkshopReception(orderId: string, input: z.input<typeof receptionInput>) {
  const { orgId, userId, assignment } = await requireWorkshopOperator();
  const parsed = receptionInput.safeParse(input);
  if (!parsed.success || (parsed.data.unreadable ? parsed.data.kilometrajeIngreso !== null || parsed.data.reason.length < 3 :
      parsed.data.kilometrajeIngreso === null)) throw new UserError("Indica el combustible y el kilometraje o el motivo de lectura imposible.");
  const d = parsed.data;
  const where = { ...assignment, id: orderId, organizationId: orgId, estado: { in: ["RECEPCION", "DIAGNOSTICO"] as WorkshopOrderStatus[] } };
  const version = new Date(d.version);
  const updatedAt = new Date(Math.max(Date.now(), version.getTime() + 1));
  const updated = await prisma.workshopWorkOrder.updateMany({
    where: { ...where, updatedAt: version },
    data: { updatedAt, odometroIlegible:d.unreadable, motivoOdometro:d.unreadable ? d.reason : null, kilometrajeIngreso: d.kilometrajeIngreso, nivelCombustible: d.nivelCombustible, fallaReportada: d.fallaReportada, diagnostico: d.diagnostico || null, checklistRecepcion: { sinDanos:d.noDamage ? "yes" : "", danosPrevios: d.noDamage ? "" : d.danosPrevios, testigos: d.testigos, pertenencias: d.pertenencias } },
  });
  if (!updated.count) {
    const current = await prisma.workshopWorkOrder.findFirst({ where, select: { updatedAt:true, kilometrajeIngreso:true, odometroIlegible:true,motivoOdometro:true,nivelCombustible:true,
      fallaReportada:true, diagnostico:true, checklistRecepcion:true } });
    if (!current) throw new UserError("Orden no disponible para recepción");
    const list = (current.checklistRecepcion ?? {}) as Record<string,string>;
    return { conflict: true as const, version: current.updatedAt.toISOString(), fields: {
      kilometrajeIngreso: String(current.kilometrajeIngreso ?? ""), unreadable: current.odometroIlegible ? "yes" : "", reason:current.motivoOdometro ?? "", noDamage:list.sinDanos ?? "", nivelCombustible: current.nivelCombustible ?? "",
      fallaReportada: current.fallaReportada ?? "", diagnostico: current.diagnostico ?? "",
      danosPrevios: list.danosPrevios ?? "", testigos: list.testigos ?? "", pertenencias: list.pertenencias ?? "",
    }};
  }
  await logAudit({ organizationId: orgId, userId, action: "workshop.order.reception", resource: "WorkshopWorkOrder", resourceId: orderId });
  revalidatePath("/portal/workshop");
  return { conflict: false as const, version: updatedAt.toISOString() };
}

const workshopAdvanceState = z.enum(["DIAGNOSTICO", "EN_REPARACION", "LISTA_PARA_ENTREGA"]);
type WorkshopAdvanceState = z.infer<typeof workshopAdvanceState>;

const workshopPreviousState: Record<WorkshopAdvanceState, WorkshopOrderStatus> = {
  DIAGNOSTICO: "RECEPCION",
  EN_REPARACION: "DIAGNOSTICO",
  LISTA_PARA_ENTREGA: "EN_REPARACION",
};

export async function advanceWorkshopOrder(orderId: string, requestedState: WorkshopAdvanceState, version?: string) {
  const { orgId, userId, assignment } = await requireWorkshopOperator();
  const parsed = workshopAdvanceState.safeParse(requestedState);
  if (!parsed.success) throw new UserError("Transición de estado no permitida");
  const next = parsed.data;
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "WorkshopWorkOrder" WHERE id = ${orderId} AND "organizationId" = ${orgId} FOR UPDATE`;
    const order = await tx.workshopWorkOrder.findFirst({ where: { ...assignment, id: orderId, organizationId: orgId }, include: { vehicle: true, items: true, quote:{select:{identificacionSinPlacas:true}} } });
    if (!order) throw new UserError("Orden no encontrada");
    if (order.estado !== workshopPreviousState[next]) throw new UserError("Transición de estado no permitida");
    if (next !== "LISTA_PARA_ENTREGA" && order.updatedAt.toISOString() !== version)
      throw new UserError("La orden cambió. Revisa la recepción y el diagnóstico antes de avanzar.");
    if (next === "DIAGNOSTICO") {
      const photos = await tx.workshopPhoto.count({ where: { organizationId: orgId, workOrderId: orderId, phase: "RECEPCION" } });
      const list = (order.checklistRecepcion ?? {}) as Record<string,string>;
      if (!order.nivelCombustible?.trim() || !completeChecklist(list) ||
        (order.kilometrajeIngreso === null && !(order.odometroIlegible && order.motivoOdometro?.trim())) ||
        (!order.vehicle.placas && !order.quote.identificacionSinPlacas))
        throw new UserError("Completa combustible, kilometraje o motivo, daños y objetos de valor. Sube fotos de recepción.");
      if (!photos) throw new UserError("Solo falta la foto de recepción. Súbela en «Subir foto · recepción» y vuelve a intentar.");
    }
    if (next === "EN_REPARACION") {
      if (!order.diagnostico?.trim()) throw new UserError("Registra el diagnóstico antes de iniciar el trabajo");
      const partIds = [...new Set(order.items.filter((item) => item.tipo === "REFACCION").map((item) => item.partId))];
      if (partIds.some((id) => !id)) throw new UserError("Vincula todas las refacciones al inventario");
      const sortedIds = partIds.filter((id): id is string => !!id).sort();
      for (const partId of sortedIds) await tx.$queryRaw`SELECT id FROM "WorkshopPart" WHERE id = ${partId} AND "organizationId" = ${orgId} FOR UPDATE`;
      const parts = await tx.workshopPart.findMany({ where: { organizationId: orgId, id: { in: sortedIds } }, select: { id: true, nombre: true, costoNeto: true } });
      if (parts.length !== sortedIds.length) throw new UserError("Una refacción no pertenece a tu organización");
      for (const part of parts) {
        const needed = order.items.filter((item) => item.partId === part.id).reduce((sum, item) => sum.plus(item.cantidad), new Prisma.Decimal(0));
        if ((await workshopStock(tx, orgId, part.id)).lt(needed)) throw new UserError(`No hay existencias suficientes de ${part.nombre}; registra primero una compra`);
      }
      for (const item of order.items.filter((line) => line.tipo === "REFACCION" && line.partId)) {
        const part = parts.find((p) => p.id === item.partId)!;
        await tx.workshopInventoryMovement.create({ data: { organizationId: orgId, partId: part.id, workOrderId: orderId, tipo: "SALIDA_ORDEN", cantidad: item.cantidad, costoUnitarioNeto: item.costoUnitarioNeto ?? part.costoNeto } });
      }
    }
    if (next === "LISTA_PARA_ENTREGA") {
      const photos = await tx.workshopPhoto.count({ where: { organizationId: orgId, workOrderId: orderId, phase: "PROCESO" } });
      if (!photos) throw new UserError("Sube al menos una foto del trabajo realizado");
    }
    await tx.workshopWorkOrder.update({ where: { id: orderId }, data: { estado: next, ...(next === "LISTA_PARA_ENTREGA" ? { listaEn: new Date() } : {}) } });
    return next;
  });
  await logAudit({ organizationId: orgId, userId, action: "workshop.order.advance", resource: "WorkshopWorkOrder", resourceId: orderId, metadata: { estado: result } });
  await syncOrderTasks(orgId, orderId);
  revalidatePath("/portal/workshop");
}

const extraLineInput = z.object({
    claveProdServ: z.string().regex(/^\d{8}$/).optional(),
    claveUnidad: z.string().regex(/^[A-Z0-9]{2,3}$/).optional(),
    objetoImp: z.enum(["01","02","03","04"]).optional(),
  requestKey: z.string().uuid(),
  tipo: z.enum(["REFACCION", "MANO_DE_OBRA", "SERVICIO"]),
  partId: z.string().optional(),
  concepto: z.string().trim().min(2).max(160),
  detalle: z.string().trim().max(1000).optional(),
  cantidad: z.string(),
  unidad: z.string().trim().min(1).max(24),
  precioUnitarioNeto: z.string(),
  costoUnitarioNeto: z.string().optional(),
  autorizadaVia: z.string().trim().min(2).max(80),
});

/** Registra la autorización del cliente antes de agregar trabajo o consumir una refacción. */
export async function addWorkshopAuthorizedLine(orderId: string, input: z.input<typeof extraLineInput>) {
  const { orgId, userId } = await requireWorkshopOwner();
  const parsed = extraLineInput.safeParse(input);
  if (!parsed.success) throw new UserError("Revisa la línea adicional y cómo la autorizó el cliente");
  const d = parsed.data;
  if (d.tipo === "REFACCION" && !d.partId) throw new UserError("Selecciona una refacción del inventario para cada línea de refacción");
  const checkExisting = async () => {
    const existing = await prisma.workshopOrderItem.findUnique({ where: { organizationId_requestKey: { organizationId: orgId, requestKey: d.requestKey } }, select: { id: true, workOrderId: true, tipo: true, partId: true, concepto: true, cantidad: true, precioUnitarioNeto: true, costoUnitarioNeto: true, autorizadaVia: true } });
    if (!existing) return null;
    if (existing.workOrderId !== orderId || existing.tipo !== d.tipo || (existing.partId ?? null) !== (d.tipo === "REFACCION" ? d.partId : null) || existing.concepto !== d.concepto || !existing.cantidad.eq(d.cantidad) || !existing.precioUnitarioNeto.eq(d.precioUnitarioNeto) || (existing.costoUnitarioNeto === null ? !!d.costoUnitarioNeto : !d.costoUnitarioNeto || !existing.costoUnitarioNeto.eq(d.costoUnitarioNeto)) || existing.autorizadaVia !== d.autorizadaVia) throw new UserError("La clave de solicitud ya se usó con otra línea");
    return { id: existing.id, created: false };
  };
  const previous = await checkExisting();
  if (previous) return previous;
  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "WorkshopWorkOrder" WHERE id = ${orderId} AND "organizationId" = ${orgId} FOR UPDATE`;
      const order = await tx.workshopWorkOrder.findFirst({ where: { id: orderId, organizationId: orgId }, select: { id: true, estado: true, quote: { select: { incluyeIva: true } } } });
      if (!order || !["DIAGNOSTICO", "EN_REPARACION"].includes(order.estado)) throw new UserError("La orden no admite trabajo adicional en este estado");
      let line;
      try { line = calculateNetLines([{ cantidad: d.cantidad, precioUnitarioNeto: d.precioUnitarioNeto, costoUnitarioNeto: d.costoUnitarioNeto || null }], order.quote.incluyeIva).lines[0]; }
      catch { throw new UserError("Revisa cantidades, costos y precios netos"); }
      let inventoryCost: Prisma.Decimal | null = null;
      if (d.tipo === "REFACCION" && d.partId) {
        await tx.$queryRaw`SELECT id FROM "WorkshopPart" WHERE id = ${d.partId} AND "organizationId" = ${orgId} FOR UPDATE`;
        const part = await tx.workshopPart.findFirst({ where: { id: d.partId, organizationId: orgId }, select: { id: true, costoNeto: true } });
        if (!part) throw new UserError("Una refacción no pertenece a tu organización");
        inventoryCost = part.costoNeto;
        if (order.estado === "EN_REPARACION" && (await workshopStock(tx, orgId, part.id)).lt(d.cantidad)) throw new UserError("No hay existencias suficientes; registra primero una compra");
      }
      const item = await tx.workshopOrderItem.create({ data: {
        organizationId: orgId, workOrderId: orderId, requestKey: d.requestKey, claveProdServ: d.claveProdServ, claveUnidad: d.claveUnidad, objetoImp: d.objetoImp, tipo: d.tipo, partId: d.tipo === "REFACCION" ? d.partId : null,
        concepto: d.concepto, detalle: d.detalle || null, cantidad: d.cantidad, unidad: d.unidad,
        precioUnitarioNeto: d.precioUnitarioNeto, costoUnitarioNeto: d.costoUnitarioNeto || null,
        importeNeto: line.importeNeto, ivaImporte: line.ivaImporte, importeConIva: line.importeConIva,
        autorizadaEn: new Date(), autorizadaVia: d.autorizadaVia,
      }, select: { id: true } });
      if (d.tipo === "REFACCION" && d.partId && order.estado === "EN_REPARACION") {
        await tx.workshopInventoryMovement.create({ data: { organizationId: orgId, partId: d.partId, workOrderId: orderId, tipo: "SALIDA_ORDEN", cantidad: d.cantidad, costoUnitarioNeto: d.costoUnitarioNeto || inventoryCost! } });
      }
      await tx.workshopWorkOrder.update({ where: { id: orderId }, data: { saldo: { increment: line.importeConIva } } });
      return { id: item.id, created: true };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const duplicate = await checkExisting();
      if (duplicate) return duplicate;
    }
    throw error;
  }
  await logAudit({ organizationId: orgId, userId, action: "workshop.order.line.authorized", resource: "WorkshopOrderItem", resourceId: result.id, metadata: { orderId, via: d.autorizadaVia } });
  await syncOrderTasks(orgId, orderId);
  revalidatePath("/portal/workshop");
  return result;
}

export async function recoverWorkshopPayment(scope: string, key: string, quoteId: string) {
  const { orgId, userId } = await requireWorkshopOwner();
  checkScope(scope, orgId, userId);
  const row = await prisma.workshopCashMovement.findFirst({
    where: { organizationId: orgId, registradoPorId: userId, tipo: "INGRESO", requestKey: z.string().uuid().parse(key),
      workOrder: { organizationId: orgId, quoteId: z.string().min(1).parse(quoteId) } },
    select: { id: true, monto: true },
  });
  return row && { id: row.id, label: "$" + row.monto.toFixed(2) + " MXN" };
}

const paymentInput = z.object({ scope: z.string().optional(), expectedBalance: z.string().regex(/^\d+(?:\.\d{1,2})?$/).optional(), requestKey: z.string().uuid(), monto: z.string(), metodo: z.enum(["EFECTIVO", "TRANSFERENCIA", "TARJETA"]) });

export async function recordWorkshopOrderPayment(orderId: string, input: z.input<typeof paymentInput>) {
  const { orgId, userId } = await requireWorkshopOwner();
  const parsed = paymentInput.safeParse(input);
  if (!parsed.success) throw new UserError("Revisa el pago");
  const d = parsed.data;
  checkScope(d.scope, orgId, userId);
  const amount = paymentAmount(d.monto);
  const result = await prisma.$transaction(tx => postOrderPayment(tx, orgId, userId, orderId, amount, d));
  await logAudit({ organizationId: orgId, userId, action: "workshop.order.payment", resource: "WorkshopCashMovement", resourceId: result.id, metadata: { orderId, monto: amount.toFixed(2) } });
  await syncOrderTasks(orgId, orderId);
  revalidatePath("/portal/workshop");
  return result;
}

function paymentAmount(raw: string) {
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(raw)) throw new UserError("Monto de pago inválido");
  const value = new Prisma.Decimal(raw);
  if (!value.gt(0)) throw new UserError("Monto de pago inválido");
  return value;
}

function beforeRepair(state: WorkshopOrderStatus) {
  return ["RECEPCION", "DIAGNOSTICO", "ESPERA_AUTORIZACION"].includes(state);
}

async function lockPaymentOrder(tx: Prisma.TransactionClient, orgId:string, orderId:string) {
  await tx.$queryRaw`SELECT id FROM "WorkshopWorkOrder" WHERE id = ${orderId} AND "organizationId" = ${orgId} FOR UPDATE`;
}

async function postOrderPayment(tx: Prisma.TransactionClient, orgId:string, userId:string, orderId:string, amount:Prisma.Decimal, d:z.infer<typeof paymentInput>, notice?: {advance:boolean; createdAt:Date}) {
  await lockPaymentOrder(tx, orgId, orderId);
  const existing = await tx.workshopCashMovement.findUnique({where:{organizationId_requestKey:{organizationId:orgId,requestKey:d.requestKey}}});
  if (existing) {
    if (existing.registradoPorId !== userId || existing.workOrderId !== orderId || existing.tipo !== "INGRESO" || !existing.monto.eq(amount) || existing.metodo !== d.metodo) throw new UserError("Revisa el pago");
    return {id:existing.id};
  }
  const order = await tx.workshopWorkOrder.findFirst({where:{id:orderId,organizationId:orgId},select:{estado:true,saldo:true,creditoAutorizadoEn:true}});
  if (!order || order.estado === "CANCELADA" || (order.estado === "ENTREGADA" && !order.creditoAutorizadoEn)) throw new UserError("Orden no disponible para cobro");
  if (d.expectedBalance !== undefined && !order.saldo.eq(d.expectedBalance))
    throw new UserError("El saldo cambió. Revisa los pagos antes de registrar otro abono.");
  if (amount.gt(order.saldo)) throw new UserError("El pago supera el saldo pendiente");
  if (!notice && await tx.workshopPaymentNotice.count({where:{organizationId:orgId,orderId,reviewedAt:null}})) throw new UserError("Confirma primero el aviso del mecánico en el panel");
  const advance = notice?.advance ?? beforeRepair(order.estado);
  const cash = await tx.workshopCashMovement.create({data:{organizationId:orgId,requestKey:d.requestKey,tipo:"INGRESO",concepto:advance?"Anticipo de orden":"Pago de orden",monto:amount,metodo:d.metodo,workOrderId:orderId,registradoPorId:userId,fecha:notice?.createdAt},select:{id:true}});
  await tx.workshopWorkOrder.update({where:{id:orderId},data:{anticipo:{increment:amount},saldo:{decrement:amount}}});
  return cash;
}

export async function reportWorkshopPayment(orderId:string,input:z.input<typeof paymentInput>) {
  const {orgId,userId,assignment}=await requireWorkshopOperator();
  const d=paymentInput.parse(input);
  const amount=paymentAmount(d.monto);
  await prisma.$transaction(async tx=>{
    await lockPaymentOrder(tx,orgId,orderId);
    const order=await tx.workshopWorkOrder.findFirst({where:{id:orderId,organizationId:orgId,...assignment},select:{estado:true,saldo:true}});
    if (!order) throw new UserError("Orden no disponible para cobro");
    const prior=await tx.workshopPaymentNotice.findUnique({where:{organizationId_requestKey:{organizationId:orgId,requestKey:d.requestKey}}});
    if(prior && prior.orderId===orderId && prior.reportedById===userId && prior.amount.eq(amount) && prior.method===d.metodo) return;
    if(prior || ["CANCELADA","ENTREGADA"].includes(order.estado)) throw new UserError("Orden no disponible para cobro");
    const pending=await tx.workshopPaymentNotice.aggregate({where:{organizationId:orgId,orderId,reviewedAt:null},_sum:{amount:true}});
    if(amount.plus(pending._sum.amount ?? 0).gt(order.saldo)) throw new UserError("El pago supera el saldo pendiente");
    await tx.workshopPaymentNotice.create({data:{orderId,organizationId:orgId,reportedById:userId,requestKey:d.requestKey,method:d.metodo,amount,advance:beforeRepair(order.estado)}});
  });
  revalidatePath("/portal/workshop");
}

export async function reviewWorkshopPayment(noticeId:string, confirm:boolean, correction?:{version:string;reason:string;acknowledged?:string[]}) {
  const {orgId,userId,role}=await requireWorkshopOwner();
  if(typeof confirm!=="boolean") throw new UserError("Revisa el pago");
  let orderId = "";
  const warning = await prisma.$transaction(async tx=>{
    const where={id:noticeId,organizationId:orgId};
    const related=await tx.workshopPaymentNotice.findFirstOrThrow({where,select:{orderId:true}});
    orderId = related.orderId;
    await lockPaymentOrder(tx,orgId,orderId);
    const notice=await tx.workshopPaymentNotice.findFirstOrThrow({where});
    if(notice.reviewedAt) {
      if (notice.confirmed === confirm) return;
      if (!confirm || notice.confirmed !== false || !correction || notice.reviewedAt.toISOString() !== correction.version)
        throw new UserError("Revisa el pago");
      if (!["OWNER","ADMIN"].includes(role)) throw new UserError("No autorizado");
      const reason = correctionReason.safeParse(correction.reason);
      if (!reason.success) throw new UserError("Escribe el motivo de la corrección en al menos diez caracteres.");
      // Con la orden bloqueada: un cobro manual igual y posterior al aviso puede ser el mismo dinero.
      const manual=await tx.workshopCashMovement.findMany({where:{organizationId:orgId,workOrderId:notice.orderId,tipo:"INGRESO",
        monto:notice.amount,createdAt:{gt:notice.createdAt},
        OR:[{requestKey:null},{NOT:{requestKey:{startsWith:"workshop-notice:"}}}]},select:{id:true}});
      const seen=new Set(Array.isArray(correction.acknowledged) ? correction.acknowledged : []);
      if (manual.some(m=>!seen.has(m.id))) return {duplicates:manual.map(m=>m.id)};
      await tx.auditLog.create({data:{organizationId:orgId,userId,resource:"WorkshopPaymentNotice",resourceId:noticeId,
        action:"workshop.payment.correct",metadata:{previousConfirmed:false,previousAt:notice.reviewedAt.toISOString(),
          previousUserId:notice.reviewedById,reason:reason.data,orderId:notice.orderId,
          acknowledgedCashIds:manual.map(m=>m.id)}}});
    } else if (correction) throw new UserError("Revisa el pago");
    if(confirm) await postOrderPayment(tx,orgId,userId,notice.orderId,notice.amount,{requestKey:`workshop-notice:${notice.id}`,monto:notice.amount.toFixed(2),metodo:notice.method},notice);
    await tx.workshopPaymentNotice.update({where:{id:noticeId},data:{confirmed:confirm,reviewedAt:new Date(),reviewedById:userId}});
  });
  if (warning) return warning;
  await syncOrderTasks(orgId, orderId);
  revalidatePath("/portal/workshop");
}

export async function postponeWorkshopCollection(orderId:string) {
  const {orgId}=await requireWorkshopOwner();
  const now=Date.now(), day=86_400_000;
  await prisma.workshopWorkOrder.updateMany({where:{id:orderId,organizationId:orgId,estado:"LISTA_PARA_ENTREGA",saldo:{gt:0},listaEn:{lte:new Date(now-day)},OR:[{remindAfter:null},{remindAfter:{lte:new Date(now)}}]},data:{remindAfter:new Date(now+day)}});
  revalidatePath("/portal/workshop");
}

/** Conversion and settlement share one transaction. Replays of the same receipt return the original movement. */
export async function settleWorkshopQuote(quoteId:string, input:z.input<typeof paymentInput>, mode:"full"|"partial"="full") {
  const { orgId,userId } = await requireWorkshopOwner();
  const parsed = paymentInput.safeParse(input);
  if (!parsed.success || (mode !== "partial" && mode !== "full")) throw new UserError("Revisa el pago");
  const d = parsed.data;
  checkScope(d.scope, orgId, userId);
  const amount = paymentAmount(d.monto);
  const receipt = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "WorkshopQuote" WHERE id=${quoteId} AND "organizationId"=${orgId} FOR UPDATE`;
    const quote = await tx.workshopQuote.findFirst({where:{id:quoteId,organizationId:orgId},select:{estado:true,workOrder:{select:{id:true}}}});
    if(!quote || !["APROBADA","CONVERTIDA"].includes(quote.estado)) throw new UserError("Solo una cotización aprobada se puede convertir");
    const order = quote.workOrder ?? await convertApprovedQuote(tx,orgId,quoteId);
    await tx.$queryRaw`SELECT id FROM "WorkshopWorkOrder" WHERE id=${order.id} AND "organizationId"=${orgId} FOR UPDATE`;
    const existing = await tx.workshopCashMovement.findUnique({where:{organizationId_requestKey:{organizationId:orgId,requestKey:d.requestKey}}});
    if(existing && existing.registradoPorId===userId && existing.workOrderId===order.id && existing.tipo==="INGRESO" && existing.monto.eq(amount) && existing.metodo===d.metodo) return {id:existing.id};
    const current = await tx.workshopWorkOrder.findUniqueOrThrow({where:{id:order.id},select:{saldo:true}});
    if(mode !== "partial" && !amount.eq(current.saldo)) throw new UserError("Revisa el pago");
    return postOrderPayment(tx,orgId,userId,order.id,amount,d);
  });
  await logAudit({organizationId:orgId,userId,action:"workshop.quote.settle",resource:"WorkshopCashMovement",resourceId:receipt.id,metadata:{quoteId}});
  revalidatePath("/portal/workshop");
  return receipt;
}

export async function authorizeWorkshopCredit(orderId:string,note:string,version:string,reason?:string) {
  const {orgId,userId,role} = await requireWorkshopOwner();
  const terms = z.string().trim().min(10).max(1000).safeParse(note);
  if (!terms.success) throw new UserError("Registra el motivo y condiciones del crédito");
  await prisma.$transaction(async tx=>{
    await lockPaymentOrder(tx,orgId,orderId);
    const row = await tx.workshopWorkOrder.findFirst({where:{id:orderId,organizationId:orgId,estado:"LISTA_PARA_ENTREGA",saldo:{gt:0}}});
    if (!row) throw new UserError("No hay saldo pendiente en una orden lista para entrega");
    if (row.updatedAt.toISOString() !== version) throw new UserError("La orden cambió; recarga antes de continuar");
    const correction = row.creditoAutorizadoEn !== null;
    if (correction && !["OWNER","ADMIN"].includes(role)) throw new UserError("No autorizado");
    const why = correctionReason.safeParse(reason);
    if (correction && !why.success) throw new UserError("Escribe el motivo de la corrección en al menos diez caracteres.");
    await tx.workshopWorkOrder.update({where:{id:orderId},data:{creditoAutorizadoEn:new Date(),creditoAutorizadoNota:terms.data,
      updatedAt:new Date(Math.max(Date.now(),row.updatedAt.getTime()+1))}});
    await tx.auditLog.create({data:{organizationId:orgId,userId,action:correction?"workshop.order.credit.correct":"workshop.order.credit",
      resource:"WorkshopWorkOrder",resourceId:orderId,metadata:{previous:row.creditoAutorizadoNota,approvedAt:row.creditoAutorizadoEn?.toISOString()??null,
        terms:terms.data,reason:why.success ? why.data : null}}});
  });
  revalidatePath("/portal/workshop");
}

/** Solo registra la solicitud: el CFDI se emite fuera de Reymen en este MVP. */
export async function setWorkshopInvoiceRequested(orderId: string, requested: boolean) {
  const { orgId, userId } = await requireWorkshopOwner();
  if (typeof requested !== "boolean") throw new UserError("Indica si el cliente solicitó factura");
  const updated = await prisma.workshopWorkOrder.updateMany({
    where: { id: orderId, organizationId: orgId, estado: { notIn: ["ENTREGADA", "CANCELADA"] } },
    data: { facturaSolicitada: requested },
  });
  if (!updated.count) throw new UserError("Orden no disponible para registrar factura");
  await logAudit({ organizationId: orgId, userId, action: "workshop.order.invoice.request", resource: "WorkshopWorkOrder", resourceId: orderId, metadata: { requested } });
  revalidatePath("/portal/workshop");
}

const settingsInput = z.object({
  vigenciaDias: z.coerce.number().int().min(1).max(365),
  garantiaDias: z.coerce.number().int().min(0).max(3650),
  garantiaKm: z.coerce.number().int().min(0).max(100_000),
  telefono: z.string().trim().refine((v) => !v || phoneKey(v)?.length === 10).transform((v) => (v ? phoneKey(v) : null)).optional(),
  direccion: z.string().trim().max(160).transform((v) => normalizeLine(v) || null).optional(),
  avisosApagados: z.array(z.enum(BELL_KINDS)).max(BELL_KINDS.length).optional(),
  festivosAbiertos: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(100).transform((days) => [...new Set(days)].sort()).optional(),
  diasCerrados: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)))).max(100).transform((days) => [...new Set(days)].sort()).optional(),
});

export async function saveWorkshopSettings(input: z.input<typeof settingsInput>) {
  const { orgId, userId } = await requireWorkshopOwner();
  const parsed = settingsInput.safeParse(input);
  if (!parsed.success) throw new UserError("Revisa la vigencia, la garantía, el teléfono, la dirección y los días cerrados");
  // Una fecha marcada como abierta no se queda también en la lista de cerradas.
  const opened = parsed.data.festivosAbiertos;
  if (opened && parsed.data.diasCerrados) parsed.data.diasCerrados = parsed.data.diasCerrados.filter((day) => !opened.includes(day));
  await prisma.workshopSettings.upsert({
    where: { organizationId: orgId },
    create: { organizationId: orgId, ...parsed.data },
    update: parsed.data,
  });
  await logAudit({ organizationId: orgId, userId, action: "workshop.settings.update", resource: "WorkshopSettings", metadata: parsed.data });
  revalidatePath("/portal/workshop");
}

export async function setWorkshopNextService(vehicleId: string, rawKm: number | null, rawDate: string | null) {
  const { orgId, userId } = await requireWorkshopOwner();
  const parsedKm = rawKm === null ? { success: true as const, data: null } : z.number().int().min(0).max(10_000_000).safeParse(rawKm);
  if (!parsedKm.success) throw new UserError("Kilometraje de próximo servicio inválido");
  const km = parsedKm.data;
  const date = rawDate === null || rawDate === "" ? null : /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? new Date(`${rawDate}T00:00:00.000Z`) : null;
  if (rawDate && (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== rawDate)) throw new UserError("Fecha de próximo servicio inválida");
  const updated = await prisma.workshopVehicle.updateMany({ where: { id: vehicleId, organizationId: orgId }, data: { proximoServicioKm: km, proximoServicioFecha: date } });
  if (!updated.count) throw new UserError("Vehículo no encontrado en tu organización");
  await logAudit({ organizationId: orgId, userId, action: "workshop.vehicle.next_service", resource: "WorkshopVehicle", resourceId: vehicleId });
  revalidatePath("/portal/workshop");
}

const deliveryInput = z.object({
  version: z.string().datetime(), confirmed:z.literal(true), unchanged:z.boolean(),
  parts:z.enum(["NONE","RETURNED","KEPT"]), mileage:z.number().int().min(0).max(10000000).nullable(),
  unreadable:z.boolean(), reason:z.string().trim().max(500),
});

export async function deliverWorkshopOrder(orderId:string, input:z.input<typeof deliveryInput>) {
  const { orgId, userId, assignment } = await requireWorkshopOperator();
  const parsed = deliveryInput.safeParse(input);
  if (!parsed.success) throw new UserError("Confirma kilometraje y piezas antes de entregar.");
  const { mileage:kilometrajeEntrega, parts, version, unchanged, unreadable, reason } = parsed.data;
  const refaccionesEntregadas = parts === "NONE" ? null : parts === "RETURNED";
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "WorkshopWorkOrder" WHERE id = ${orderId} AND "organizationId" = ${orgId} FOR UPDATE`;
    const order = await tx.workshopWorkOrder.findFirst({ where: { ...assignment, id: orderId, organizationId: orgId }, select: { id: true, estado: true, saldo: true, creditoAutorizadoEn: true, creditoAutorizadoNota: true, vehicleId: true, updatedAt:true, kilometrajeIngreso: true } });
    if (!order || order.estado !== "LISTA_PARA_ENTREGA") throw new UserError("La orden no está lista para entregar");
    if (order.updatedAt.toISOString() !== version) throw new UserError("La orden cambió; recarga antes de continuar");
    if (unreadable ? kilometrajeEntrega !== null || reason.length < 3 || unchanged :
        kilometrajeEntrega === null || unchanged !== (order.kilometrajeIngreso === kilometrajeEntrega))
      throw new UserError("Confirma kilometraje y piezas antes de entregar.");
    if (kilometrajeEntrega !== null && order.kilometrajeIngreso !== null && kilometrajeEntrega < order.kilometrajeIngreso) throw new UserError("El kilometraje de entrega no puede ser menor al de ingreso");
    if (kilometrajeEntrega !== null && order.kilometrajeIngreso === null) {
      // Sin lectura al ingresar, el piso es la lectura actual del vehículo.
      await tx.$queryRaw`SELECT id FROM "WorkshopVehicle" WHERE id=${order.vehicleId} AND "organizationId"=${orgId} FOR UPDATE`;
      const vehicle = await tx.workshopVehicle.findFirst({ where: { id: order.vehicleId, organizationId: orgId }, select: { kilometrajeActual: true } });
      if (vehicle && vehicle.kilometrajeActual !== null && kilometrajeEntrega < vehicle.kilometrajeActual)
        throw new UserError("El kilometraje de entrega no puede ser menor al actual del vehículo.");
    }
    if (order.saldo.gt(0) && (!order.creditoAutorizadoEn || !order.creditoAutorizadoNota)) throw new UserError("Cobra el saldo o registra crédito explícito antes de entregar");
    const photos = await tx.workshopPhoto.count({ where: { organizationId: orgId, workOrderId: orderId, phase: "ENTREGA" } });
    if (!photos) throw new UserError("Sube al menos una foto de entrega");
    await tx.workshopWorkOrder.update({ where: { id: orderId }, data: { estado: "ENTREGADA", entregadaEn: new Date(), kilometrajeEntrega, refaccionesEntregadas, sinRefacciones:parts==="NONE", motivoOdometroEntrega:unreadable ? reason : null } });
    if (kilometrajeEntrega !== null) await tx.workshopVehicle.update({ where: { id: order.vehicleId }, data: { kilometrajeActual: kilometrajeEntrega } });
  });
  await logAudit({ organizationId: orgId, userId, action: "workshop.order.deliver", resource: "WorkshopWorkOrder", resourceId: orderId, metadata: { kilometrajeEntrega, parts, unchanged, unreadable } });
  await loyaltyVisitForDelivery(orgId, orderId, userId);
  await syncOrderTasks(orgId, orderId);
  revalidatePath("/portal/workshop");
  return result;
}

export async function toggleWorkshopCash(form: FormData) {
  const { orgId, userId } = await requireWorkshopOwner();
  const opening = form.get("action") === "open";
  const previous = form.get("opened");
  const expected = previous ? z.string().datetime().parse(previous) : null;
  if (!opening && !expected) return;
  const changed = await prisma.$transaction(async tx => {
    await tx.workshopSettings.upsert({ where: { organizationId: orgId }, create: { organizationId: orgId }, update: {} });
    const result = await tx.workshopSettings.updateMany({
      where: { organizationId: orgId, cajaAbiertaEn: expected ? new Date(expected) : null,
        ...(opening && expected ? { cajaCerradaEn: { not: null } } : { cajaCerradaEn: null }) },
      data: opening ? { cajaAbiertaEn: new Date(), cajaCerradaEn: null } : { cajaCerradaEn: new Date() },
    });
    return result.count;
  });
  if (changed) await logAudit({ organizationId: orgId, userId, action: opening ? "workshop.cash.open" : "workshop.cash.close", resource: "WorkshopSettings", resourceId: orgId });
  revalidatePath("/portal/workshop");
}

export async function takeWorkshopOrder(form: FormData) {
  const { orgId, userId } = await requireWorkshopOperator();
  const id = z.string().parse(form.get("id"));
  await prisma.workshopWorkOrder.updateMany({where:{organizationId: orgId, id, mecanicoAsignadoId:null, estado:{notIn:["ENTREGADA","CANCELADA"]}},data:{mecanicoAsignadoId:userId}});
  revalidatePath("/portal/workshop");
}

const correctionReason = z.string().trim().min(10).max(1000);
const decimalMoney = z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/);
const correctionInput = z.object({
  requestKey:z.string().uuid(), reason:correctionReason, amount:decimalMoney,
  method:z.enum(["EFECTIVO","TRANSFERENCIA","TARJETA"]), version:z.string().datetime(),
});

export async function reviseWorkshopQuote(id:string, creationKey:string, scope:string) {
  const {orgId,userId}=await requireWorkshopOwner();
  checkScope(scope,orgId,userId);
  const source=await prisma.workshopQuote.findFirstOrThrow({where:{id,organizationId:orgId},include:{items:{orderBy:{id:"asc"}}}});
  const result=await createWorkshopQuote({
    creationKey, scope, vehicleId:source.vehicleId,incluyeIva:source.incluyeIva,servicioTitulo:source.servicioTitulo,tiempoEstimado:source.tiempoEstimado??"",notas:source.notas??"",
    items:source.items.map(i=>({claveProdServ:i.claveProdServ??undefined,claveUnidad:i.claveUnidad??undefined,objetoImp:i.objetoImp as "01"|"02"|"03"|"04"|undefined??undefined,tipo:i.tipo,partId:i.partId??undefined,concepto:i.concepto,detalle:i.detalle??"",cantidad:i.cantidad.toString(),unidad:i.unidad,precioUnitarioNeto:i.precioUnitarioNeto.toFixed(2),costoUnitarioNeto:i.costoUnitarioNeto?.toFixed(2)})),
  });
  await logAudit({organizationId:orgId,userId,action:"workshop.quote.revision",resource:"WorkshopQuote",resourceId:result.id,metadata:{sourceId:id}});
  return result;
}

export async function closeWorkshopQuote(id:string, reason:string) {
  const {orgId,userId}=await requireWorkshopOwner();
  const note=correctionReason.parse(reason);
  await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "WorkshopQuote" WHERE id=${id} AND "organizationId"=${orgId} FOR UPDATE`;
    const q=await tx.workshopQuote.findFirst({where:{id,organizationId:orgId},include:{workOrder:{select:{id:true}}}});
    if(!q || q.workOrder || q.estado==="CONVERTIDA") throw new UserError("Cancela la orden vinculada");
    if(q.cerradaEn)return;
    await tx.workshopQuote.update({where:{id},data:{estado:"RECHAZADA",cerradaEn:new Date(),cierreMotivo:note}});
  });
  await logAudit({organizationId:orgId,userId,action:"workshop.quote.close",resource:"WorkshopQuote",resourceId:id,metadata:{reason:note}});
  await closeQuoteTask(orgId, id);
  revalidatePath("/portal/workshop");
}

// Criterio provisional, revisar con contador. Llamar con la orden bloqueada.
async function assertOrderFiscalClear(tx: Prisma.TransactionClient, organizationId: string, workOrderId: string) {
  const active = await tx.workshopInvoice.findFirst({
    where: { organizationId, workOrderId, estado: { in: ["ENVIANDO", "INCIERTA", "TIMBRADA", "CANCELACION_PENDIENTE"] } },
    select: { id: true },
  });
  if (active) throw new UserError("Hay una factura vigente o pendiente. Concilia o cancela la factura antes de devolver el cobro o cancelar la orden.");
}

export async function refundWorkshopOrder(id:string, input:z.input<typeof correctionInput>) {
  const {orgId,userId}=await requireWorkshopOwner();
  const d=correctionInput.parse(input),amount=paymentAmount(d.amount);
  await prisma.$transaction(async tx=>{
    await lockPaymentOrder(tx,orgId,id);
    const existing=await tx.workshopCashMovement.findUnique({where:{organizationId_requestKey:{organizationId:orgId,requestKey:d.requestKey}}});
    if(existing){
      if(existing.tipo!=="EGRESO" || existing.workOrderId!==id || !existing.monto.eq(amount) || existing.metodo!==d.method || existing.notas!==d.reason)throw new UserError("Revisa el pago");
      return;
    }
    const order=await tx.workshopWorkOrder.findFirst({where:{id,organizationId:orgId}});
    if(!order || ["ENTREGADA","CANCELADA"].includes(order.estado))throw new UserError("Orden cerrada para cambios");
    if(order.updatedAt.toISOString()!==d.version)throw new UserError("La orden cambió; recarga antes de continuar");
    await assertOrderFiscalClear(tx,orgId,id);
    if(amount.gt(order.anticipo))throw new UserError("La devolución supera los pagos recibidos");
    await tx.workshopCashMovement.create({data:{organizationId:orgId,workOrderId:id,requestKey:d.requestKey,tipo:"EGRESO",concepto:"Devolución de pago de orden",monto:amount,metodo:d.method,notas:d.reason,registradoPorId:userId}});
    await tx.workshopWorkOrder.update({where:{id},data:{anticipo:{decrement:amount},saldo:{increment:amount}}});
  });
  await logAudit({organizationId:orgId,userId,action:"workshop.order.refund",resource:"WorkshopWorkOrder",resourceId:id,metadata:{amount:amount.toFixed(2),method:d.method,reason:d.reason}});
  await syncOrderTasks(orgId, id);
  revalidatePath("/portal/workshop");
}

const cancelInput=correctionInput.extend({returns:z.array(z.object({movementId:z.string(),quantity:z.string().regex(/^\d{1,9}(?:\.\d{1,3})?$/)})).max(100),confirmed:z.literal(true)});
export async function cancelWorkshopOrder(id:string,input:z.input<typeof cancelInput>) {
  const {orgId,userId}=await requireWorkshopOwner();
  const d=cancelInput.parse(input),retained=new Prisma.Decimal(d.amount);
  const fingerprint=createHash("sha256").update(JSON.stringify(d)).digest("hex");
  await prisma.$transaction(async tx=>{
    await lockPaymentOrder(tx,orgId,id);
    const order=await tx.workshopWorkOrder.findFirst({where:{id,organizationId:orgId}});
    if(!order)throw new UserError("Orden no encontrada");
    if(order.estado==="CANCELADA") {
      if(order.cancelRequestKey!==d.requestKey || order.cancelFingerprint!==fingerprint)throw new UserError("Orden cerrada para cambios");
      return;
    }
    if(order.estado==="ENTREGADA")throw new UserError("Orden cerrada para cambios");
    if(order.updatedAt.toISOString()!==d.version)throw new UserError("La orden cambió; recarga antes de continuar");
    if(await tx.workshopPaymentNotice.count({where:{organizationId:orgId,orderId:id,reviewedAt:null}}))throw new UserError("Confirma primero el aviso del mecánico en el panel");
    await assertOrderFiscalClear(tx,orgId,id);
    if(retained.gt(order.anticipo))throw new UserError("El importe conservado supera los pagos recibidos");
    const issued=await tx.workshopInventoryMovement.findMany({where:{organizationId:orgId,workOrderId:id,tipo:"SALIDA_ORDEN"}});
    if(new Set(d.returns.map(r=>r.movementId)).size!==d.returns.length || d.returns.length!==issued.length)throw new UserError("Revisa las refacciones a devolver");
    for(const partId of [...new Set(issued.map(m=>m.partId))].sort()) await tx.$queryRaw`SELECT id FROM "WorkshopPart" WHERE id=${partId} AND "organizationId"=${orgId} FOR UPDATE`;
    const prior=await tx.workshopInventoryMovement.count({where:{organizationId:orgId,workOrderId:id,tipo:"DEVOLUCION"}});
    if(prior && d.returns.some(r=>new Prisma.Decimal(r.quantity).gt(0)))throw new UserError("Ya hay devoluciones de refacciones; revisa el inventario");
    for(const movement of issued){
      const entry=d.returns.find(r=>r.movementId===movement.id);
      if(!entry)throw new UserError("Revisa las refacciones a devolver");
      const qty=new Prisma.Decimal(entry.quantity);
      if(qty.gt(movement.cantidad))throw new UserError("Revisa las refacciones a devolver");
      if(qty.gt(0))await tx.workshopInventoryMovement.create({data:{organizationId:orgId,workOrderId:id,partId:movement.partId,tipo:"DEVOLUCION",cantidad:qty,costoUnitarioNeto:movement.costoUnitarioNeto,motivo:d.reason}});
    }
    const refund=order.anticipo.minus(retained);
    if(refund.gt(0))await tx.workshopCashMovement.create({data:{organizationId:orgId,workOrderId:id,requestKey:d.requestKey,tipo:"EGRESO",concepto:"Devolución por cancelación",monto:refund,metodo:d.method,notas:d.reason,registradoPorId:userId}});
    await tx.workshopWorkOrder.update({where:{id},data:{cancelRequestKey:d.requestKey,cancelFingerprint:fingerprint,estado:"CANCELADA",canceladaEn:new Date(),cancelacionMotivo:d.reason,importeAcordadoCancelacion:retained,anticipo:retained,saldo:0,remindAfter:null}});
    await tx.auditLog.create({data:{organizationId:orgId,userId,action:"workshop.order.cancel",resource:"WorkshopWorkOrder",resourceId:id,metadata:{reason:d.reason,retained:retained.toFixed(2),refund:refund.toFixed(2),waivedBalance:order.saldo.toFixed(2),returns:d.returns}}});
  });
  await syncOrderTasks(orgId, id);
  revalidatePath("/portal/workshop");
}

/** El personal registra (o retira) que el cliente aceptó recordatorios de mantenimiento por WhatsApp. */
export async function setWorkshopMaintenanceConsent(vehicleId: string, granted: boolean, confirmed: boolean) {
  const { orgId, userId } = await requireWorkshopOwner();
  if (typeof granted !== "boolean" || (granted && confirmed !== true)) throw new UserError("Confirma que el cliente aceptó los recordatorios");
  const vehicle = await prisma.workshopVehicle.findFirst({ where: { id: vehicleId, organizationId: orgId }, select: { customerId: true } });
  if (!vehicle) throw new UserError("Vehículo no encontrado");
  await setMaintenanceConsent(prisma, orgId, vehicle.customerId, granted, "staff", userId);
  await logAudit({ organizationId: orgId, userId, action: granted ? "workshop.reminders.consent_granted" : "workshop.reminders.consent_revoked", resource: "Customer", resourceId: vehicle.customerId, metadata: { vehicleId } });
  revalidatePath(`/portal/workshop/vehicles/${vehicleId}`);
}
