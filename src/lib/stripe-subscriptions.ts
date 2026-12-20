import type Stripe from "stripe";
import { notifyAdmins } from "./admin-notifications";
import { logAudit } from "./audit";
import { prisma } from "./prisma";
import { plansForPriceId } from "./stripe";

// A quién y a qué plan corresponde una suscripción de Stripe, y los avisos a administración cuando algo no cuadra.

export type SubscriptionPrice =
  /** Precio pactado con esta organización. */
  | { kind: "contract" }
  | { kind: "plan"; plan: string }
  /** Precio pactado con OTRA organización. */
  | { kind: "foreign"; priceId: string }
  | { kind: "unknown"; priceId: string; reason: string };

export async function resolveSubscriptionPrice(organizationId: string, subscription: Stripe.Subscription): Promise<SubscriptionPrice> {
  const items = subscription.items.data;
  const priceId = items[0]?.price.id ?? "";
  const contract = priceId ? await prisma.stripeContractPrice.findUnique({ where: { stripePriceId: priceId } }) : null;
  if (contract && contract.organizationId !== organizationId) return { kind: "foreign", priceId };
  if (items.length !== 1) return { kind: "unknown", priceId, reason: `la suscripción tiene ${items.length} conceptos en lugar de uno` };
  if (contract) return { kind: "contract" };
  const plans = await plansForPriceId(priceId);
  if (plans.length === 1) return { kind: "plan", plan: plans[0] };
  return { kind: "unknown", priceId, reason: plans.length ? `el precio es o fue de varios planes (${plans.join(", ")})` : "el precio no es ni fue de ningún plan" };
}

/** Estados en los que Stripe cobra o va a cobrar cada mes. */
const CHARGING = ["active", "trialing", "past_due"];
export const isChargingStatus = (status: string | null | undefined) => CHARGING.includes(status ?? "");

/** Se pregunta a Stripe y no a lo guardado: la baja de la suscripción anterior puede no haber llegado todavía. */
export async function isStillCharging(stripe: Stripe, subscriptionId: string): Promise<boolean> {
  try {
    return isChargingStatus((await stripe.subscriptions.retrieve(subscriptionId)).status);
  } catch (error) {
    if ((error as { code?: string }).code === "resource_missing") return false;
    throw error;
  }
}

/** Reymen anota la organización al contratar. Si la suscripción dice otra, no es de este cliente. */
export const isForAnotherOrg = (organizationId: string, subscription: Stripe.Subscription) =>
  !!subscription.metadata?.organizationId && subscription.metadata.organizationId !== organizationId;

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Avisa a administración una sola vez por referencia (factura, suscripción…), aunque Stripe reenvíe el evento. */
export async function alertBilling(org: { id: string; name: string }, alert: { action: string; ref: string; subject: string; text: string; metadata?: Record<string, unknown> }) {
  const known = await prisma.auditLog.findFirst({ where: { organizationId: org.id, action: alert.action, resourceId: alert.ref }, select: { id: true } });
  if (known) return;
  await logAudit({ organizationId: org.id, action: alert.action, resource: "StripeBilling", resourceId: alert.ref, metadata: alert.metadata });
  const text = `${org.name}: ${alert.text}`;
  await notifyAdmins({ subject: `Cobranza: ${alert.subject} (${org.name})`, html: `<p>${escapeHtml(text)}</p>`, text }).catch(() => undefined);
}
