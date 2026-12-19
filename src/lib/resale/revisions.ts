import type { Prisma } from "@prisma/client";
import { UserError } from "@/lib/user-error";

export type ResaleRevision =
  | { kind: "product"; id: string; version: number; title: string; description: string | null; status: string; deleted: boolean; quantity: number; reserved: number; list: string | null; floor: string | null; cost: string | null; extraCosts: string; minProfit: string | null }
  | { kind: "inquiry"; id: string; version: number; name: string | null; status: string; offer: string | null; agreedPrice: string | null }
  | { kind: "sale"; id: string; version: number; folio: string; status: string; paymentStatus: string; total: string };

export class ResaleRevisionConflict extends Error {
  constructor(public current: ResaleRevision) {
    super("Esto cambió en otro lado. Revisa el texto nuevo antes de guardar");
  }
}

type Tx = Prisma.TransactionClient;

export async function lockProduct(tx: Tx, orgId: string, id: string, version?: number) {
  await tx.$queryRaw`SELECT id FROM "ResaleProduct" WHERE id = ${id} AND "organizationId" = ${orgId} FOR UPDATE`;
  const p = await tx.resaleProduct.findFirst({ where: { id, organizationId: orgId } });
  if (!p) throw new UserError("Producto no encontrado");
  if (version !== undefined && version !== p.version) {
    const price = await tx.resaleApprovedPrice.findFirst({ where: { organizationId: orgId, productId: id, supersededAt: null }, orderBy: { approvedAt: "desc" } });
    throw new ResaleRevisionConflict({
      kind: "product", id, version: p.version, title: p.title, description: p.description,
      status: p.status, deleted: Boolean(p.deletedAt), quantity: p.quantityOnHand, reserved: p.quantityReserved,
      list: price?.listPrice.toString() ?? null, floor: price?.floorPrice.toString() ?? null,
      cost: p.unitCost?.toString() ?? null, extraCosts: p.extraCosts.toString(), minProfit: p.minProfitMxn?.toString() ?? null,
    });
  }
  if (p.deletedAt) throw new UserError("Producto no encontrado");
  return p;
}

export async function lockInquiry(tx: Tx, orgId: string, productId: string, id: string, version?: number) {
  await tx.$queryRaw`SELECT id FROM "ResaleInquiry" WHERE id = ${id} AND "organizationId" = ${orgId} AND "productId" = ${productId} FOR UPDATE`;
  const q = await tx.resaleInquiry.findFirst({ where: { id, organizationId: orgId, productId } });
  if (!q) throw new UserError("Interesado no encontrado");
  if (version !== undefined && version !== q.version) {
    const last = await tx.resaleOffer.findFirst({ where: { organizationId: orgId, inquiryId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    throw new ResaleRevisionConflict({
      kind: "inquiry", id, version: q.version, name: q.contactName, status: q.status,
      offer: last?.amount.toString() ?? null, agreedPrice: last?.agreedPrice?.toString() ?? null,
    });
  }
  return q;
}

export async function lockSale(tx: Tx, orgId: string, id: string, version?: number) {
  await tx.$queryRaw`SELECT id FROM "ResaleSale" WHERE id = ${id} AND "organizationId" = ${orgId} FOR UPDATE`;
  const sale = await tx.resaleSale.findFirst({ where: { id, organizationId: orgId } });
  if (!sale) throw new UserError("Venta no encontrada");
  if (version !== undefined && version !== sale.version) {
    throw new ResaleRevisionConflict({
      kind: "sale", id, version: sale.version, folio: sale.folio,
      status: sale.status, paymentStatus: sale.paymentStatus, total: sale.total.toString(),
    });
  }
  return sale;
}
