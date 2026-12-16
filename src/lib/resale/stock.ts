import { prisma } from "@/lib/prisma";
import { tr, type Lang } from "./labels";

export async function pieceCounts(organizationId: string, ids: string[]) {
  if (!ids.length) return new Map<string, { sold: number; lost: number }>();
  const [sales, movements] = await Promise.all([
    prisma.resaleSaleItem.groupBy({ by: ["productId"], where: { organizationId, productId: { in: ids }, sale: { status: "CONFIRMADA" } }, _sum: { quantity: true } }),
    prisma.resaleMovement.groupBy({ by: ["productId"], where: { organizationId, productId: { in: ids }, OR: [{ type: "MERMA" }, { refType: "MERMA_DESHECHA" }] }, _sum: { onHandDelta: true } }),
  ]);
  const sold = new Map(sales.map((row) => [row.productId, row._sum.quantity ?? 0]));
  const lost = new Map(movements.map((row) => [row.productId, Math.max(0, -(row._sum.onHandDelta ?? 0))]));
  return new Map(ids.map((id) => [id, { sold: sold.get(id) ?? 0, lost: lost.get(id) ?? 0 }]));
}

export function pieceBreakdown(lang: Lang, onHand: number, held: number, { sold, lost } = { sold: 0, lost: 0 }) {
  const t = tr(lang);
  const available = onHand - held;
  const total = onHand + sold + lost;
  return [
    t(`${available} disponible${available === 1 ? "" : "s"}`, `${available} available`),
    held > 0 && t(`${held} apartada${held === 1 ? "" : "s"}`, `${held} held`),
    sold > 0 && t(`${sold} vendida${sold === 1 ? "" : "s"}`, `${sold} sold`),
    lost > 0 && t(`${lost} dañada${lost === 1 ? "" : "s"} o perdida${lost === 1 ? "" : "s"}`, `${lost} damaged or lost`),
  ].filter(Boolean).join(" · ") + t(` de ${total}`, ` of ${total}`);
}
