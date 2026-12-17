import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resaleResult, resaleShrinkLoss } from "./summary";

/**
 * Fase 3 — reportes y recomendaciones con reglas fijas y explicables (sin IA): rotación, productos detenidos,
 * ganancia por canal, métricas del piloto (spec §12), qué conviene anunciar y qué conviene volver a comprar.
 * Todo sale de datos registrados. Si no hay datos, las listas quedan vacías y la interfaz lo dice.
 */
const DAY = 86_400_000;

export type ResaleReport = Awaited<ReturnType<typeof resaleReport>>;

export async function resaleReport(orgId: string, now = new Date(), days = 30) {
  const from = new Date(now.getTime() - days * DAY);
  const to = new Date(now.getTime() + 1);
  const [settings, products, sales, replies, research, shrinkLoss] = await Promise.all([
    prisma.resaleSettings.findUnique({ where: { organizationId: orgId }, select: { minProfitMxn: true } }),
    prisma.resaleProduct.findMany({
      where: { organizationId: orgId, deletedAt: null },
      select: { id: true, title: true, sku: true, status: true, createdAt: true, quantityOnHand: true, quantityReserved: true, unitCost: true, extraCosts: true, minProfitMxn: true, prices: { where: { supersededAt: null }, select: { listPrice: true, isManual: true }, take: 1 }, research: { orderBy: { researchedAt: "desc" }, take: 1, select: { confidence: true } } },
    }),
    prisma.resaleSale.findMany({
      where: { organizationId: orgId, status: "CONFIRMADA", soldAt: { gte: from, lt: to } },
      select: { channel: true, total: true, grossProfit: true, soldAt: true, items: { select: { productId: true, quantity: true, lineProfit: true, product: { select: { title: true, createdAt: true } } } } },
    }),
    prisma.resaleSuggestedReply.groupBy({ by: ["status"], where: { organizationId: orgId, createdAt: { gte: from } }, _count: true }),
    prisma.resalePriceResearch.count({ where: { organizationId: orgId, createdAt: { gte: from } } }),
    resaleShrinkLoss(orgId, { from, to }),
  ]);

  // Rotación: días entre el alta del producto y su venta.
  const daysToSell = sales.flatMap((s) => s.items.map((i) => (s.soldAt.getTime() - i.product.createdAt.getTime()) / DAY));
  const avgDaysToSell = daysToSell.length ? daysToSell.reduce((a, b) => a + b, 0) / daysToSell.length : null;

  const withStock = products.filter((p) => p.quantityOnHand > 0 && p.status !== "PAUSADO" && p.status !== "MERMA");
  const ageDays = (p: { createdAt: Date }) => Math.floor((now.getTime() - p.createdAt.getTime()) / DAY);
  const stale14 = withStock.filter((p) => ageDays(p) >= 14 && ageDays(p) < 30).map((p) => ({ id: p.id, title: p.title, days: ageDays(p) }));
  const stale30 = withStock.filter((p) => ageDays(p) >= 30).map((p) => ({ id: p.id, title: p.title, days: ageDays(p) }));

  const zero = new Prisma.Decimal(0);
  const byChannel = new Map<string, { count: number; revenue: Prisma.Decimal; profit: Prisma.Decimal }>();
  for (const s of sales) {
    const c = byChannel.get(s.channel) ?? { count: 0, revenue: zero, profit: zero };
    byChannel.set(s.channel, { count: c.count + 1, revenue: c.revenue.plus(s.total), profit: c.profit.plus(s.grossProfit) });
  }

  // Recomendación para anunciar (regla fija): precio aprobado no manual, investigación ALTA, ≥2 piezas libres y
  // ganancia al precio publicado ≥ 2 × ganancia mínima. Spec §7.5: no anunciar piezas únicas.
  const minProfit = settings?.minProfitMxn ?? null;
  const toAdvertise = minProfit
    ? withStock
        .filter((p) => p.status === "DISPONIBLE" && p.prices[0] && !p.prices[0].isManual && p.research[0]?.confidence === "ALTA" && p.quantityOnHand - p.quantityReserved >= 2 && p.unitCost)
        .map((p) => ({ id: p.id, title: p.title, minProfit: p.minProfitMxn, profit: p.prices[0].listPrice.minus(p.unitCost!).minus(p.extraCosts) }))
        .filter((p) => p.profit.gte((p.minProfit ?? minProfit).times(2)))
        .sort((a, b) => b.profit.cmp(a.profit))
        .slice(0, 5)
        .map((p) => ({ id: p.id, title: p.title, profit: p.profit.toString() }))
    : [];

  // Volver a comprar (regla fija): productos que se vendieron en ≤14 días con ganancia positiva y hoy están agotados.
  const fast = new Map<string, { title: string; units: number; profit: Prisma.Decimal; days: number[] }>();
  for (const s of sales) for (const i of s.items) {
    const d = (s.soldAt.getTime() - i.product.createdAt.getTime()) / DAY;
    const f = fast.get(i.productId) ?? { title: i.product.title, units: 0, profit: zero, days: [] };
    fast.set(i.productId, { title: f.title, units: f.units + i.quantity, profit: f.profit.plus(i.lineProfit), days: [...f.days, d] });
  }
  const soldOut = new Set(products.filter((p) => p.status === "AGOTADO").map((p) => p.id));
  const toRestock = [...fast.entries()]
    .filter(([id, f]) => soldOut.has(id) && f.profit.gt(0) && Math.max(...f.days) <= 14)
    .map(([id, f]) => ({ id, title: f.title, units: f.units, profit: f.profit.toString(), avgDays: Math.round(f.days.reduce((a, b) => a + b, 0) / f.days.length) }))
    .slice(0, 5);

  const top = [...fast.entries()].map(([id, f]) => ({ id, title: f.title, profit: f.profit })).sort((a, b) => b.profit.cmp(a.profit)).slice(0, 5).map((x) => ({ ...x, profit: x.profit.toString() }));

  const priced = products.filter((p) => p.prices[0]);
  const verified = priced.filter((p) => !p.prices[0].isManual && p.research[0]?.confidence === "ALTA").length;
  const blocked = replies.find((r) => r.status === "BLOQUEADA")?._count ?? 0;
  const registeredInPeriod = products.filter((p) => p.createdAt >= from).length;

  return {
    days,
    revenue: sales.reduce((a, s) => a.plus(s.total), zero).toString(),
    ...resaleResult(sales.reduce((a, s) => a.plus(s.grossProfit), zero), shrinkLoss),
    salesCount: sales.length,
    avgDaysToSell: avgDaysToSell === null ? null : Math.round(avgDaysToSell * 10) / 10,
    byChannel: [...byChannel.entries()].map(([channel, v]) => ({ channel, count: v.count, revenue: v.revenue.toString(), profit: v.profit.toString() })),
    stale14,
    stale30,
    top,
    toAdvertise,
    toRestock,
    metrics: {
      productsPerWeek: Math.round((registeredInPeriod / days) * 7 * 10) / 10,
      pricedProducts: priced.length,
      verifiedPricePct: priced.length ? Math.round((verified / priced.length) * 100) : null,
      blockedMessages: blocked,
      priceChecks: research,
    },
    minProfitSet: minProfit !== null,
  };
}
