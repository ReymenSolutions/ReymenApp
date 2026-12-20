import type Stripe from "stripe";
import { notifyAdmins } from "./admin-notifications";
import type { Prisma } from "@prisma/client";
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

/** Inspecciona también las páginas restantes antes de considerar el precio del plan. */
export async function resolveSubscriptionPrice(organizationId: string, subscription: Stripe.Subscription, stripe: Stripe, lines: Stripe.InvoiceLineItem[] = []): Promise<SubscriptionPrice> {
  const items = [...subscription.items.data];
  if (subscription.items.has_more) {
    for await (const item of stripe.subscriptionItems.list({ subscription: subscription.id, starting_after: items.at(-1)!.id })) items.push(item);
  }
  const priceId = items[0]?.price.id ?? "";
  const ids = new Set(items.map(item => item.price.id));
  for (const line of lines) {
    const price = line.pricing?.price_details?.price;
    if (price) ids.add(typeof price === "string" ? price : price.id);
  }
  const contracts = await prisma.stripeContractPrice.findMany({ where: { stripePriceId: { in: [...ids] } } });
  const foreign = contracts.find(c => c.organizationId !== organizationId);
  if (foreign) return { kind: "foreign", priceId: foreign.stripePriceId };
  const contract = contracts.find(c => c.stripePriceId === priceId);
  if (items.length !== 1) return { kind: "unknown", priceId, reason: `la suscripción tiene ${items.length} conceptos en lugar de uno` };
  if (contract) return { kind: "contract" };
  const plans = await plansForPriceId(priceId);
  if (plans.length === 1) return { kind: "plan", plan: plans[0] };
  return { kind: "unknown", priceId, reason: plans.length ? `el precio es o fue de varios planes (${plans.join(", ")})` : "el precio no es ni fue de ningún plan" };
}

export async function paymentOwner(org: { id: string; stripeSubscriptionId: string | null }, subscription: Stripe.Subscription, price: SubscriptionPrice) {
  if (isForAnotherOrg(org.id, subscription) || price.kind === "foreign") return "foreign";
  if (org.stripeSubscriptionId === subscription.id || subscription.metadata?.organizationId === org.id ||
      price.kind === "plan" || price.kind === "contract") return "verified";
  const verified = await prisma.auditLog.findFirst({ where: {
    organizationId: org.id, action: "billing.subscription_verified", resource: "StripeSubscription", resourceId: subscription.id,
  }, select: { id: true } });
  if (verified) return "verified";
  // En versiones anteriores este aviso sí guardaba la suscripción y la factura.
  // Solo es evidencia si también existe el pago de Stripe en la misma organización.
  const previous = await prisma.auditLog.findMany({
    where: { organizationId: org.id, action: "billing.payment_unrecognized_price", resource: "StripeBilling",
      metadata: { path: ["subscription"], equals: subscription.id } },
    select: { resourceId: true },
  });
  const invoices = previous.flatMap(row => row.resourceId ? [row.resourceId] : []);
  if (!invoices.length) return "unknown";
  const paid = await prisma.billingPayment.findFirst({
    where: { organizationId: org.id, method: "STRIPE", externalRef: { in: invoices } }, select: { id: true },
  });
  return paid ? "verified" : "unknown";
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
  const entry = { organizationId: org.id, action: alert.action, resource: "StripeBilling", resourceId: alert.ref, metadata: alert.metadata };
  // No confirmar al proveedor una factura pendiente si la administración no podrá verla.
  if (alert.action === "billing.payment_review") {
    await prisma.auditLog.create({ data: { ...entry, metadata: entry.metadata as Prisma.InputJsonObject } });
  } else {
    await logAudit(entry);
  }
  const text = `${org.name}: ${alert.text}`;
  await notifyAdmins({ subject: `Cobranza: ${alert.subject} (${org.name})`, html: `<p>${escapeHtml(text)}</p>`, text }).catch(() => undefined);
}
