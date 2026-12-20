"use server";

import { auth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { customContractPrice } from "@/lib/stripe-contracts";
import { getStripeClient, isStripeConfigured, planForPriceId, stripePriceIdFor } from "@/lib/stripe";
import { billingStatus } from "@/lib/billing";
import { alertBilling, isChargingStatus, resolveSubscriptionPrice } from "@/lib/stripe-subscriptions";
import type Stripe from "stripe";
import type { UserRole } from "@prisma/client";
import { getAppUrl } from "@/lib/app-url";
import { getPlans } from "@/lib/plans";
import { UserError } from "@/lib/user-error";

async function requireBillingManager() {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  if (!can(session.user.role as UserRole, "settings:manage")) throw new UserError("Sin permisos");
  return session;
}

async function getOrCreateStripeCustomer(orgId: string): Promise<string> {
  const stripe = getStripeClient();
  if (!stripe) throw new UserError("La facturación no está configurada");

  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  if (org.stripeCustomerId) return org.stripeCustomerId;

  const customer = await stripe.customers.create({
    name: org.name,
    metadata: { organizationId: org.id },
  }, { idempotencyKey: `organization-customer:${org.id}` });
  await prisma.organization.update({
    where: { id: orgId },
    data: { stripeCustomerId: customer.id },
  });
  return customer.id;
}

const LIVE_STATUSES = ["active", "trialing", "past_due", "unpaid", "incomplete"];

/** Con días ya pagados, contratar cobra hoy y esos días no se suman: solo con confirmación expresa. */
function assertOverlapAccepted(billingPeriodEnd: Date | null, confirmed: boolean) {
  if (confirmed !== true && (billingStatus(billingPeriodEnd).daysLeft ?? 0) > 0) throw new UserError("Tu acceso ya está cubierto y el cobro empezaría hoy. Actualiza la página y confirma que quieres continuar");
}

/**
 * Deja a lo más una forma de contratar: cierra las páginas de pago abiertas y, después, comprueba que ninguna haya terminado en
 * una suscripción que Reymen todavía no conoce. En ese orden: si una se paga justo antes de cerrarla, se ve en la segunda parte.
 */
async function closePreviousCheckouts(stripe: Stripe, orgId: string, customer: string) {
  const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 100 });
  if (open.has_more) throw new UserError("Ya hay un pago en proceso. Espera unos minutos y actualiza la página");
  for (const session of open.data) {
    if (session.mode !== "subscription" || session.metadata?.organizationId !== orgId) continue;
    // Stripe rechaza cerrar una página que ya se pagó.
    await stripe.checkout.sessions.expire(session.id).catch(() => { throw new UserError("Ya hay un pago en proceso. Espera unos minutos y actualiza la página"); });
  }
  const existing = await stripe.subscriptions.list({ customer, status: "all", limit: 100 });
  if (existing.has_more) throw new UserError("Ya hay un pago en proceso. Espera unos minutos y actualiza la página");
  for (const subscription of existing.data) {
    if (!isChargingStatus(subscription.status) && subscription.status !== "unpaid") continue;
    // Otro servicio cobrado al mismo cliente no impide contratar.
    const ours = subscription.metadata?.organizationId === orgId || (await resolveSubscriptionPrice(orgId, subscription, stripe)).kind !== "unknown";
    if (ours) throw new UserError("Ya tienes una suscripción en Stripe. Actualiza la página en unos minutos; si no aparece, escríbenos desde Solicitudes");
  }
}

/** Starts a Stripe Checkout session to subscribe the org to a paid plan. Returns the URL to redirect to. */
/** Amount is resolved server-side from the catalog or the saved custom agreement. */
export async function createCheckoutSession(plan: string, confirmedOverlap = false): Promise<{ url: string }> {
  const session = await requireBillingManager();
  const stripe = getStripeClient();
  if (!stripe) throw new UserError("La facturación no está configurada");

  const org = await prisma.organization.findUniqueOrThrow({ where: { id: session.user.organizationId! } });
  const custom = org.customPlan || org.customMonthlyPriceMxn !== null;
  const chosen = (await getPlans({ includeInactive: custom })).find(p => p.key === plan);
  if (!chosen) throw new UserError("Plan no disponible");
  if (custom && plan !== org.plan) throw new UserError("Elige tu plan personalizado vigente");
  const amountCents = Math.round(Number(custom ? org.customMonthlyPriceMxn : chosen.priceMxn) * 100);
  if (custom && (!org.customMonthlyPriceMxn || amountCents <= 0)) throw new UserError("Configura primero el precio mensual pactado");
  if (org.stripeSubscriptionId && LIVE_STATUSES.includes(org.stripeSubscriptionStatus ?? "")) throw new UserError("Administra tu suscripción actual desde el portal de pagos");
  assertOverlapAccepted(org.billingPeriodEnd, confirmedOverlap);
  const priceId = custom ? await customContractPrice(org.id, amountCents) : await stripePriceIdFor(plan);
  if (!priceId) throw new UserError(`No hay un precio de Stripe configurado para el plan ${plan}`);
  // Un precio de catálogo que no identifica a este plan se cobraría sin activarlo.
  if (!custom && (await planForPriceId(priceId)) !== plan) {
    await alertBilling(org, {
      action: "billing.checkout_price_ambiguous", ref: `${plan}:${priceId}`, subject: "precio de plan mal configurado",
      text: `Intentó contratar el plan ${plan}, pero su precio es o fue también de otro plan. No se le cobró. Crea un precio nuevo en Stripe y lígalo en Admin → Planes.`,
      metadata: { plan, priceId },
    });
    throw new UserError("El precio de este plan está mal configurado y no se hizo ningún cobro. Ya avisamos a administración; escríbenos desde Solicitudes");
  }

  const price = await stripe.prices.retrieve(priceId);
  if (!price.active || price.currency !== "mxn" || price.recurring?.interval !== "month" || price.recurring.interval_count !== 1 || price.unit_amount !== amountCents) throw new UserError("El precio de Stripe no coincide con la mensualidad del plan en MXN");

  const customerId = await getOrCreateStripeCustomer(session.user.organizationId!);
  const baseUrl = getAppUrl();

  // El candado evita que dos solicitudes a la vez creen dos páginas de pago.
  const checkoutSession = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${org.id} FOR UPDATE`;
    // Re-read the agreement after external price creation, before authorizing checkout.
    const current = await tx.organization.findUniqueOrThrow({ where: { id: org.id } });
    if (current.plan !== org.plan || current.customPlan !== org.customPlan || String(current.customMonthlyPriceMxn) !== String(org.customMonthlyPriceMxn)) throw new UserError("El acuerdo cambió; actualiza antes de contratar");
    if (current.stripeSubscriptionId && LIVE_STATUSES.includes(current.stripeSubscriptionStatus ?? "")) throw new UserError("Administra tu suscripción actual desde el portal de pagos");
    assertOverlapAccepted(current.billingPeriodEnd, confirmedOverlap);
    await closePreviousCheckouts(stripe, org.id, customerId);
    return stripe.checkout.sessions.create({
      customer: customerId,
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${baseUrl}/portal/settings?billing=success`,
      cancel_url: `${baseUrl}/portal/settings?billing=cancelled`,
      metadata: { organizationId: org.id, plan },
      subscription_data: { metadata: { organizationId: org.id, plan } },
    });
  }, { timeout: 30_000 });

  if (!checkoutSession.url) throw new UserError("No se pudo crear la sesión de pago");
  return { url: checkoutSession.url };
}

/** Opens Stripe's hosted billing portal so the org can manage/cancel their existing subscription. */
export async function createBillingPortalSession(): Promise<{ url: string }> {
  const session = await requireBillingManager();
  const stripe = getStripeClient();
  if (!stripe) throw new UserError("La facturación no está configurada");

  const org = await prisma.organization.findUniqueOrThrow({ where: { id: session.user.organizationId! } });
  if (!org.stripeCustomerId) throw new UserError("Esta organización aún no tiene una suscripción");

  const baseUrl = getAppUrl();
  const portalSession = await stripe.billingPortal.sessions.create({
    customer: org.stripeCustomerId,
    return_url: `${baseUrl}/portal/settings`,
  });

  return { url: portalSession.url };
}

export async function getBillingInfo(): Promise<{
  stripeEnabled: boolean;
  plan: string;
  hasActiveSubscription: boolean;
}> {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");

  const org = await prisma.organization.findUniqueOrThrow({ where: { id: session.user.organizationId } });
  return {
    stripeEnabled: isStripeConfigured(),
    plan: org.plan,
    hasActiveSubscription: org.stripeSubscriptionStatus === "active" || org.stripeSubscriptionStatus === "trialing",
  };
}
