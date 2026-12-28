import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type Db = typeof prisma | Prisma.TransactionClient;

/** Suma firmada por refacción: las salidas restan; entradas, devoluciones y ajustes (con signo) suman. */
function signed(rows: { partId: string; tipo: string; _sum: { cantidad: Prisma.Decimal | null } }[]) {
  const stock = new Map<string, Prisma.Decimal>();
  for (const row of rows) {
    const qty = row._sum.cantidad ?? new Prisma.Decimal(0);
    stock.set(row.partId, (stock.get(row.partId) ?? new Prisma.Decimal(0)).plus(row.tipo === "SALIDA_ORDEN" ? qty.neg() : qty));
  }
  return stock;
}

/** Existencia derivada, calculada en la base (SUM por tipo) en vez de traer cada movimiento. */
export async function workshopStock(db: Db, organizationId: string, partId: string): Promise<Prisma.Decimal> {
  const rows = await db.workshopInventoryMovement.groupBy({ by: ["partId", "tipo"], where: { organizationId, partId }, _sum: { cantidad: true } });
  return signed(rows).get(partId) ?? new Prisma.Decimal(0);
}

/** Existencias de varias refacciones en una sola consulta. */
export async function workshopStocks(db: Db, organizationId: string, partIds: string[]): Promise<Map<string, Prisma.Decimal>> {
  if (!partIds.length) return new Map();
  const rows = await db.workshopInventoryMovement.groupBy({ by: ["partId", "tipo"], where: { organizationId, partId: { in: partIds } }, _sum: { cantidad: true } });
  return signed(rows);
}
