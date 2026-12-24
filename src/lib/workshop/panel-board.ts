import type { PrismaClient } from "@prisma/client";
import { resolvePeriod } from "@/lib/loyalty/period";
import { collectionAlertsWhere, DAY_MS } from "./collection-reminders";
import { listPendingDrafts } from "./pending-drafts";
import { completeChecklist } from "./reception";
import { vehicleLabel } from "./vehicle-identity";

const LIMIT = 50;
/** Un auto registrado que nadie cotizó sigue a la vista este tiempo. */
const RECEIVED_DAYS = 30;

export type BoardCar = { car: string; plate: string; customer: string };
export type QuoteRow = BoardCar & { key: string; kind: "request" | "received" | "mechanic" | "issue" | "send"; detail: string; since: string; href: string };
export type ApproveRow = BoardCar & { id: string; folio: string; service: string; total: string; daysLeft: number; approved: boolean; href: string };
export type ShopRow = BoardCar & { id: string; folio: string; detail: string; stage: 0 | 1 | 2; missing: "intake" | "diagnosis" | "photo" | null; version: string; href: string };
export type CollectRow = BoardCar & {
  id: string; quoteId: string; folio: string; balance: string; ready: boolean; hoursReady: number | null; late: boolean; due: boolean; href: string;
  notices: { id: string; amount: string; method: "EFECTIVO" | "TRANSFERENCIA" | "TARJETA"; advance: boolean; at: string; by: string | null }[];
};
export type Board = {
  quote: { count: number; rows: QuoteRow[] };
  approve: { count: number; expiring: number; rows: ApproveRow[] };
  shop: { count: number; rows: ShopRow[] };
  collect: { count: number; notices: number; rows: CollectRow[] };
  recent: (BoardCar & { id: string })[];
  incomeToday: string;
  cash: { open: boolean; overdue: boolean; openedAt: string };
};

const vehicle = { select: { id: true, marca: true, modelo: true, anio: true, placas: true, vin: true, identificacionAlterna: true } } as const;
const customer = { select: { name: true, phone: true } } as const;
type VehicleRow = Parameters<typeof vehicleLabel>[0] & { marca: string | null; modelo: string | null; anio: number | null };

export function boardCar(v: VehicleRow, c: { name: string | null; phone: string | null }, es: boolean): BoardCar {
  return { car: [v.marca, v.modelo, v.anio].filter(Boolean).join(" ") || (es ? "Vehículo" : "Vehicle"), plate: v.placas ?? "", customer: c.name || c.phone || "" };
}

/** Lo que está esperando a alguien en el taller, agrupado por lo que sigue. */
export async function loadPanelBoard(db: PrismaClient, organizationId: string, timezone: string, now: Date, es: boolean): Promise<Board> {
  const base = "/portal/workshop";
  const today = resolvePeriod({ p: "today" }, timezone, now);
  const requestWhere = { organizationId, discardedAt: null, quote: { is: null } };
  const receivedWhere = { organizationId, createdAt: { gte: new Date(now.getTime() - RECEIVED_DAYS * DAY_MS) }, quotes: { none: {} }, orders: { none: {} }, leadRequests: { none: {} } };
  const draftWhere = { organizationId, estado: "BORRADOR" as const, cerradaEn: null };
  const approveWhere = { organizationId, estado: { in: ["ENVIADA" as const, "APROBADA" as const] }, cerradaEn: null, workOrder: { is: null } };
  const shopWhere = { organizationId, estado: { in: ["RECEPCION" as const, "DIAGNOSTICO" as const, "ESPERA_AUTORIZACION" as const, "EN_REPARACION" as const] } };
  const collectWhere = { organizationId, OR: [
    { estado: "LISTA_PARA_ENTREGA" as const },
    { estado: "ENTREGADA" as const, saldo: { gt: 0 }, creditoAutorizadoEn: { not: null } },
    { paymentNotices: { some: { reviewedAt: null } } },
  ] };
  const [requests, requestCount, received, receivedCount, mechanic, drafts, draftCount, sent, sentCount, shop, shopCount, collect, collectCount, due, recent, income, settings] = await Promise.all([
    db.workshopLeadRequest.findMany({ where: requestWhere, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: LIMIT, select: { id: true, marca: true, modelo: true, anio: true, placas: true, servicioFalla: true, createdAt: true, lead: { select: { name: true, phone: true } } } }),
    db.workshopLeadRequest.count({ where: requestWhere }),
    db.workshopVehicle.findMany({ where: receivedWhere, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: LIMIT, select: { ...vehicle.select, createdAt: true, customer } }),
    db.workshopVehicle.count({ where: receivedWhere }),
    listPendingDrafts(db, organizationId, null, 1),
    db.workshopQuote.findMany({ where: draftWhere, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: LIMIT, select: { id: true, folio: true, servicioTitulo: true, createdAt: true, vehicle, customer } }),
    db.workshopQuote.count({ where: draftWhere }),
    db.workshopQuote.findMany({ where: approveWhere, orderBy: [{ enviadaEn: "asc" }, { id: "asc" }], take: LIMIT, select: { id: true, folio: true, servicioTitulo: true, total: true, estado: true, aprobacionDetalle: true, enviadaEn: true, vigenciaDias: true, vehicle, customer } }),
    db.workshopQuote.count({ where: approveWhere }),
    db.workshopWorkOrder.findMany({ where: shopWhere, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: LIMIT, select: { id: true, folio: true, estado: true, updatedAt: true, diagnostico: true, nivelCombustible: true, checklistRecepcion: true, kilometrajeIngreso: true, motivoOdometro: true, quote: { select: { servicioTitulo: true, identificacionSinPlacas: true } }, photos: { select: { phase: true } }, vehicle, customer } }),
    db.workshopWorkOrder.count({ where: shopWhere }),
    db.workshopWorkOrder.findMany({ where: collectWhere, orderBy: [{ listaEn: "asc" }, { id: "asc" }], take: LIMIT, select: { id: true, quoteId: true, folio: true, estado: true, saldo: true, listaEn: true, vehicle, customer, paymentNotices: { where: { reviewedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, amount: true, method: true, advance: true, createdAt: true, reportedById: true } } } }),
    db.workshopWorkOrder.count({ where: collectWhere }),
    db.workshopWorkOrder.findMany({ where: collectionAlertsWhere(organizationId, now), select: { id: true, remindAfter: true, listaEn: true, saldo: true, estado: true } }),
    db.workshopVehicle.findMany({ where: { organizationId }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 6, select: { ...vehicle.select, customer } }),
    db.workshopCashMovement.aggregate({ where: { organizationId, tipo: "INGRESO", fecha: { gte: today.from, lt: today.to } }, _sum: { monto: true } }),
    db.workshopSettings.findUnique({ where: { organizationId }, select: { cajaAbiertaEn: true, cajaCerradaEn: true } }),
  ]);

  const reporterIds = [...new Set(collect.flatMap((o) => o.paymentNotices.map((n) => n.reportedById)))];
  const reporters = new Map((reporterIds.length ? await db.user.findMany({ where: { organizationId, id: { in: reporterIds } }, select: { id: true, name: true, email: true } }) : []).map((u) => [u.id, u.name || u.email]));
  const dueIds = new Set(due.filter((o) => o.estado === "LISTA_PARA_ENTREGA" && o.saldo.gt(0) && !!o.listaEn && now.getTime() - o.listaEn.getTime() >= DAY_MS && (!o.remindAfter || o.remindAfter <= now)).map((o) => o.id));
  const queued: QuoteRow[] = [
    ...requests.map((r) => ({ key: "r" + r.id, kind: "request" as const, ...boardCar({ ...r, vin: null }, r.lead, es), detail: r.servicioFalla, since: r.createdAt.toISOString(), href: `${base}/quotes/new?requestId=${r.id}` })),
    ...received.map((v) => ({ key: "v" + v.id, kind: "received" as const, ...boardCar(v, v.customer, es), detail: "", since: v.createdAt.toISOString(), href: `${base}/quotes/new?vehicleId=${v.id}` })),
    ...mechanic.drafts.map((d) => ({ key: "m" + d.id, kind: "mechanic" as const, car: d.content.vehicle, plate: "", customer: d.author.name ?? "", detail: d.content.title, since: d.createdAt.toISOString(), href: `${base}/quotes/new?mechanicDraftId=${d.id}` })),
    ...drafts.map((q) => ({ key: "q" + q.id, kind: q.folio ? "send" as const : "issue" as const, ...boardCar(q.vehicle, q.customer, es), detail: q.servicioTitulo, since: q.createdAt.toISOString(), href: `${base}?tab=quotes&view=mine&quoteId=${q.id}` })),
  ].sort((a, b) => a.since.localeCompare(b.since));
  const approveRows = sent.map((q) => ({
    id: q.id, folio: q.folio ?? "", ...boardCar(q.vehicle, q.customer, es), service: q.servicioTitulo, total: q.total.toFixed(2),
    daysLeft: q.enviadaEn ? Math.ceil((q.enviadaEn.getTime() + q.vigenciaDias * DAY_MS - now.getTime()) / DAY_MS) : 0,
    approved: q.estado === "APROBADA" && !!q.aprobacionDetalle, href: `${base}?tab=quotes&view=mine&quoteId=${q.id}`,
  }));
  const open = !!settings?.cajaAbiertaEn && !settings.cajaCerradaEn;
  return {
    quote: { count: requestCount + receivedCount + mechanic.total + draftCount, rows: queued.slice(0, LIMIT) },
    approve: { count: sentCount, expiring: approveRows.filter((q) => q.daysLeft <= 2).length, rows: approveRows },
    shop: { count: shopCount, rows: shop.map((o) => {
      const has = (phase: string) => o.photos.some((p) => p.phase === phase);
      const stage = o.estado === "EN_REPARACION" ? 2 : o.estado === "RECEPCION" ? 0 : 1;
      // Las mismas condiciones que exige el servidor para avanzar la orden.
      const intakeReady = has("RECEPCION") && !!o.nivelCombustible?.trim() && completeChecklist((o.checklistRecepcion ?? {}) as Record<string, string>)
        && (o.kilometrajeIngreso !== null || !!o.motivoOdometro?.trim()) && (!!o.vehicle.placas || !!o.quote.identificacionSinPlacas);
      return { id: o.id, folio: o.folio, ...boardCar(o.vehicle, o.customer, es), detail: o.quote.servicioTitulo, stage, version: o.updatedAt.toISOString(), href: `${base}?tab=orders&orderId=${o.id}#order-${o.id}`,
        missing: stage === 0 ? (intakeReady ? null : "intake") : stage === 1 ? (o.diagnostico?.trim() ? null : "diagnosis") : (has("PROCESO") ? null : "photo") } satisfies ShopRow;
    }) },
    collect: { count: collectCount, notices: collect.reduce((n, o) => n + o.paymentNotices.length, 0), rows: collect.map((o) => {
      const ready = o.estado === "LISTA_PARA_ENTREGA";
      const hoursReady = ready && o.listaEn ? Math.floor((now.getTime() - o.listaEn.getTime()) / (DAY_MS / 24)) : null;
      return { id: o.id, quoteId: o.quoteId, folio: o.folio, ...boardCar(o.vehicle, o.customer, es), balance: o.saldo.toFixed(2), ready, hoursReady, late: hoursReady !== null && hoursReady > 48, due: dueIds.has(o.id), href: `${base}?tab=orders&orderId=${o.id}`,
        notices: o.paymentNotices.map((n) => ({ id: n.id, amount: n.amount.toFixed(2), method: n.method, advance: n.advance, at: n.createdAt.toISOString(), by: reporters.get(n.reportedById) ?? null })) };
    }) },
    recent: recent.map((v) => ({ id: v.id, ...boardCar(v, v.customer, es) })),
    incomeToday: (income._sum.monto ?? 0).toString(),
    cash: { open, overdue: open && settings!.cajaAbiertaEn! < today.from, openedAt: settings?.cajaAbiertaEn?.toISOString() ?? "" },
  };
}
