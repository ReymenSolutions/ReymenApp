import type { Prisma } from "@prisma/client";

export const DAY_MS = 24 * 60 * 60 * 1000;

export function collectionAlertsWhere(
  organizationId: string,
  now: Date,
): Prisma.WorkshopWorkOrderWhereInput {
  return {
    organizationId,
    OR: [
      { paymentNotices: { some: { reviewedAt: null } } },
      {
        estado: "LISTA_PARA_ENTREGA",
        listaEn: { lt: new Date(now.getTime() - 2 * DAY_MS) },
      },
      {
        estado: "LISTA_PARA_ENTREGA",
        saldo: { gt: 0 },
        listaEn: { lte: new Date(now.getTime() - DAY_MS) },
        OR: [{ remindAfter: null }, { remindAfter: { lte: now } }],
      },
    ],
  };
}
