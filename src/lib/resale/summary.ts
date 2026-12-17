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

/** A correction removes the original damage from its reporting period, like a cancelled sale. */
export async function resaleShrinkLoss(orgId: string, { from, to }: { from: Date; to: Date }) {
  const [row] = await prisma.$queryRaw<{ total: Prisma.Decimal }[]>`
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

export function resaleResult(profit: Prisma.Decimal, shrinkLoss: Prisma.Decimal) {
  return { profit: profit.toString(), shrinkLoss: shrinkLoss.toString(), netProfit: profit.minus(shrinkLoss).toString() };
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
  const shrinkLoss = await resaleShrinkLoss(orgId, opts);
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
    ...resaleResult(totals.profit, shrinkLoss),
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
