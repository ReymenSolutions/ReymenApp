import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dayRangeIn } from "@/lib/crm-today";

/**
 * Resumen para la pantalla «Hoy» (spec §10). Todo sale de ventas y productos registrados; la ganancia la
 * calcula Reymen (precio − costo − gastos), la usuaria no captura fórmulas. Sin datos inventados: si no hay
 * ventas, los totales son 0 y la interfaz lo dice.
 */
const DAY = 86_400_000;
const TIME_ZONE = "America/Monterrey";

export function resalePeriod(days: number, now = new Date()) {
  const { end } = dayRangeIn(TIME_ZONE, now);
  const { start } = dayRangeIn(TIME_ZONE, new Date(now.getTime() - (days - 1) * DAY));
  return { from: start, to: end };
}

export function recentSalesSummary(orgId: string, now = new Date()) {
  return resaleSummary(orgId, resalePeriod(7, now));
}

/** A correction removes the original damage from its reporting period, like a cancelled sale. */
export async function resaleShrinkLoss(orgId: string, { from, to }: { from: Date; to: Date }, db: Prisma.TransactionClient) {
  const [row] = await db.$queryRaw<{ total: Prisma.Decimal }[]>`
    SELECT COALESCE(SUM(m."lossAmount"), 0) AS total
    FROM "ResaleMovement" AS m
    WHERE m."organizationId" = ${orgId} AND m.type = 'MERMA'
      AND m."createdAt" >= ${from} AND m."createdAt" < ${to}
      AND NOT EXISTS (
        SELECT 1 FROM "ResaleMovement" AS restored
        WHERE restored."organizationId" = m."organizationId" AND restored."productId" = m."productId"
          AND restored."refType" = 'MERMA_DESHECHA' AND restored."refId" = m.id
      )`;
  return row.total;
}

export async function resaleFinancials(orgId: string, period: { from: Date; to: Date }) {
  return prisma.$transaction(async (tx) => {
    const where = { organizationId: orgId, soldAt: { gte: period.from, lt: period.to } };
    const [sales, damage, returns] = await Promise.all([
      tx.resaleSale.aggregate({ where: { ...where, status: "CONFIRMADA" }, _sum: { grossProfit: true } }),
      resaleShrinkLoss(orgId, period, tx),
      tx.resaleSale.aggregate({
        where: { ...where, status: "CANCELADA", cancelReason: { contains: "devol", mode: "insensitive" } },
        _sum: { total: true },
      }),
    ]);
    const profit = sales._sum.grossProfit ?? new Prisma.Decimal(0);
    // Las devoluciones quitan la venta completa de su periodo original. El importe es informativo.
    return {
      profit: profit.toString(),
      shrinkLoss: damage.toString(),
      returns: returns._sum.total?.toString() ?? "0",
      netProfit: profit.minus(damage).toString(),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function resaleSummary(orgId: string, opts: { from: Date; to: Date }) {
  const sales = await prisma.resaleSale.findMany({
    where: { organizationId: orgId, status: "CONFIRMADA", soldAt: { gte: opts.from, lt: opts.to } },
    select: { total: true, paymentStatus: true, channel: true, items: { select: { quantity: true } } },
  });
  const zero = new Prisma.Decimal(0);
  const totals = sales.reduce(
    (acc, s) => ({
      revenue: acc.revenue.plus(s.total),
      pending: s.paymentStatus === "PENDIENTE" ? acc.pending.plus(s.total) : acc.pending,
      units: acc.units + s.items.reduce((n, i) => n + i.quantity, 0),
    }),
    { revenue: zero, pending: zero, units: 0 },
  );
  const byChannel = new Map<string, { count: number; revenue: Prisma.Decimal }>();
  for (const s of sales) {
    const c = byChannel.get(s.channel) ?? { count: 0, revenue: zero };
    byChannel.set(s.channel, { count: c.count + 1, revenue: c.revenue.plus(s.total) });
  }
  const [financials, available, withoutPrice, reserved, expiringSoon, marketplaceTasks, escalatedOffers] = await Promise.all([
    resaleFinancials(orgId, opts),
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
    ...financials,
    pendingPayments: totals.pending.toString(),
    byChannel: [...byChannel.entries()].map(([channel, v]) => ({ channel, count: v.count, revenue: v.revenue.toString() })),
    available,
    withoutPrice,
    reserved,
    expiringSoon,
    marketplaceTasks,
    escalatedOffers,
  };
}
