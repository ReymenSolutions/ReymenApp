import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Db = typeof prisma | Prisma.TransactionClient;

export type ProfitItem = { tipo: "REFACCION" | "MANO_DE_OBRA" | "SERVICIO"; cantidad: Dec; importeNeto: Dec; costoUnitarioNeto: Dec | null };
export type ProfitIssue = { partId: string; tipo: "SALIDA_ORDEN" | "DEVOLUCION"; cantidad: Dec; costoUnitarioNeto: Dec; createdAt: Date };
export type ProfitPurchase = { partId: string; cantidad: Dec; costoUnitarioNeto: Dec; createdAt: Date };

export type OrderProfit = {
  /** Lo cobrado sin IVA: líneas de la orden, o el importe acordado si se canceló. */
  ingresoNeto: Dec;
  /** Costo capturado en las líneas (lo que se estimó al cotizar). Null si alguna línea no tiene costo. */
  costoEstimado: Dec | null;
  utilidadEstimada: Dec | null;
  /** Refacciones que salieron del inventario, valuadas al costo promedio de compra a la fecha de salida. */
  costoRealRefacciones: Dec;
  /** Mano de obra y servicios: no hay un costo real registrado, se usa el capturado en la línea. */
  costoOtros: Dec;
  utilidadReal: Dec;
  /** Salidas de refacciones sin ninguna compra previa: se valúan con el costo de la línea/catálogo. */
  salidasSinCompra: number;
  /** Líneas de mano de obra o servicio sin costo capturado (cuentan como 0). */
  lineasSinCosto: number;
};

const money = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);

/** Costo promedio ponderado de las compras de una refacción registradas hasta `at`. */
export function averagePurchaseCost(purchases: ProfitPurchase[], partId: string, at: Date): Dec | null {
  let qty = new D(0), total = new D(0);
  for (const p of purchases) {
    if (p.partId !== partId || p.createdAt > at) continue;
    qty = qty.plus(p.cantidad);
    total = total.plus(p.cantidad.mul(p.costoUnitarioNeto));
  }
  return qty.gt(0) ? total.div(qty) : null;
}

/**
 * Utilidad real de una orden. Las refacciones se toman de los movimientos de inventario
 * (salidas menos devoluciones) al costo promedio de compra, no del costo estimado en la cotización.
 */
export function orderProfit(input: {
  items: ProfitItem[];
  issues: ProfitIssue[];
  purchases: ProfitPurchase[];
  cancelada?: boolean;
  importeCancelacion?: Dec | null;
}): OrderProfit {
  const ingresoNeto = input.cancelada
    ? input.importeCancelacion ?? new D(0)
    : input.items.reduce((s, i) => s.plus(i.importeNeto), new D(0));

  const costoEstimado = input.items.every((i) => i.costoUnitarioNeto !== null)
    ? money(input.items.reduce((s, i) => s.plus(i.cantidad.mul(i.costoUnitarioNeto!)), new D(0)))
    : null;

  let costoRealRefacciones = new D(0), salidasSinCompra = 0;
  for (const m of input.issues) {
    const avg = averagePurchaseCost(input.purchases, m.partId, m.createdAt);
    if (avg === null && m.tipo === "SALIDA_ORDEN") salidasSinCompra++;
    const value = m.cantidad.mul(avg ?? m.costoUnitarioNeto);
    costoRealRefacciones = m.tipo === "SALIDA_ORDEN" ? costoRealRefacciones.plus(value) : costoRealRefacciones.minus(value);
  }
  costoRealRefacciones = money(D.max(costoRealRefacciones, 0));

  let costoOtros = new D(0), lineasSinCosto = 0;
  for (const i of input.items) {
    if (i.tipo === "REFACCION") continue;
    if (i.costoUnitarioNeto === null) { lineasSinCosto++; continue; }
    costoOtros = costoOtros.plus(i.cantidad.mul(i.costoUnitarioNeto));
  }
  costoOtros = money(costoOtros);

  return {
    ingresoNeto: money(ingresoNeto),
    costoEstimado,
    utilidadEstimada: costoEstimado === null ? null : money(ingresoNeto).minus(costoEstimado),
    costoRealRefacciones,
    costoOtros,
    utilidadReal: money(ingresoNeto).minus(costoRealRefacciones).minus(costoOtros),
    salidasSinCompra,
    lineasSinCosto,
  };
}

/** Carga en lote los datos de varias órdenes (de una sola organización) y calcula su utilidad. */
export async function loadOrderProfits(db: Db, organizationId: string, orderIds: string[]): Promise<Map<string, OrderProfit>> {
  const result = new Map<string, OrderProfit>();
  if (!orderIds.length) return result;
  const orders = await db.workshopWorkOrder.findMany({
    where: { organizationId, id: { in: orderIds } },
    select: {
      id: true, estado: true, importeAcordadoCancelacion: true,
      items: { select: { tipo: true, cantidad: true, importeNeto: true, costoUnitarioNeto: true } },
      inventoryMovements: { where: { tipo: { in: ["SALIDA_ORDEN", "DEVOLUCION"] } }, select: { partId: true, tipo: true, cantidad: true, costoUnitarioNeto: true, createdAt: true } },
    },
  });
  const partIds = [...new Set(orders.flatMap((o) => o.inventoryMovements.map((m) => m.partId)))];
  const purchases = partIds.length
    ? await db.workshopInventoryMovement.findMany({
        where: { organizationId, tipo: "ENTRADA_COMPRA", partId: { in: partIds } },
        select: { partId: true, cantidad: true, costoUnitarioNeto: true, createdAt: true },
      })
    : [];
  for (const o of orders) {
    result.set(o.id, orderProfit({
      items: o.items,
      issues: o.inventoryMovements as ProfitIssue[],
      purchases,
      cancelada: o.estado === "CANCELADA",
      importeCancelacion: o.importeAcordadoCancelacion,
    }));
  }
  return result;
}
