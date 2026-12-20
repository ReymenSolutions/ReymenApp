import type { Prisma } from "@prisma/client";
import { phoneKey } from "@/lib/phone";
import { prisma } from "@/lib/prisma";

// Números que pidieron BAJA, por organización. La lista manda sobre cualquier permiso: marcar una casilla con un número que
// nadie ha verificado no la levanta. Solo un mensaje desde ese mismo número (ALTA / START) lo hace.

type Db = typeof prisma | Prisma.TransactionClient;

/** `at`: cuándo lo pidió. Una BAJA atrasada no pisa un ALTA posterior. Devuelve si la baja queda vigente. */
export async function recordOptOut(db: Db, organizationId: string, phone: string, at: Date): Promise<boolean> {
  const key = phoneKey(phone);
  if (!key) return false;
  const row = await db.whatsappOptOut.findUnique({ where: { organizationId_phoneKey: { organizationId, phoneKey: key } } });
  if (row?.liftedAt && row.liftedAt >= at) return false;
  if (row) await db.whatsappOptOut.update({ where: { id: row.id }, data: { optedOutAt: at, liftedAt: null } });
  else await db.whatsappOptOut.create({ data: { organizationId, phoneKey: key, optedOutAt: at } });
  return true;
}

export async function liftOptOut(db: Db, organizationId: string, phone: string, at: Date): Promise<void> {
  const key = phoneKey(phone);
  if (key) await db.whatsappOptOut.updateMany({ where: { organizationId, phoneKey: key, liftedAt: null, optedOutAt: { lte: at } }, data: { liftedAt: at } });
}

export async function isOptedOut(organizationId: string, phone: string | null | undefined, db: Db = prisma): Promise<boolean> {
  const key = phoneKey(phone);
  return !!key && !!(await db.whatsappOptOut.findFirst({ where: { organizationId, phoneKey: key, liftedAt: null }, select: { id: true } }));
}

/** Para listas: todas las llaves dadas de baja de la organización. */
export async function optedOutKeys(organizationId: string, db: Db = prisma): Promise<Set<string>> {
  return new Set((await db.whatsappOptOut.findMany({ where: { organizationId, liftedAt: null }, select: { phoneKey: true } })).map((row) => row.phoneKey));
}
