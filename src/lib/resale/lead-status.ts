import { prisma } from "@/lib/prisma";
import { fmtDate, fmtDateTime, fmtMoney, type Lang } from "./labels";

/**
 * Ronda 6: «Estado actual» de Reventa en la ficha del contacto. Las notas del CRM son eventos pasados (se vendió a
 * otra persona, compró, se deshizo la venta, apartó…) y juntas se contradicen; esto se calcula de los datos vigentes:
 * apartado activo, venta confirmada, última oferta y estado de cada producto. Nunca incluye costo, piso ni ganancia.
 */
export type ResaleLeadStatusRow = {
  inquiryId: string;
  productId: string;
  productTitle: string;
  productGone: boolean;
  tone: "blue" | "green" | "amber" | "slate";
  headline: string;
  detail: string | null;
};

export async function resaleStatusForLead(organizationId: string, leadId: string, lang: Lang = "es"): Promise<ResaleLeadStatusRow[]> {
  const es = lang !== "en";
  const inquiries = await prisma.resaleInquiry.findMany({
    where: { organizationId, leadId },
    orderBy: { lastActivityAt: "desc" },
    take: 20,
    include: {
      product: { select: { id: true, title: true, deletedAt: true, quantityOnHand: true } },
      offers: { orderBy: { createdAt: "desc" }, take: 1, select: { amount: true } },
      reservations: { where: { status: "ACTIVO" }, orderBy: { expiresAt: "asc" }, take: 1, select: { expiresAt: true, agreedPrice: true, depositMxn: true } },
    },
  });
  if (!inquiries.length) return [];
  const ids = inquiries.map((i) => i.id);
  const sales = await prisma.resaleSale.findMany({ where: { organizationId, inquiryId: { in: ids }, status: "CONFIRMADA" }, orderBy: { soldAt: "desc" }, select: { inquiryId: true, total: true, soldAt: true, paymentStatus: true } });
  // ¿El producto se lo llevó otra persona? (venta vigente de ese producto con otra interesada).
  const productIds = [...new Set(inquiries.map((i) => i.productId))];
  const otherSales = await prisma.resaleSaleItem.findMany({
    where: { organizationId, productId: { in: productIds }, sale: { status: "CONFIRMADA", OR: [{ inquiryId: null }, { inquiryId: { notIn: ids } }] } },
    select: { productId: true },
  });
  const soldToOther = new Set(otherSales.map((s) => s.productId));

  return inquiries.map((i) => {
    const hold = i.reservations[0];
    const sale = sales.find((s) => s.inquiryId === i.id);
    const offer = i.offers[0];
    const base = { inquiryId: i.id, productId: i.productId, productTitle: i.product.title, productGone: Boolean(i.product.deletedAt) };
    if (hold) {
      const parts = [
        hold.agreedPrice ? `${es ? "Precio acordado" : "Agreed price"} ${fmtMoney(hold.agreedPrice.toString(), lang)}` : null,
        hold.depositMxn && hold.depositMxn.gt(0) ? `${es ? "anticipo" : "deposit"} ${fmtMoney(hold.depositMxn.toString(), lang)}` : es ? "sin anticipo" : "no deposit",
      ].filter(Boolean);
      return { ...base, tone: "blue" as const, headline: es ? `Apartado para esta persona hasta el ${fmtDateTime(hold.expiresAt, lang)}` : `On hold for this person until ${fmtDateTime(hold.expiresAt, lang)}`, detail: parts.join(" · ") };
    }
    if (sale && i.status === "VENDIDO") {
      return { ...base, tone: "green" as const, headline: es ? `Compró el ${fmtDate(sale.soldAt, lang)} en ${fmtMoney(sale.total.toString(), lang)}` : `Bought on ${fmtDate(sale.soldAt, lang)} for ${fmtMoney(sale.total.toString(), lang)}`, detail: sale.paymentStatus === "PENDIENTE" ? (es ? "Falta cobrar." : "Payment pending.") : null };
    }
    if (i.status === "NO_COMPRO") {
      // «No compró» en Reventa = «Perdido» en el CRM (ronda 11).
      return { ...base, tone: "slate" as const, headline: es ? "No compró (Perdido en el CRM)" : "Didn't buy (Lost in CRM)", detail: i.product.deletedAt ? (es ? "El producto se borró del inventario." : "The item was deleted from stock.") : soldToOther.has(i.productId) ? (es ? "El producto se vendió a otra persona." : "The item sold to someone else.") : null };
    }
    if (i.status === "OFERTO" || offer) {
      return { ...base, tone: "amber" as const, headline: offer ? (es ? `Ofreció ${fmtMoney(offer.amount.toString(), lang)}` : `Offered ${fmtMoney(offer.amount.toString(), lang)}`) : es ? "Ofreció" : "Made an offer", detail: es ? "Sin apartado ni venta todavía." : "No hold or sale yet." };
    }
    return { ...base, tone: "amber" as const, headline: es ? "Preguntó" : "Asked", detail: es ? "Todavía no ofrece ni aparta." : "No offer or hold yet." };
  });
}
