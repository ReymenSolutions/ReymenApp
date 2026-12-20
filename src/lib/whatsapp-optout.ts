import type { Prisma } from "@prisma/client";
import { phoneKey } from "@/lib/phone";
import { prisma } from "@/lib/prisma";

// Números que pidieron BAJA, por organización. La lista manda sobre cualquier permiso: marcar una casilla con un número que
// nadie ha verificado no la levanta. Solo un mensaje desde ese mismo número (ALTA / START) lo hace.

type Db = typeof prisma | Prisma.TransactionClient;

/** Conserva también la primera ALTA. En empate prevalece ALTA. El INSERT y el
 * UPDATE condicional se ejecutan en la transacción que revoca los permisos. */
export async function recordWhatsappOpt(tx: Prisma.TransactionClient, organizationId: string, phone: string, kind: "in" | "out", at: Date): Promise<boolean> {
  const key = phoneKey(phone);
  if (!key) return false;
  const identity = { organizationId, phoneKey: key };
  const liftedAt = kind === "in" ? at : null;
  const inserted = await tx.whatsappOptOut.createMany({
    data: [{ ...identity, optedOutAt: at, liftedAt }], skipDuplicates: true,
  });
  if (inserted.count) return true;
  // PostgreSQL vuelve a evaluar el filtro al obtener el bloqueo de la fila.
  const changed = await tx.whatsappOptOut.updateMany({
    where: {
      ...identity,
      optedOutAt: kind === "in" ? { lte: at } : { lt: at },
      OR: [{ liftedAt: null }, { liftedAt: { lt: at } }],
    },
    data: kind === "in" ? { liftedAt } : { optedOutAt: at, liftedAt: null },
  });
  return changed.count > 0;
}

export async function isOptedOut(organizationId: string, phone: string | null | undefined, db: Db = prisma): Promise<boolean> {
  const key = phoneKey(phone);
  return !!key && !!(await db.whatsappOptOut.findFirst({ where: { organizationId, phoneKey: key, liftedAt: null }, select: { id: true } }));
}

/** Para listas: todas las llaves dadas de baja de la organización. */
export async function optedOutKeys(organizationId: string, db: Db = prisma): Promise<Set<string>> {
  return new Set((await db.whatsappOptOut.findMany({ where: { organizationId, liftedAt: null }, select: { phoneKey: true } })).map((row) => row.phoneKey));
}
