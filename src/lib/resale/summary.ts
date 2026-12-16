import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Resumen para la pantalla «Hoy» (spec §10). Todo sale de ventas y productos registrados; la ganancia la
 * calcula Reymen (precio − costo − gastos), la usuaria no captura fórmulas. Sin datos inventados: si no hay
 * ventas, los totales son 0 y la interfaz lo dice.
 */
export function dayRange(now: Date, timeZone = "America/Monterrey") {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  // Medianoche local → UTC usando el desfase del momento.
  const local = new Date(`${parts}T00:00:00Z`);
  const offsetMs = new Date(now.toLocaleString("en-US", { timeZone })).getTime() - new Date(now.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  const start = new Date(local.getTime() - offsetMs);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

export function recentSalesSummary(orgId: string, now = new Date()) {
  const from = new Date(dayRange(now).start.getTime() - 6 * 86_400_000);
  return resaleSummary(orgId, { from, to: new Date(now.getTime() + 60_000) });
}

export async function resaleSummary(orgId: string, opts: { from: Date; to: Date }) {
  const sales = await prisma.resaleSale.findMany({
    where: { organizationId: orgId, status: "CONFIRMADA", soldAt: { gte: opts.from, lt: opts.to } },
    select: { total: true, grossProfit: true, paymentStatus: true, channel: true, items: { select: { quantity: true } } },
  });
  const zero = new Prisma.Decimal(0);
  const totals = sales.reduce(
    (acc, s) => ({
      revenue: acc.revenue.plus(s.total),
      profit: acc.profit.plus(s.grossProfit),
      pending: s.paymentStatus === "PENDIENTE" ? acc.pending.plus(s.total) : acc.pending,
      units: acc.units + s.items.reduce((n, i) => n + i.quantity, 0),
    }),
    { revenue: zero, profit: zero, pending: zero, units: 0 },
  );
  const byChannel = new Map<string, { count: number; revenue: Prisma.Decimal }>();
  for (const s of sales) {
    const c = byChannel.get(s.channel) ?? { count: 0, revenue: zero };
    byChannel.set(s.channel, { count: c.count + 1, revenue: c.revenue.plus(s.total) });
  }
  // Cierre: lo que costaron las piezas dañadas o perdidas en el periodo (no es ganancia: se muestra aparte).
  const shrinks = await prisma.resaleMovement.findMany({
    where: { organizationId: orgId, type: "MERMA", createdAt: { gte: opts.from, lt: opts.to } },
    select: { onHandDelta: true, product: { select: { unitCost: true, extraCosts: true } } },
  });
  const shrinkLoss = shrinks.reduce((acc, m) => acc.plus((m.product.unitCost ?? zero).plus(m.product.extraCosts).times(Math.abs(m.onHandDelta))), zero);
  const [available, withoutPrice, reserved, expiringSoon, marketplaceTasks, escalatedOffers] = await Promise.all([
    prisma.resaleProduct.count({ where: { organizationId: orgId, deletedAt: null, status: "DISPONIBLE" } }),
    prisma.resaleProduct.count({ where: { organizationId: orgId, deletedAt: null, status: { in: ["BORRADOR", "PRECIO_PENDIENTE"] } } }),
    prisma.resaleReservation.count({ where: { organizationId: orgId, status: "ACTIVO" } }),
    prisma.resaleReservation.count({ where: { organizationId: orgId, status: "ACTIVO", expiresAt: { lte: new Date(Date.now() + 3 * 3_600_000) } } }),
    prisma.resaleChannelListing.count({ where: { organizationId: orgId, needsManualUpdate: true, product: { deletedAt: null } } }),
    // Misma regla que la pestaña Interesados: solo ofertas de interesados activos de productos que siguen existiendo.
    prisma.resaleOffer.count({ where: { organizationId: orgId, status: "ESCALADA", product: { deletedAt: null }, inquiry: { status: { in: ["INTERESADO", "OFERTO", "APARTADO"] } } } }),
  ]);
  return {
    salesCount: sales.length,
    units: totals.units,
    revenue: totals.revenue.toString(),
    profit: totals.profit.toString(),
    pendingPayments: totals.pending.toString(),
    shrinkLoss: shrinkLoss.toString(),
    netProfit: totals.profit.minus(shrinkLoss).toString(),
    byChannel: [...byChannel.entries()].map(([channel, v]) => ({ channel, count: v.count, revenue: v.revenue.toString() })),
    available,
    withoutPrice,
    reserved,
    expiringSoon,
    marketplaceTasks,
    escalatedOffers,
  };
}
