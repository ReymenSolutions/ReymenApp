import type { Prisma } from "@prisma/client";
import { billingAccess } from "./billing-access";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { getPlan, monthlyPriceMxn } from "@/lib/plans";
import { UserError } from "@/lib/user-error";

// ─── Cobro de la suscripción mensual ─────────────────────────────────────────────────────────────────────────────
// Funciona SIN Stripe: `Organization.billingPeriodEnd` es "pagado hasta" (próximo vencimiento) y cada pago —registrado por un
// admin (transferencia, efectivo…) o por el webhook de Stripe— lo recorre un mes. Con billingPeriodEnd nulo el cliente no se
// factura por aquí: no hay avisos ni estado de pago. El acceso se suspende al cumplirse tres días de gracia, sin cambiar los módulos contratados.

const DAY = 86_400_000;
/** Aviso previo: faltan 7, 3 y 1 días. Después de vencer: aviso de gracia y suspensión a las 72 horas. */
export type NoticeKind = "D7" | "D3" | "D1" | "OVERDUE" | "OVERDUE_5" | "SUSPENDED";
export type BillingState = "NONE" | "ACTIVE" | "DUE_SOON" | "OVERDUE";

export type BillingStatus = {
  state: BillingState;
  suspendAt: Date | null;
  suspended: boolean;
  dueAt: Date | null;
  /** Días que faltan (redondeado hacia arriba; 0 o negativo = ya venció). */
  daysLeft: number | null;
  /** Días de atraso (0 si no ha vencido). */
  daysOver: number;
};

export function billingStatus(periodEnd: Date | null, now: Date = new Date()): BillingStatus {
  if (!periodEnd) return { ...billingAccess(periodEnd, now), state: "NONE", dueAt: null, daysLeft: null, daysOver: 0 };
  const diff = periodEnd.getTime() - now.getTime();
  if (diff < 0) return { ...billingAccess(periodEnd, now), state: "OVERDUE", dueAt: periodEnd, daysLeft: Math.ceil(diff / DAY), daysOver: Math.floor(-diff / DAY) };
  const daysLeft = Math.ceil(diff / DAY);
  return { ...billingAccess(periodEnd, now), state: daysLeft <= 7 ? "DUE_SOON" : "ACTIVE", dueAt: periodEnd, daysLeft, daysOver: 0 };
}

/** El aviso que corresponde ahora (solo el vigente, para no inundar si el cron estuvo parado). */
export function noticeKindFor(status: BillingStatus): NoticeKind | null {
  if (status.suspended) return "SUSPENDED";
  if (status.state === "OVERDUE") return status.daysOver >= 5 ? "OVERDUE_5" : "OVERDUE";
  if (status.state !== "DUE_SOON" || status.daysLeft === null) return null;
  return status.daysLeft <= 1 ? "D1" : status.daysLeft <= 3 ? "D3" : "D7";
}

/** Suma meses de calendario conservando el día (31 de enero + 1 mes = 28/29 de febrero). */
export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export const PAYMENT_METHODS = ["STRIPE", "TRANSFER", "CASH", "OTHER"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// Guardar el vínculo en la misma transacción que lo retira o sustituye.
// No usar logAudit aquí: un fallo de escritura debe deshacer el cambio.
export async function archiveBinding(tx: Prisma.TransactionClient, organizationId: string, subscriptionId: string) {
  await tx.auditLog.create({ data: {
    organizationId, action: "billing.subscription_verified", resource: "StripeSubscription", resourceId: subscriptionId,
  } });
}

export type RecordPaymentInput = {
  amountMxn: number;
  method: PaymentMethod;
  stripeBinding?: { subscriptionId: string; customerId: string; eventAt: Date; /** Guardada que Stripe confirmó que ya no cobra. */ replaces?: string | null };
  /** Meses que cubre el pago (1 por defecto). Ignorado si se manda `periodEnd`. */
  months?: number;
  /** Vencimiento resultante cuando el pagador ya lo sabe (Stripe manda el fin de periodo). */
  periodEnd?: Date;
  externalRef?: string | null;
  note?: string | null;
  recordedById?: string | null;
  now?: Date;
};

/**
 * Registra un pago y recorre el vencimiento. Un pago antes de tiempo suma al vencimiento actual (no se pierde lo ya pagado);
 * un pago de un cliente vencido cuenta desde hoy. Con la misma `externalRef` no se registra dos veces.
 */
export async function recordPayment(organizationId: string, input: RecordPaymentInput): Promise<{ applied: boolean; periodEnd: Date }> {
  const now = input.now ?? new Date();
  const months = input.months ?? 1;
  if (!Number.isFinite(input.amountMxn) || input.amountMxn < 0) throw new UserError("Revisa el monto del pago");
  if (!input.periodEnd && (!Number.isInteger(months) || months < 1 || months > 24)) throw new UserError("Los meses del pago no son válidos");

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${organizationId} FOR UPDATE`;
    const org = await tx.organization.findUnique({ where: { id: organizationId }, select: { billingPeriodEnd: true, stripeCustomerId: true, stripeSubscriptionId: true, stripeEventAt: true } });
    if (!org) throw new UserError("Cliente no encontrado");
    const externalRef = input.externalRef?.trim() || null;
    if (externalRef) {
      const dup = await tx.billingPayment.findUnique({ where: { organizationId_externalRef: { organizationId, externalRef } }, select: { periodEnd: true } });
      if (dup) return { applied: false, periodEnd: dup.periodEnd };
    }
    // Dos primeras facturas simultáneas no pueden reservar suscripciones distintas.
    const binding = input.stripeBinding;
    if (binding) {
      // Si llegó una baja mientras se consultaba a Stripe, el reintento debe leerla antes de volver a ligar.
      if (org.stripeCustomerId !== binding.customerId ||
          (org.stripeSubscriptionId !== binding.subscriptionId && org.stripeSubscriptionId !== (binding.replaces ?? null))) {
        throw new Error("Stripe binding changed while processing");
      }
      if (org.stripeSubscriptionId !== binding.subscriptionId) {
        if (!org.stripeSubscriptionId && org.stripeEventAt && org.stripeEventAt > binding.eventAt) throw new Error("Stale Stripe binding");
        if (org.stripeSubscriptionId) await archiveBinding(tx, organizationId, org.stripeSubscriptionId);
        await tx.organization.update({ where: { id: organizationId }, data: { stripeSubscriptionId: binding.subscriptionId } });
      }
    }
    const current = org.billingPeriodEnd;
    const start = current && current > now ? current : now;
    const periodEnd = input.periodEnd ?? addMonths(start, months);
    await tx.billingPayment.create({
      data: { organizationId, amountMxn: input.amountMxn, method: input.method, periodStart: start, periodEnd, externalRef, note: input.note?.trim() || null, recordedById: input.recordedById ?? null },
    });
    // Un pago nunca acorta lo ya pagado (p. ej. un reintento antiguo de Stripe).
    if (!current || periodEnd > current) await tx.organization.update({ where: { id: organizationId }, data: { billingPeriodEnd: periodEnd } });
    return { applied: true, periodEnd: !current || periodEnd > current ? periodEnd : current };
  });
}

/** Fija (o quita, con null) el próximo vencimiento de un cliente. Es la forma de dar de alta a alguien en el cobro. */
export async function setBillingDueDate(organizationId: string, dueAt: Date | null, adminId: string, reason: string) {
  const before = await prisma.organization.findUnique({ where: { id: organizationId }, select: { billingPeriodEnd: true } });
  if (!before) throw new UserError("Cliente no encontrado");
  await prisma.organization.update({ where: { id: organizationId }, data: { billingPeriodEnd: dueAt } });
  await logAudit({ organizationId, userId: adminId, action: "billing.due_date", resource: "Organization", resourceId: organizationId, metadata: { from: before.billingPeriodEnd?.toISOString() ?? null, to: dueAt?.toISOString() ?? null, reason } });
}

export type BillingView = BillingStatus & {
  amountMxn: number;
  stripeSubscription: boolean;
  stripeSubscriptionStatus: string | null;
  payments: { id: string; amountMxn: number; method: string; periodEnd: Date; createdAt: Date; note: string | null; externalRef: string | null }[];
};

export async function getBillingView(organizationId: string, now: Date = new Date()): Promise<BillingView> {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { plan: true, billingPeriodEnd: true, customMonthlyPriceMxn: true, stripeSubscriptionStatus: true } });
  const [plan, payments] = await Promise.all([
    getPlan(org.plan),
    prisma.billingPayment.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" }, take: 6 }),
  ]);
  return {
    ...billingStatus(org.billingPeriodEnd, now),
    amountMxn: monthlyPriceMxn(plan, org.customMonthlyPriceMxn !== null ? Number(org.customMonthlyPriceMxn) : null),
    stripeSubscription: org.stripeSubscriptionStatus === "active" || org.stripeSubscriptionStatus === "trialing",
    stripeSubscriptionStatus: org.stripeSubscriptionStatus,
    payments: payments.map((p) => ({ id: p.id, amountMxn: Number(p.amountMxn), method: p.method, periodEnd: p.periodEnd, createdAt: p.createdAt, note: p.note, externalRef: p.externalRef })),
  };
}
