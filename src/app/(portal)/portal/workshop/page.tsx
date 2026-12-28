import { MechanicDraftForm } from "@/components/workshop/MechanicDraftForm";
import { MechanicDraftList } from "@/components/workshop/MechanicDraftList";
import { listPendingDrafts } from "@/lib/workshop/pending-drafts";
import { vehicleLabel } from "@/lib/workshop/vehicle-identity";
import { phoneKey } from "@/lib/phone";
import { OrderProfit } from "@/components/workshop/OrderProfit";
import { workshopStocks } from "@/lib/workshop/inventory";
import { BeforeAfterShare } from "@/components/workshop/BeforeAfterShare";
import { loadOrderProfits, type OrderProfit as OrderProfitData } from "@/lib/workshop/profit";
import { takeWorkshopOrder } from "@/actions/workshop";
import { WorkshopGuide } from "@/components/workshop/WorkshopGuide";
import { QuoteCorrections, OrderCorrections } from "@/components/workshop/WorkshopCorrections";
import { WebAppointments } from "@/components/workshop/WebAppointments";
import { SiteStatus } from "@/components/workshop/SiteStatus";
import { siteStatus } from "@/lib/workshop/bell";
import { CashBox } from "@/components/workshop/CashBox";
import { listWebAppointments, webAppointmentsWhere } from "@/lib/workshop/web-appointments";
import { mxn, plural } from "@/lib/workshop/format";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus, Wrench } from "lucide-react";
import { Prisma } from "@prisma/client";
import { getWorkshopContext } from "@/lib/workshop/context";
import { prisma } from "@/lib/prisma";
import { resolvePeriod } from "@/lib/loyalty/period";
import { WorkshopSummary } from "@/components/workshop/WorkshopSummary";
import { PanelBoard } from "@/components/workshop/panel/PanelBoard";
import { boardWhere, cashState, loadPanelBoard } from "@/lib/workshop/panel-board";
import { WorkshopPeriodFilters } from "@/components/workshop/WorkshopPeriodFilters";
import { CreateVehicleForm } from "@/components/workshop/CreateVehicleForm";
import { DraftVehicleForm } from "@/components/workshop/DraftVehicleForm";
import { QuoteActions } from "@/components/workshop/QuoteActions";
import { WorkshopQuoteIvaToggle } from "@/components/workshop/WorkshopQuoteIvaToggle";
import { CreatePartForm } from "@/components/workshop/CreatePartForm";
import { CreatePurchaseForm } from "@/components/workshop/CreatePurchaseForm";
import { MechanicPaymentNotice, ReviewNotice } from "@/components/workshop/WorkshopCollection";
import { OrderOperations } from "@/components/workshop/OrderOperations";
import { AddAuthorizedLine } from "@/components/workshop/AddAuthorizedLine";
import { WorkshopRequests } from "@/components/workshop/WorkshopRequests";
import { WorkshopQuoteSections } from "@/components/workshop/WorkshopQuoteSections";
import { WorkshopTabs } from "@/components/workshop/WorkshopTabs";
import { WorkshopFilters } from "@/components/workshop/WorkshopFilters";
import { workshopDateFilter } from "@/lib/workshop/date-filters";
import { WorkshopContactsTable } from "@/components/workshop/WorkshopContactsTable";
import { WorkshopSettingsForm } from "@/components/workshop/WorkshopSettingsForm";
import { workshopBusiness, WOLF_PUBLIC_ADDRESS } from "@/lib/workshop/business";
import { WorkshopServices } from "@/components/workshop/WorkshopServices";

type Tab = "panel" | "quotes" | "orders" | "vehicles" | "contacts" | "inventory" | "purchases" | "cash" | "settings" | "guide" | "invoices";

const TABS: { id: Tab; es: string; en: string; financial?: boolean }[] = [
  { id: "panel", es: "Panel", en: "Overview", financial: true },
  { id: "quotes", es: "Cotizaciones", en: "Quotes" },
  { id: "orders", es: "Órdenes", en: "Orders" },
  { id: "vehicles", es: "Vehículos", en: "Vehicles" },
  { id: "contacts", es: "Contactos", en: "Contacts" },
  { id: "inventory", es: "Inventario", en: "Inventory", financial: true },
  { id: "purchases", es: "Compras", en: "Purchases", financial: true },
  { id: "cash", es: "Caja", en: "Cash", financial: true },
  { id: "invoices", es: "Facturación", en: "Invoices", financial: true },
  { id: "guide", es: "Guía de uso", en: "User guide" },
  { id: "settings", es: "Configuración", en: "Settings", financial: true },
];

function checklistField(value: Prisma.JsonValue | null, key: string): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const field = value[key];
  return typeof field === "string" ? field : "";
}

function validityLabel(sentAt: Date | null, days: number, now: Date, es: boolean) {
  if (!sentAt) return es ? "Pendiente de envío" : "Not sent yet";
  const remaining = Math.ceil((sentAt.getTime() + days * 86_400_000 - now.getTime()) / 86_400_000);
  if (remaining < 0) return es ? `Venció hace ${Math.abs(remaining)} días` : `Expired ${Math.abs(remaining)} days ago`;
  return es ? `Vence en ${remaining} días` : `Expires in ${remaining} days`;
}

export default async function WorkshopPage({ searchParams }: { searchParams: Promise<{ tab?: string; view?: string; page?: string; dpage?: string; q?: string; client?: string; vehicle?: string; from?: string; to?: string; p?: string; chart?: string; quoteId?: string; purchaseId?: string; partId?: string; orderId?:string; review?:string; status?: string; customerId?: string }> }) {
  const ctx = await getWorkshopContext();
  const es = ctx.lang === "es";
  const input = await searchParams;
  const query = { ...input, p: input.p ?? ((!input.tab || input.tab === "panel") && !input.from && !input.to ? "today" : undefined) };
  const selected = query.tab ?? "panel";
  const tab = TABS.find((item) => item.id === selected) ?? TABS[0];
  if (tab.id === "invoices") { if (!ctx.canInvoice) redirect("/portal/workshop"); redirect("/portal/workshop/invoices"); }
  const quoteView = query.view === "mine" ? "mine" : "pending";
  const requestedPage = Number(query.page ?? 1);
  const requestPage = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 10_000) : 1;
  const requestPageSize = 10;
  const q = (query.q ?? "").trim().slice(0, 80);
  const searchPhone = phoneKey(q);
  const client = (query.client ?? "").trim().slice(0, 80);
  const vehicle = (query.vehicle ?? "").trim().slice(0, 80);
  const now = new Date();
  const today = resolvePeriod({ p: "today" }, ctx.timezone, now);
  const preset = ["today", "7d", "30d", "month"].includes(query.p ?? "")
    ? resolvePeriod(query, ctx.timezone, now)
    : null;
  const dateRange = preset
    ? { gte: preset.from, lt: preset.to }
    : workshopDateFilter(query.from, query.to, ctx.timezone);
  const createdAt = Object.keys(dateRange).length ? { createdAt: dateRange } : {};
  const filterValues = { q, client, vehicle, p: preset?.key ?? (query.p === "custom" || query.p === "all" ? query.p : undefined), from: query.from, to: query.to, status: query.status };
  if (ctx.mechanicId && !["orders","guide"].includes(tab.id)) redirect("/portal/workshop?tab=orders");
  if (tab.financial && !ctx.canManageFinancials) redirect("/portal/workshop?tab=orders");
  const tabs = TABS.filter((item) => (item.id !== "invoices" || ctx.canInvoice)).filter((item) => ctx.mechanicId ? ["orders","guide"].includes(item.id) : ctx.canManageFinancials || !item.financial);
  const unassigned = ctx.mechanicId && tab.id === "orders" ? await prisma.workshopWorkOrder.findMany({where:{organizationId:ctx.organizationId,mecanicoAsignadoId:null,estado:{notIn:["ENTREGADA","CANCELADA"]}},select:{id:true,folio:true,vehicle:{select:{id:true,placas:true,modelo:true,vin:true,identificacionAlterna:true}}},take:50,orderBy:{createdAt:"asc"}}) : [];
  const contactSearch = q;
  const contactFilter = contactSearch ? { OR: [{ name: { contains: contactSearch, mode: "insensitive" as const } }, { phone: { contains: contactSearch } }] } : {};
  const customersWhere:Prisma.CustomerWhereInput={ organizationId: ctx.organizationId, ...createdAt, AND: [contactFilter, ...(client ? [{ OR: [{ name: { contains: client, mode: "insensitive" as const } }, { phone: { contains: client } }] }] : [])], ...(vehicle ? { workshopVehicles: { some: { OR: [{ marca: { contains: vehicle, mode: "insensitive" } }, { modelo: { contains: vehicle, mode: "insensitive" } }, { placas: { contains: vehicle, mode: "insensitive" } }, { identificacionAlterna: { contains: vehicle, mode: "insensitive" } }, { vin: { contains: vehicle, mode: "insensitive" } }] } } } : {}) };
  const leadsWhere:Prisma.LeadWhereInput={ organizationId: ctx.organizationId, deletedAt: null, customers: { none: { organizationId: ctx.organizationId } }, ...createdAt, AND: [contactFilter, ...(client ? [{ OR: [{ name: { contains: client, mode: "insensitive" as const } }, { phone: { contains: client } }] }] : [])], ...(vehicle ? { workshopRequests: { some: { OR: [{ marca: { contains: vehicle, mode: "insensitive" } }, { modelo: { contains: vehicle, mode: "insensitive" } }, { placas: { contains: vehicle, mode: "insensitive" } }, { vehicle: { OR: [{ identificacionAlterna: { contains: vehicle, mode: "insensitive" } }, { vin: { contains: vehicle, mode: "insensitive" } }] } }] } } } : {}) };
  const [contactCustomers,contactLeads,customerCount,leadCount]=tab.id==="contacts" ? await Promise.all([
    prisma.customer.findMany({where:customersWhere,select: { id: true, name: true, phone: true, postalCode: true, leadId: true, createdAt: true, lead: { select: { workshopRequests: { select: { id: true, marca: true, modelo: true, anio: true, placas: true, kilometraje: true, servicioFalla: true, createdAt: true }, take: 3, orderBy: { createdAt: "desc" } } } }, workshopVehicles: { select: { id: true, marca: true, modelo: true, anio: true, placas: true, vin:true, identificacionAlterna:true }, take: 5, orderBy: { createdAt: "desc" } } }, take: 50, skip: (requestPage-1)*50, orderBy: [{createdAt:"desc"},{id:"asc"}] }),
    prisma.lead.findMany({where:leadsWhere,select: { id: true, name: true, phone: true, email: true, source: true, status: true, createdAt: true, workshopRequests: { select: { id: true, marca: true, modelo: true, anio: true, placas: true, kilometraje: true, servicioFalla: true, createdAt: true }, take: 3, orderBy: { createdAt: "desc" } } }, take: 50, skip: (requestPage-1)*50, orderBy: [{createdAt:"desc"},{id:"asc"}] }),
    prisma.customer.count({where:customersWhere}),
    prisma.lead.count({where:leadsWhere}),
  ]) : [[],[],0,0];

  const draftsTab = ctx.mechanicId ? tab.id==="orders" : ctx.canManageFinancials && tab.id==="quotes" && !query.quoteId;
  const technical = draftsTab ? await listPendingDrafts(prisma, ctx.organizationId, ctx.mechanicId, Number(query.dpage ?? 1)) : null;

  const rowsPromise = tab.id === "orders" ? prisma.workshopWorkOrder.findMany({ where: { organizationId: ctx.organizationId, ...createdAt,
      ...(query.orderId ? {id:query.orderId} : {}),
      ...(ctx.mechanicId ? {mecanicoAsignadoId:ctx.mechanicId,estado:{notIn:["ENTREGADA","CANCELADA"]}} : {}),
      ...(query.status === "handover" && ctx.canManageFinancials ? { AND:[{OR:[{estado:"LISTA_PARA_ENTREGA"},{saldo:{gt:0},estado:{notIn:["CANCELADA","ENTREGADA"]}},{estado:"ENTREGADA",saldo:{gt:0},creditoAutorizadoEn:{not:null}}]}] } : {}),
      ...(query.status === "ready" ? { estado: "LISTA_PARA_ENTREGA" as const } :
        query.status === "active" || (ctx.canManageFinancials && query.status === "collect") ? { estado: { notIn: ["ENTREGADA", "CANCELADA"] }, ...(query.status === "collect" ? { saldo: { gt: 0 } } : {}) } : {}),
      ...(q ? { OR: [{vehicle:{OR:[{placas:{contains:q,mode:"insensitive" as const}},{vin:{contains:q,mode:"insensitive" as const}},{identificacionAlterna:{contains:q,mode:"insensitive" as const}}]}}, { folio: { contains: q, mode: "insensitive" as const } }, { fallaReportada: { contains: q, mode: "insensitive" as const } }] } : {}),
      ...(client ? { customer: { OR: [{ name: { contains: client, mode: "insensitive" as const } }, { phone: { contains: client } }] } } : {}),
      ...(vehicle ? { vehicle: { OR: [{ marca: { contains: vehicle, mode: "insensitive" as const } }, { modelo: { contains: vehicle, mode: "insensitive" as const } }, { placas: { contains: vehicle, mode: "insensitive" as const } }, { identificacionAlterna: { contains: vehicle, mode: "insensitive" as const } }, { vin: { contains: vehicle, mode: "insensitive" as const } }] } } : {}),
    }, select: { id: true, quoteId: true, updatedAt:true, ...(ctx.canManageFinancials ? {cancelacionMotivo:true,importeAcordadoCancelacion:true,inventoryMovements:{where:{tipo:"SALIDA_ORDEN"},select:{id:true,partId:true,cantidad:true,part:{select:{nombre:true}}}},cashMovements:{orderBy:{fecha:"asc"},select:{id:true,tipo:true,monto:true,metodo:true,concepto:true,fecha:true}}} : {}), folio: true, estado: true, createdAt: true, kilometrajeIngreso: true,motivoOdometro:true, nivelCombustible: true, fallaReportada: true, diagnostico: true, checklistRecepcion: true,
      ...(ctx.mechanicId ? { paymentNotices: {
        where: { organizationId: ctx.organizationId, reportedById: ctx.mechanicId },
        select: { id: true, amount: true, confirmed: true, createdAt: true },
        orderBy: { createdAt: "desc" as const },
      } } : {}),
      ...(ctx.canManageFinancials && query.review==="cancel" ? {items:{select:{concepto:true,cantidad:true}}} : {}), photos: { select: {id:true,phase:true}, orderBy:{createdAt:"asc"} }, ...(ctx.canManageFinancials ? { saldo: true, anticipo:true, facturaSolicitada: true, creditoAutorizadoEn:true,creditoAutorizadoNota:true } : {}), customer: { select: { name: true } }, vehicle: { select: { id: true, placas: true, vin:true, identificacionAlterna:true, marca: true, modelo: true } } }, take: 50, orderBy: { createdAt: "desc" } })
    : tab.id === "vehicles" ? prisma.workshopVehicle.findMany({ where: { organizationId: ctx.organizationId, ...createdAt,
      ...(q ? { OR: [{customer:{name:{contains:q,mode:"insensitive" as const}}},{customer:{phone:{contains:q}}},...(searchPhone ? [{customer:{phoneKey:searchPhone}}] : []),{identificacionAlterna:{contains:q,mode:"insensitive" as const}},{color:{contains:q,mode:"insensitive" as const}}, { marca: { contains: q, mode: "insensitive" as const } }, { modelo: { contains: q, mode: "insensitive" as const } }, { placas: { contains: q, mode: "insensitive" as const } }, { vin: { contains: q, mode: "insensitive" as const } }] } : {}),
      ...(vehicle ? { AND: [{ OR: [{ marca: { contains: vehicle, mode: "insensitive" as const } }, { modelo: { contains: vehicle, mode: "insensitive" as const } }, { placas: { contains: vehicle, mode: "insensitive" as const } }, { identificacionAlterna: { contains: vehicle, mode: "insensitive" as const } }, { vin: { contains: vehicle, mode: "insensitive" as const } }] }] } : {}),
      ...(client ? { customer: { OR: [{ name: { contains: client, mode: "insensitive" as const } }, { phone: { contains: client } }] } } : {}),
    }, select: { id: true, placas: true, identificacionAlterna:true, vin: true, marca: true, modelo: true, createdAt: true }, take: 50, orderBy: { createdAt: "desc" } })
    : [];
  const orderPartsPromise = tab.id === "orders" && ctx.canManageFinancials
    ? prisma.workshopPart.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, sku: true, nombre: true, unidad: true, costoNeto: true, precioVentaNeto: true }, orderBy: [{ nombre: "asc" },{id:"asc"}], take: 21 })
    : [];
  const [rows, orderParts] = await Promise.all([rowsPromise, orderPartsPromise]);
  const dismissed = tab.id === "orders" && ctx.canManageFinancials && rows.length
    ? await prisma.workshopPaymentNotice.findMany({where:{organizationId:ctx.organizationId,orderId:{in:rows.map(r=>r.id)},confirmed:false},
      select:{id:true,orderId:true,amount:true,reviewedAt:true,method:true,createdAt:true},orderBy:{createdAt:"desc"}}) : [];
  const balanceByOrder = new Map<string, string>();
  const invoiceByOrder = new Map<string, boolean>();
  for (const row of rows) if ("saldo" in row && row.saldo !== undefined && row.facturaSolicitada !== undefined) {
    balanceByOrder.set(row.id, row.saldo.toFixed(2));
    invoiceByOrder.set(row.id, row.facturaSolicitada);
  }
  const profitByOrder = tab.id === "orders" && ctx.canManageFinancials
    ? await loadOrderProfits(prisma, ctx.organizationId, rows.filter((row) => "folio" in row).map((row) => row.id))
    : new Map<string, OrderProfitData>();
  const authorizedLineParts = orderParts.map((part) => ({ ...part, costoNeto: part.costoNeto.toFixed(2), precioVentaNeto: part.precioVentaNeto.toFixed(2) }));
  const customers = tab.id === "vehicles" && ctx.canManageFinancials
    ? await prisma.customer.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true, phone: true }, orderBy: { createdAt: "desc" }, take: 200 })
    : [];
  // El cliente recién convertido siempre aparece, aunque haya más de 200.
  const chosenCustomer = tab.id === "vehicles" && query.customerId ? customers.find((c) => c.id === query.customerId) ?? await prisma.customer.findFirst({ where: { id: query.customerId, organizationId: ctx.organizationId }, select: { id: true, name: true, phone: true } }) : null;
  if (chosenCustomer && !customers.includes(chosenCustomer)) customers.unshift(chosenCustomer);
  const pendingWhere: Prisma.WorkshopLeadRequestWhereInput = {
    organizationId: ctx.organizationId, discardedAt: null, quote: { is: null },
  };
  const filteredPendingWhere: Prisma.WorkshopLeadRequestWhereInput = {
    ...pendingWhere, ...createdAt,
    AND: [
      ...(q ? [{ OR: [{ servicioFalla: { contains: q, mode: "insensitive" as const } }, { lead: { name: { contains: q, mode: "insensitive" as const } } }, { lead: { phone: { contains: q } } }] }] : []),
      ...(client ? [{ lead: { OR: [{ name: { contains: client, mode: "insensitive" as const } }, { phone: { contains: client } }] } }] : []),
      ...(vehicle ? [{ OR: [{ marca: { contains: vehicle, mode: "insensitive" as const } }, { modelo: { contains: vehicle, mode: "insensitive" as const } }, { placas: { contains: vehicle, mode: "insensitive" as const } }, { vehicle: { OR: [{ identificacionAlterna: { contains: vehicle, mode: "insensitive" as const } }, { vin: { contains: vehicle, mode: "insensitive" as const } }] } }] }] : []),
    ],
  };
  const onPending = tab.id === "quotes" && quoteView === "pending";
  const samePendingFilter = !q && !client && !vehicle && !createdAt.createdAt;
  const webAppointmentTotal = ctx.mechanicId ? 0 : await prisma.appointment.count({ where: webAppointmentsWhere(ctx.organizationId, now) });
  const webAppointments = onPending && !q && !client && !vehicle && webAppointmentTotal ? await listWebAppointments(prisma, ctx.organizationId, now) : [];
  const [pendingRequests, filteredCount] = await Promise.all([
    prisma.workshopLeadRequest.count({ where: pendingWhere }),
    onPending && !samePendingFilter ? prisma.workshopLeadRequest.count({ where: filteredPendingWhere }) : Promise.resolve(0),
  ]);
  const totalRequests = onPending && samePendingFilter ? pendingRequests : filteredCount;
  const currentRequestPage = Math.min(requestPage, Math.max(1, Math.ceil(totalRequests / requestPageSize)));
  const workshopRequests = tab.id === "quotes" && quoteView === "pending"
    ? await prisma.workshopLeadRequest.findMany({ where: filteredPendingWhere, select: { id: true, vehicleId: true, vehicle:{select:{id:true,placas:true,vin:true,identificacionAlterna:true}}, viewedAt: true, createdAt: true, placas: true, marca: true, modelo: true, anio: true, kilometraje: true, servicioFalla: true, lead: { select: { id: true, name: true, phone: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: (currentRequestPage - 1) * requestPageSize, take: requestPageSize })
    : [];
  const requestOwners = new Map((workshopRequests.length ? await prisma.customer.findMany({ where: { organizationId: ctx.organizationId, phoneKey: { in: workshopRequests.map((r) => phoneKey(r.lead.phone)).filter((k): k is string => !!k) } }, select: { id: true, name: true, phoneKey: true } }) : []).map((c) => [c.phoneKey, c]));
  const settings = tab.id === "settings" && ctx.canManageFinancials
    ? await prisma.workshopSettings.findUnique({ where: { organizationId: ctx.organizationId }, select: { vigenciaDias: true, garantiaDias: true, garantiaKm: true, diasCerrados: true, festivosAbiertos: true, avisosApagados: true } })
    : null;
  const site = tab.id === "settings" && ctx.canManageFinancials ? await siteStatus(ctx.organizationId, now) : null;
  const business = tab.id === "settings" ? await workshopBusiness(ctx.organizationId) : null;
  const services = tab.id === "settings" && ctx.canManageFinancials
    ? await prisma.workshopService.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, nameEs: true, nameEn: true, costoNeto: true, precioVentaNeto: true, duracionMin: true, active: true, provisional: true }, orderBy: { nameEs: "asc" } })
    : [];
  const states = ["BORRADOR", "ENVIADA", "APROBADA", "RECHAZADA", "VENCIDA", "CONVERTIDA"] as const;
  const status = states.find((value) => value === query.status);
  const expiringIds = tab.id==="quotes" && query.status==="expiring" ? await prisma.$queryRaw<{id:string}[]>`SELECT id FROM "WorkshopQuote" WHERE "organizationId"=${ctx.organizationId} AND estado='ENVIADA' AND "enviadaEn" + "vigenciaDias" * interval '1 day' BETWEEN ${now} AND ${new Date(now.getTime()+2*86400000)}` : null;
  const quoteWhere: Prisma.WorkshopQuoteWhereInput = {
    organizationId: ctx.organizationId, ...createdAt,
    ...(query.quoteId ? {id:query.quoteId} : expiringIds ? {id:{in:expiringIds.map(q=>q.id)}} : {}),
    ...(status ? { estado: status } : query.status === "pending" ? { estado: { in: ["BORRADOR", "ENVIADA"] } } : {}),
    ...(client ? { customer: { OR: [{ name: { contains: client, mode: "insensitive" } }, { phone: { contains: client } }] } } : {}),
    ...(vehicle ? { vehicle: { OR: [{ marca: { contains: vehicle, mode: "insensitive" } }, { modelo: { contains: vehicle, mode: "insensitive" } }, { placas: { contains: vehicle, mode: "insensitive" } }, { identificacionAlterna: { contains: vehicle, mode: "insensitive" } }, { vin: { contains: vehicle, mode: "insensitive" } }, { vin: { contains: vehicle, mode: "insensitive" } }] } } : {}),
    ...(q ? { OR: [{ folio: { contains: q, mode: "insensitive" } }, { servicioTitulo: { contains: q, mode: "insensitive" } }, { customer: { name: { contains: q, mode: "insensitive" } } }, { vehicle:{identificacionAlterna:{contains:q,mode:"insensitive"}} }, { vehicle:{vin:{contains:q,mode:"insensitive"}} }, { vehicle: { placas: { contains: q, mode: "insensitive" } } }] } : {}),
  };
  const quoteTotal = tab.id === "quotes" && quoteView === "mine" && ctx.canPrintQuotes ? await prisma.workshopQuote.count({ where: quoteWhere }) : 0;
  const quotePage = Math.min(requestPage, Math.max(1, Math.ceil(quoteTotal / 15)));
  const quoteSelect = {aprobacionDetalle:true,updatedAt:true,sinPlacasMotivo:true,odometroMotivo:true,cerradaEn:true,cierreMotivo:true, items:{select:{concepto:true,cantidad:true,importeConIva:true}}, id: true, folio: true, estado: true, servicioTitulo: true, total: true, incluyeIva: true, enviadaEn: true, vigenciaDias: true, createdAt: true,
    customer: { select: { name: true, phone: true } }, vehicle: { select: { id: true, updatedAt:true, vin:true, identificacionAlterna:true, kilometrajeActual:true, marca: true, modelo: true, anio: true, placas: true } }, workOrder: { select: { facturaSolicitada: true, id: true, saldo: true, anticipo:true, estado:true } } } as const;
  const quotes = tab.id === "quotes" && quoteView === "mine" && (ctx.canManageFinancials || ctx.canPrintQuotes)
    ? await prisma.workshopQuote.findMany({ where: quoteWhere, select: quoteSelect, take: 15, skip: (quotePage - 1) * 15, orderBy: [{ createdAt: "desc" }, { id: "desc" }] })
    : [];
  const inventoryParts = tab.id === "inventory" && ctx.canManageFinancials
    ? await prisma.workshopPart.findMany({ where: { organizationId: ctx.organizationId, ...(query.partId ? {id:query.partId} : {}), ...createdAt, ...(q ? { OR: [{ sku: { contains: q, mode: "insensitive" } }, { nombre: { contains: q, mode: "insensitive" } }] } : {}) }, select: { id: true, sku: true, nombre: true, unidad: true, costoNeto: true, precioVentaNeto: true, stockMinimo: true }, orderBy: [{ nombre: "asc" },{id:"asc"}], skip: (requestPage - 1) * 20, take: 21 })
    : [];
  const stock = await workshopStocks(prisma, ctx.organizationId, inventoryParts.map((part) => part.id));
  const purchaseParts = tab.id === "purchases" && ctx.canManageFinancials
    ? await prisma.workshopPart.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, sku: true, nombre: true, unidad: true, precioVentaNeto:true, costoNeto: true }, orderBy: [{ nombre: "asc" },{id:"asc"}], take: 21 })
    : [];
  const purchases = tab.id === "purchases" && ctx.canManageFinancials
    ? await prisma.workshopPurchase.findMany({ where: { organizationId: ctx.organizationId, ...(query.purchaseId ? {id:query.purchaseId} : {}), ...(Object.keys(dateRange).length ? { fecha: dateRange } : {}), ...(q ? { OR: [{ proveedor: { contains: q, mode: "insensitive" } }, { folioProveedor: { contains: q, mode: "insensitive" } }] } : {}), ...(client ? { workOrder: { customer: { OR: [{ name: { contains: client, mode: "insensitive" } }, { phone: { contains: client } }] } } } : {}), ...(vehicle ? { workOrder: { vehicle: { OR: [{ marca: { contains: vehicle, mode: "insensitive" } }, { modelo: { contains: vehicle, mode: "insensitive" } }, { placas: { contains: vehicle, mode: "insensitive" } }, { identificacionAlterna: { contains: vehicle, mode: "insensitive" } }, { vin: { contains: vehicle, mode: "insensitive" } }] } } } : {}) }, select: { id: true, proveedor: true, fecha: true, total: true }, orderBy: { fecha: "desc" }, take: 50 })
    : [];
  const cashWhere: Prisma.WorkshopCashMovementWhereInput = { organizationId: ctx.organizationId, ...(query.status === "income" ? { tipo: "INGRESO" } : {}), ...(Object.keys(dateRange).length ? { fecha: dateRange } : {}), ...(q ? { concepto: { contains: q, mode: "insensitive" } } : {}), ...(client ? { workOrder: { customer: { OR: [{ name: { contains: client, mode: "insensitive" } }, { phone: { contains: client } }] } } } : {}), ...(vehicle ? { workOrder: { vehicle: { OR: [{ marca: { contains: vehicle, mode: "insensitive" } }, { modelo: { contains: vehicle, mode: "insensitive" } }, { placas: { contains: vehicle, mode: "insensitive" } }, { identificacionAlterna: { contains: vehicle, mode: "insensitive" } }, { vin: { contains: vehicle, mode: "insensitive" } }] } } } : {}) };
  const showCash = tab.id === "cash" && ctx.canManageFinancials;
  const cashPageSize = 50;
  const [cashRows, cashGroups] = showCash ? await prisma.$transaction(async tx => {
    const movements = await tx.workshopCashMovement.findMany({ where: cashWhere,
      select: { id:true, fecha:true, tipo:true, concepto:true, monto:true, metodo:true,
        workOrder:{select:{organizationId:true,folio:true}}, purchase:{select:{organizationId:true,folioProveedor:true}} },
      orderBy: [{fecha:"desc"},{id:"desc"}], take:cashPageSize, skip:(requestPage-1)*cashPageSize });
    const groups = await tx.workshopCashMovement.groupBy({ by:["tipo"], where:cashWhere, _sum:{monto:true}, _count:true });
    return [movements,groups] as const;
  }, {isolationLevel:"RepeatableRead"}) : [[],[]];
  const receivables = showCash ? await prisma.workshopWorkOrder.findMany({ where: boardWhere(ctx.organizationId, now).receivable, select: { id: true, folio: true, saldo: true, customer: { select: { name: true, phone: true } } }, orderBy: { createdAt: "asc" }, take: 20 }) : [];
  const cashBox = showCash ? { ...cashState(await prisma.workshopSettings.findUnique({ where: { organizationId: ctx.organizationId }, select: { cajaAbiertaEn: true, cajaCerradaEn: true } }), today.from),
    today: ((await prisma.workshopCashMovement.aggregate({ where: { organizationId: ctx.organizationId, tipo: "INGRESO", fecha: { gte: today.from, lt: today.to } }, _sum: { monto: true } }))._sum.monto ?? 0).toString() } : null;
  const movementCount = cashGroups.reduce((sum, g) => sum + g._count, 0);
  const methodNames = es ? {EFECTIVO:"Efectivo",TRANSFERENCIA:"Transferencia",TARJETA:"Tarjeta"}
    : {EFECTIVO:"Cash",TRANSFERENCIA:"Transfer",TARJETA:"Card"};
  const summary = tab.id === "panel" && query.view === "resumen";
  const board = tab.id === "panel" && !summary && ctx.canManageFinancials ? await loadPanelBoard(prisma, ctx.organizationId, ctx.timezone, now, es) : null;
  const cashTotals = summary && ctx.canManageFinancials ? await Promise.all([
    prisma.workshopCashMovement.aggregate({ where: { organizationId: ctx.organizationId, tipo: "INGRESO" }, _sum: { monto: true } }),
    prisma.workshopCashMovement.aggregate({ where: { organizationId: ctx.organizationId, tipo: "EGRESO" }, _sum: { monto: true } }),
    prisma.workshopCashMovement.aggregate({ where: { organizationId: ctx.organizationId, tipo: "INGRESO", fecha: dateRange }, _sum: { monto: true } }),
  ]) : null;
  const balance = cashTotals ? (cashTotals[0]._sum.monto ?? new Prisma.Decimal(0)).minus(cashTotals[1]._sum.monto ?? new Prisma.Decimal(0)) : null;
  const pageHref = (page: number) => {
    const params = new URLSearchParams({ tab: tab.id, page: String(page) });
    if (tab.id === "quotes") params.set("view", quoteView);
    for (const key of ["q", "client", "vehicle", "p", "from", "to", "status"] as const) if (query[key]) params.set(key, query[key]);
    return `/portal/workshop?${params}`;
  };

  // Cada sección dice qué falta según sus propios registros.
  const filtering = !!(q || client || vehicle || createdAt.createdAt || query.status || query.orderId || query.partId || query.purchaseId);
  const emptySection = tab.id === "orders" ? (filtering ? (es ? "Ninguna orden coincide con estos filtros." : "No orders match these filters.") : (es ? "Aún no hay órdenes. Se crean al convertir una cotización aprobada." : "No orders yet. They are created by converting an approved quote."))
    : tab.id === "inventory" && !inventoryParts.length ? (filtering ? (es ? "Ninguna refacción coincide con estos filtros." : "No parts match these filters.") : (es ? "Aún no hay refacciones. Agrega la primera arriba." : "No parts yet. Add the first one above."))
    : tab.id === "purchases" && !purchases.length ? (filtering ? (es ? "Ninguna compra coincide con estos filtros." : "No purchases match these filters.") : (es ? "Aún no hay compras. Registra la primera arriba; suma existencias al guardarla." : "No purchases yet. Record the first one above; saving it adds stock."))
    : null;
  const quoteOrigin=encodeURIComponent(pageHref(requestPage));
  const showSearch = ["quotes", "orders", "vehicles", "contacts", "inventory", "purchases", "cash"].includes(tab.id);
  const periodParams: Record<string, string> = { tab: tab.id };
  if (tab.id === "quotes") periodParams.view = quoteView;
  if (summary) periodParams.view = "resumen";
  for (const [name, value] of Object.entries(filterValues)) if (value) periodParams[name] = value;
  const periodFilters = <WorkshopPeriodFilters lang={ctx.lang} params={periodParams} fromDay={today.fromDay} toDay={today.toDay} />;

  return (
    <div className="min-w-0">
      {tab.id !== "panel" && <header className="mb-4 rounded-xl overflow-hidden border border-[#04275A] bg-gradient-to-br from-[#031738] via-[#04275A] to-[#063C82] px-5 py-6 text-white sm:px-8">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-[#FF858C]"><Wrench aria-hidden="true" className="h-3.5 w-3.5" />{ctx.orgName}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#FFFFFF] sm:text-4xl">{es ? "Talleres" : "Workshop"}</h1>
        <p className="mt-1 text-sm text-[#F2F4F6]/80">{es ? "Vehículos, trabajos y caja en un solo lugar" : "Vehicles, jobs and cash in one place"}</p>
      </header>}
      {tab.id === "panel" && <h1 className="sr-only">{es ? "Panel del taller" : "Workshop dashboard"}</h1>}
      <WorkshopTabs tabs={tabs} selected={tab.id} lang={ctx.lang} pending={pendingRequests + webAppointmentTotal} />
      <div className="space-y-5">
      {tab.id === "guide" && <WorkshopGuide es={es} canManageFinancials={ctx.canManageFinancials} mechanic={!!ctx.mechanicId}/>}
      {ctx.mechanicId && tab.id==="orders" && <MechanicDraftForm key={ctx.attemptScope} scope={ctx.attemptScope} es={es}/>}
      {ctx.mechanicId && technical && <MechanicDraftList es={es} title={es?"Mis borradores por cotizar":"My drafts awaiting pricing"}
        total={technical.total} page={technical.page} pages={technical.pages} pageHref="/portal/workshop?tab=orders&dpage="
        drafts={technical.drafts.map(d=>({id:d.id,label:d.content.vehicle+" · "+d.content.title}))}/>}
      {ctx.mechanicId && tab.id === "orders" && <section className="space-y-3"><h2 className="text-xl font-bold">{es ? "Mis trabajos de hoy" : "My jobs today"}</h2>
      {unassigned.length > 0 && <details><summary>{es ? "Trabajos disponibles" : "Available jobs"} ({unassigned.length})</summary>{unassigned.map(o=><form key={o.id} action={takeWorkshopOrder} className="flex items-center justify-between border-b p-2"><input type="hidden" name="id" value={o.id}/>{o.vehicle.modelo} · {vehicleLabel(o.vehicle,es)}<button className="rounded bg-blue-700 p-2 text-[#fff]">{es ? "Tomar trabajo" : "Take job"}</button></form>)}</details>}</section>}
      {showSearch && !ctx.mechanicId && tab.id !== "quotes" && <>{periodFilters}<WorkshopFilters key={pageHref(1)} lang={ctx.lang} tab={tab.id} values={filterValues} /></>}
      {board && <PanelBoard board={board} es={es} scope={ctx.attemptScope} timezone={ctx.timezone} now={now.toISOString()} />}
      {balance !== null && <WorkshopSummary filters={periodFilters} organizationId={ctx.organizationId} timezone={ctx.timezone} es={es} balance={balance.toFixed(2)} income={cashTotals?.[2]._sum.monto?.toFixed(2) ?? "0"} params={periodParams} chart={query.chart} now={now} dateRange={dateRange} />}
      {tab.id === "vehicles" && ctx.canManageFinancials && <div id="new-vehicle"><CreateVehicleForm key={chosenCustomer?.id} initialCustomerId={chosenCustomer?.id} lang={ctx.lang} customers={customers} /></div>}
      {tab.id === "quotes" && !query.quoteId && <>
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold text-slate-950">{es ? "Cotizaciones" : "Quotes"}</h2>{ctx.canManageFinancials && <Link href={"/portal/workshop/quotes/new?origin="+quoteOrigin} className="inline-flex items-center gap-2 rounded-md bg-[#245A9F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1C4A84]"><Plus className="h-4 w-4" />{es ? "Nueva cotización" : "New quote"}</Link>}</div>
        {technical && <MechanicDraftList es={es} title={es?"Borradores del mecánico por cotizar":"Mechanic drafts awaiting pricing"}
          total={technical.total} page={technical.page} pages={technical.pages} pageHref={"/portal/workshop?tab=quotes&view="+quoteView+"&dpage="}
          drafts={technical.drafts.map(d=>({id:d.id,href:"/portal/workshop/quotes/new?mechanicDraftId="+d.id+"&origin="+quoteOrigin,
            label:[d.content.vehicle,d.content.title,d.author.name,d.createdAt.toLocaleString(es?"es-MX":"en-US",{timeZone:ctx.timezone})].join(" · ")}))}/>}
        <WorkshopQuoteSections lang={ctx.lang} view={quoteView} pending={pendingRequests + webAppointmentTotal} />
        {periodFilters}
        <WorkshopFilters key={pageHref(1)} lang={ctx.lang} tab="quotes" view={quoteView} values={filterValues} statusFilter={quoteView === "mine"} />
        {quoteView === "pending" && <><WebAppointments rows={webAppointments} total={webAppointmentTotal} timezone={ctx.timezone} es={es} /><WorkshopRequests origin={quoteOrigin} lang={ctx.lang} requests={workshopRequests.map((r) => ({ ...r, owner: requestOwners.get(phoneKey(r.lead.phone) ?? "") ?? null }))} canManage={ctx.canManageFinancials} canReview={ctx.canPrintQuotes} now={now} />
          {totalRequests > requestPageSize && <nav aria-label={es ? "Páginas de solicitudes" : "Request pages"} className="flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-800"><span>{es ? "Página" : "Page"} {currentRequestPage} / {Math.ceil(totalRequests / requestPageSize)} · {totalRequests}</span><div className="flex gap-2">{currentRequestPage > 1 && <Link className="rounded border border-slate-300 px-3 py-1 text-blue-800" href={pageHref(currentRequestPage - 1)}>{es ? "Anterior" : "Previous"}</Link>}{currentRequestPage * requestPageSize < totalRequests && <Link className="rounded border border-slate-300 px-3 py-1 text-blue-800" href={pageHref(currentRequestPage + 1)}>{es ? "Siguiente" : "Next"}</Link>}</div></nav>}
        </>}
      </>}
      {tab.id === "contacts" && <>
        <WorkshopContactsTable timezone={ctx.timezone} lang={ctx.lang} customers={contactCustomers} leads={contactLeads} customerCount={customerCount} leadCount={leadCount} canConvert={ctx.canManageFinancials}/>
        {(requestPage>1 || Math.max(customerCount,leadCount)>50) && <nav className="flex flex-wrap justify-between gap-2">
          {requestPage>1 && <Link href={pageHref(requestPage-1)}>{es?"Anterior":"Previous"}</Link>}
          <span>{es?"Página":"Page"} {requestPage}</span>
          {requestPage*50<Math.max(customerCount,leadCount) && <Link href={pageHref(requestPage+1)}>{es?"Siguiente":"Next"}</Link>}
        </nav>}
      </>}
      {tab.id === "settings" && ctx.canManageFinancials && <WorkshopSettingsForm lang={ctx.lang} defaults={{ ...(settings ?? { vigenciaDias: 15, garantiaDias: 90, garantiaKm: 5000, diasCerrados: [], festivosAbiertos: [], avisosApagados: [] }), telefono: business?.phone ?? "", direccion: business?.address ?? "", publishedAddress: ctx.organizationId === process.env.WORKSHOP_WOLF_ORG_ID ? WOLF_PUBLIC_ADDRESS : null, hours: business?.hours ?? null, timezone: ctx.timezone, today: today.toDay }} />}
      {site && <SiteStatus site={site} es={es} timezone={ctx.timezone} />}
      {tab.id === "settings" && ctx.canInvoice && <Link className="text-blue-800 underline dark:text-blue-200" href="/portal/workshop/invoices?settings=1">{es ? "Facturación · Configurar emisor sandbox" : "Invoicing · Configure sandbox issuer"}</Link>}
      {tab.id === "settings" && ctx.canManageFinancials && <WorkshopServices lang={ctx.lang} services={services.map((service) => ({ ...service, costoNeto: service.costoNeto?.toFixed(2) ?? "", precioVentaNeto: service.precioVentaNeto?.toFixed(2) ?? "", duracionMin: service.duracionMin?.toString() ?? "" }))} />}
      {tab.id === "inventory" && ctx.canManageFinancials && <CreatePartForm lang={ctx.lang} />}
      {tab.id === "inventory" && ctx.canManageFinancials && inventoryParts.length > 0 && <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card"><h2 className="font-semibold">{es ? "Existencias" : "Stock"}</h2><ul className="mt-3 divide-y divide-slate-200">{inventoryParts.slice(0,20).map((part) => { const qty = stock.get(part.id) ?? new Prisma.Decimal(0); const margin = part.precioVentaNeto.minus(part.costoNeto); return <li id={"part-"+part.id} key={part.id} className="py-3 text-sm [overflow-wrap:anywhere]"><p className="whitespace-pre-wrap font-semibold">{part.sku} · {part.nombre}</p><dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        <div><dt className="text-xs text-slate-500">{es ? "Existencia" : "Stock"}</dt><dd className={qty.lt(part.stockMinimo) ? "font-semibold text-red-700" : "font-semibold"}>{qty.toString()} {part.unidad}</dd></div>
        <div><dt className="text-xs text-slate-500">{es ? "Costo sin IVA" : "Cost before tax"}</dt><dd>{mxn(part.costoNeto)}</dd></div>
        <div><dt className="text-xs text-slate-500">{es ? "Precio sin IVA" : "Price before tax"}</dt><dd>{mxn(part.precioVentaNeto)}</dd></div>
        <div><dt className="text-xs text-slate-500">{es ? "Margen" : "Margin"}</dt><dd className={margin.lt(0) ? "text-red-700" : undefined}>{mxn(margin)}{part.precioVentaNeto.gt(0) ? ` · ${margin.div(part.precioVentaNeto).mul(100).toFixed(0)}%` : ""}</dd></div>
      </dl></li>; })}</ul></section>}
      {tab.id === "inventory" && ctx.canManageFinancials && <nav className="flex flex-wrap gap-4 p-3">
        {requestPage > 1 && <Link href={pageHref(requestPage-1)}>{es?"Anterior":"Previous"}</Link>}
        <span>{es?"Página":"Page"} {requestPage}</span>
        {inventoryParts.length > 20 && <Link href={pageHref(requestPage+1)}>{es?"Siguiente":"Next"}</Link>}
      </nav>}
      {tab.id === "purchases" && ctx.canManageFinancials && <div id="new-purchase"><CreatePurchaseForm scope={ctx.attemptScope} key={ctx.attemptScope + query.view} initiallyPaid={query.view === "paid"} lang={ctx.lang} parts={purchaseParts.map((part) => ({ ...part, precioVentaNeto: part.precioVentaNeto.toString(), costoNeto: part.costoNeto.toString() }))} /></div>}
      {purchases.length > 0 && <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card"><h2 className="font-semibold">{es ? "Compras" : "Purchases"}</h2><ul className="mt-3 divide-y divide-slate-200">{purchases.map((purchase) => <li id={"purchase-"+purchase.id} key={purchase.id} className="flex justify-between gap-2 py-2 text-sm"><span>{purchase.proveedor} · {purchase.fecha.toLocaleDateString(es ? "es-MX" : "en-US", { timeZone: ctx.timezone })}</span><span>{mxn(purchase.total)}</span></li>)}</ul></section>}
      {cashBox && <CashBox es={es} cash={cashBox} timezone={ctx.timezone} />}
      {showCash && <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
        <h2 className="font-semibold">{query.status === "income" ? (es?"Reporte de ingresos":"Income report") : (es?"Movimientos de caja":"Cash movements")}</h2>
        <p className="text-sm text-slate-700">{preset ? (es ? "Del periodo elegido arriba" : "For the period chosen above") : query.from || query.to ? (es ? "De las fechas elegidas" : "For the chosen dates") : (es ? "De todas las fechas" : "All dates")}: {es ? plural(movementCount, "movimiento", "movimientos") : plural(movementCount, "transaction", "transactions")}</p>
        {cashGroups.map(group=><p key={group.tipo} className="font-bold">
          {group.tipo==="INGRESO" ? (es?"Ingresos":"Income") : (es?"Egresos":"Expenses")} · {mxn(group._sum.monto)}</p>)}
        {!cashRows.length && <p>{movementCount ? (es?"Sin movimientos en esta página.":"No transactions on this page.") : (es?"Aún no hay movimientos con estos filtros. Aquí aparecen los pagos de las órdenes y las compras pagadas.":"No transactions match these filters yet. Order payments and paid purchases appear here.")}</p>}
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <h3 className="font-semibold">{es?"Órdenes por cobrar":"Orders to collect"}</h3>
          {receivables.length ? <ul className="mt-1 divide-y divide-slate-200">{receivables.map(order=><li key={order.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>{order.folio} · {order.customer.name ?? order.customer.phone} · {es?"saldo":"balance"} {mxn(order.saldo)}</span>
            <Link className="font-semibold text-blue-800 underline" href={`/portal/workshop?tab=orders&orderId=${order.id}#order-${order.id}`}>{es?"Registrar pago":"Record payment"}</Link>
          </li>)}</ul> : <p className="mt-1">{es?"No hay órdenes con saldo pendiente.":"No orders with a pending balance."}</p>}
        </div>
        <ul className="mt-3 divide-y divide-slate-200">{cashRows.map(m => <li key={m.id} className="py-2 text-sm [overflow-wrap:anywhere]">
          <time dateTime={m.fecha.toISOString()}>{m.fecha.toLocaleString(es?"es-MX":"en-US",{timeZone:ctx.timezone})}</time>
          <strong> · {m.workOrder?.organizationId === ctx.organizationId ? m.workOrder.folio :
            m.purchase?.organizationId === ctx.organizationId && m.purchase.folioProveedor || (es?"Sin folio":"No reference")}</strong>
          <div>{m.concepto} · {methodNames[m.metodo]}</div>
          <b>{m.tipo==="EGRESO"?"−":"+"}{mxn(m.monto)}</b>
        </li>)}</ul>
        <nav className="flex flex-wrap justify-between gap-3 text-sm">
          {requestPage>1 && <Link href={pageHref(requestPage-1)}>{es?"Anterior":"Previous"}</Link>}
          <span>{es?"Página":"Page"} {requestPage}</span>
          {movementCount>requestPage*cashPageSize && <Link href={pageHref(requestPage+1)}>{es?"Siguiente":"Next"}</Link>}
        </nav>
      </section>}
      {tab.id === "quotes" && quoteView === "mine" && <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card"><div className="space-y-3">{query.quoteId && <><Link href="/portal/workshop?tab=quotes&view=mine" className="underline">{es?"Volver a mis cotizaciones":"Back to my quotes"}</Link><h2 className="text-xl font-semibold">{es?"4 / 4 · Enviar por WhatsApp":"4 / 4 · Send via WhatsApp"}</h2></>}{quotes.map((quote) => <article key={quote.id} className="rounded-card border border-slate-200 p-4 text-sm text-slate-800 shadow-card"><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><div><span className="text-xs text-slate-500">{es ? "Folio / cliente" : "Number / customer"}</span><p className="font-semibold">{quote.folio || (es ? "Borrador sin folio" : "Draft without number")}</p><p>{quote.customer.name || quote.customer.phone}</p></div><div><span className="text-xs text-slate-500">{es ? "Vehículo / servicio" : "Vehicle / service"}</span><p>{quote.vehicle.marca} {quote.vehicle.modelo} {quote.vehicle.anio} · {vehicleLabel(quote.vehicle,es)}</p><p className="font-medium">{quote.servicioTitulo}</p></div><div><span className="text-xs text-slate-500">{es ? "Vigencia / fecha" : "Validity / date"}</span><p>{validityLabel(quote.enviadaEn, quote.vigenciaDias, now, es)}</p><p>{quote.createdAt.toLocaleDateString(es ? "es-MX" : "en-US", { timeZone: ctx.timezone })}</p></div><div><span className="text-xs text-slate-500">{es ? "Estado / total" : "Status / total"}</span><p className="font-semibold">{quote.estado}</p><p>{mxn(quote.total)} · {quote.incluyeIva ? (es ? "con IVA" : "with VAT") : (es ? "sin IVA" : "without VAT")}</p></div></div>{quote.cierreMotivo && <p className="mt-2">{es?"Cancelada":"Canceled"} · {quote.cierreMotivo}</p>}{ctx.canManageFinancials && <QuoteCorrections origin={quoteOrigin} scope={ctx.attemptScope} id={quote.id} es={es} draft={quote.estado==="BORRADOR" && !quote.folio} closed={!!quote.cerradaEn} converted={!!quote.workOrder}/>}
{ctx.canInvoice && !quote.incluyeIva && quote.workOrder?.facturaSolicitada && <p className="mt-3 rounded border border-amber-300 bg-amber-50 p-2 text-xs font-semibold text-amber-950">{es ? "El cliente solicitó factura y esta cotización está sin IVA. Revisa antes de continuar." : "The customer requested an invoice and this quote has no VAT. Review before proceeding."}</p>}<div className="mt-3 space-y-2 border-t border-slate-200 pt-3">{ctx.canManageFinancials && quote.estado === "BORRADOR" && !quote.folio && (!quote.vehicle.placas || quote.vehicle.kilometrajeActual === null) &&
  <DraftVehicleForm es={es} quoteId={quote.id} quoteVersion={quote.updatedAt.toISOString()} vehicleVersion={quote.vehicle.updatedAt.toISOString()}
    missingPlates={!quote.vehicle.placas} missingMileage={quote.vehicle.kilometrajeActual===null}
    identifier={quote.vehicle.vin || quote.vehicle.identificacionAlterna} plateReason={quote.sinPlacasMotivo} mileageReason={quote.odometroMotivo} />}
{ctx.canManageFinancials && quote.estado === "BORRADOR" && !quote.folio && <WorkshopQuoteIvaToggle quoteId={quote.id} checked={quote.incluyeIva} lang={ctx.lang} />}{ctx.canInvoice && quote.workOrder && quote.workOrder.saldo.eq(0) && ["LISTA_PARA_ENTREGA","ENTREGADA"].includes(quote.workOrder.estado) && <Link className="inline-block rounded-lg bg-blue-700 px-4 py-2 text-white" href={`/portal/workshop/invoices?orderId=${quote.workOrder.id}`}>{es ? "Facturar · Sandbox" : "Invoice · Sandbox"}</Link>}{ctx.canManageFinancials ? <QuoteActions needsEvidence={!quote.aprobacionDetalle} version={quote.updatedAt.toISOString()} scope={ctx.attemptScope} lines={quote.items.map(i=>i.cantidad.toString()+" × "+i.concepto+" · $"+i.importeConIva.toFixed(2)+" MXN")} phone={quote.customer.phone} service={quote.servicioTitulo} total={quote.total.toFixed(2)} order={quote.workOrder ? {id:quote.workOrder.id, balance:quote.workOrder.saldo.toFixed(2), paid:quote.workOrder.anticipo.gt(0),received:quote.workOrder.anticipo.toFixed(2), canceled:quote.workOrder.estado === "CANCELADA"} : null} id={quote.id} folio={quote.folio} estado={quote.estado} lang={ctx.lang} /> : quote.folio ? <a href={`/api/workshop/quotes/${quote.id}/pdf?print=1`} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-blue-800 underline">{es ? "Abrir PDF para imprimir" : "Open PDF to print"}</a> : <span className="text-xs text-slate-500">{es ? "El administrador debe emitir el folio" : "An administrator must issue the number"}</span>}</div></article>)}{quoteTotal === 0 && <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-700">{es ? "No hay cotizaciones para estos filtros." : "No quotes match these filters."}</p>}</div>{quoteTotal > 15 && <nav className="mt-4 flex items-center justify-between gap-2 border-t border-slate-200 pt-3 text-sm text-slate-700"><span>{es ? "Página" : "Page"} {quotePage} / {Math.ceil(quoteTotal / 15)}</span><div className="flex gap-2">{quotePage > 1 && <Link href={pageHref(quotePage - 1)} className="text-blue-800 underline">{es ? "Anterior" : "Previous"}</Link>}{quotePage * 15 < quoteTotal && <Link href={pageHref(quotePage + 1)} className="text-blue-800 underline">{es ? "Siguiente" : "Next"}</Link>}</div></nav>}</section>}
      {ctx.mechanicId && tab.id === "orders" && !rows.length && <p>{es?"No tienes trabajos asignados.":"You have no assigned jobs."}</p>}
      {tab.id==="vehicles" && q && !rows.length && <p id="workshop-results">{es?"No encontramos autos con esos datos.":"No vehicles matched your search."}</p>}
      {rows.length > 0 ? <section id="workshop-results" className="rounded-card border border-slate-200 bg-white p-4 shadow-card"><h2 className="font-semibold">{es ? tab.es : tab.en}</h2><ul className="mt-3 divide-y divide-slate-200">{rows.map((row) => <li id={`order-${row.id}`} key={row.id} className="py-3 text-sm text-slate-700">{"folio" in row ? <><strong className="block text-base text-slate-900">{row.folio} · {vehicleLabel(row.vehicle,es)} · {row.customer.name ?? (es ? "Cliente" : "Customer")}</strong>{!ctx.mechanicId && <Link href={`/portal/workshop/vehicles/${row.vehicle.id}`} className="mt-1 inline-block text-xs font-semibold text-blue-800 underline">{es ? "Ver historial y revisiones recomendadas" : "View history and suggested checks"}</Link>}{row.photos.length>0 && <details><summary>{es?"Fotos de la orden":"Order photos"} ({row.photos.length})</summary>{row.photos.map((photo,i)=><a key={photo.id} className="mr-3 inline-block py-2 underline" target="_blank" rel="noopener noreferrer" href={`/api/workshop/photos/${photo.id}`}>{photo.phase==="RECEPCION"?(es?"Antes":"Before"):photo.phase==="ENTREGA"?(es?"Después":"After"):(es?"Proceso":"In progress")} · {i+1}</a>)}</details>}{query.review==="cancel" && ctx.canManageFinancials && "items" in row && <section className="my-3 rounded border p-3"><h3 className="font-semibold">{es?"Revisar cancelación":"Review cancellation"}</h3><p>{row.diagnostico} · {row.estado}</p><p>{es?"Conceptos autorizados":"Authorized items"}: {row.items?.map(i=>i.cantidad+" × "+i.concepto).join(", ")}</p><p>{es?"Movimientos de inventario registrados":"Inventory movements recorded"}: {row.inventoryMovements?.length ? (es?"Sí":"Yes") : (es?"No":"No")}</p></section>}
      {"anticipo" in row && row.anticipo?.gt(0) && <p>{es?"Pagos recibidos":"Payments received"}: {mxn(row.anticipo)}</p>}
      {profitByOrder.get(row.id) && <OrderProfit profit={profitByOrder.get(row.id)!} es={es} />}
      {ctx.canManageFinancials && row.photos.length > 0 && <BeforeAfterShare orderId={row.id} folio={row.folio} photos={row.photos} es={es} />}
      {ctx.mechanicId && <MechanicPaymentNotice id={row.id} es={es} notices={(row.paymentNotices ?? []).map(notice => ({
        id: notice.id, amount: notice.amount.toFixed(2), confirmed: notice.confirmed,
        when: notice.createdAt.toLocaleString(es ? "es-MX" : "en-US", { timeZone: ctx.timezone }),
      }))}/>}
      {dismissed.filter(n=>n.orderId===row.id && n.reviewedAt).map(n=><details key={n.id}>
        <summary>{es?"Aviso descartado":"Dismissed notice"} · {mxn(n.amount)} · {n.createdAt.toLocaleString(es?"es-MX":"en-US",{timeZone:ctx.timezone})}</summary>
        <ReviewNotice id={n.id} es={es} folio={row.folio} amount={n.amount.toFixed(2)} correctionVersion={n.reviewedAt!.toISOString()}/>
      </details>)}
      {ctx.canManageFinancials && "updatedAt" in row && row.updatedAt && <OrderCorrections es={es} order={{id:row.id,version:row.updatedAt.toISOString(),state:row.estado,paid:row.anticipo?.toFixed(2)??"0",balance:row.saldo?.toFixed(2)??"0",reason:row.cancelacionMotivo??null,retained:row.importeAcordadoCancelacion?.toFixed(2)??null,movements:(row.inventoryMovements??[]).map(m=>({id:m.id,name:("part" in m ? (m.part as {nombre:string}).nombre : authorizedLineParts.find(p=>p.id===m.partId)?.nombre) ?? m.partId,quantity:m.cantidad.toString()})),payments:(row.cashMovements??[]).map(p=>({id:p.id,type:p.tipo,amount:p.monto.toFixed(2),method:p.metodo,description:p.concepto,when:p.fecha.toLocaleString(es?"es-MX":"en-US",{timeZone:ctx.timezone})}))}}/>}
<>{ctx.canInvoice && ["LISTA_PARA_ENTREGA","ENTREGADA"].includes(row.estado) && <Link className="my-2 inline-block rounded-lg bg-blue-700 px-4 py-2 text-white" href={`/portal/workshop/invoices?orderId=${row.id}`}>{es ? "Facturar · Sandbox" : "Invoice · Sandbox"}</Link>}</><OrderOperations folio={row.folio} creditTerms={row.creditoAutorizadoNota} version={row.updatedAt.toISOString()} scope={ctx.attemptScope} quoteId={row.quoteId} canCollectDelivered={"creditoAutorizadoEn" in row && !!row.creditoAutorizadoEn} id={row.id} estado={row.estado} kilometrajeIngreso={row.kilometrajeIngreso} nivelCombustible={row.nivelCombustible} fallaReportada={row.fallaReportada} diagnostico={row.diagnostico} reason={row.motivoOdometro} checklist={{ sinDanos:checklistField(row.checklistRecepcion, "sinDanos"), danosPrevios: checklistField(row.checklistRecepcion, "danosPrevios"), testigos: checklistField(row.checklistRecepcion, "testigos"), pertenencias: checklistField(row.checklistRecepcion, "pertenencias") }} saldo={balanceByOrder.get(row.id)} facturaSolicitada={ctx.canInvoice ? invoiceByOrder.get(row.id) : undefined} canManageFinancials={ctx.canManageFinancials} lang={ctx.lang} />{ctx.canManageFinancials && ["DIAGNOSTICO", "EN_REPARACION"].includes(row.estado) && <AddAuthorizedLine orderId={row.id} parts={authorizedLineParts} lang={ctx.lang} />}</> : <Link href={`/portal/workshop/vehicles/${row.id}`} className="font-medium text-blue-800 underline">{vehicleLabel(row,es)} · {row.marca ?? ""} {row.modelo ?? ""} · {row.vin ?? "—"}</Link>}</li>)}</ul></section>
      : !ctx.mechanicId && tab.id !== "guide" && tab.id !== "cash" && tab.id !== "panel" && tab.id !== "quotes" && tab.id !== "vehicles" && tab.id !== "contacts" && tab.id !== "settings" && emptySection && <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">{emptySection}</div>}
      </div>
    </div>
  );
}
