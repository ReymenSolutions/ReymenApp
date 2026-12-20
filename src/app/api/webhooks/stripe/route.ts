import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripeClient } from "@/lib/stripe";
import { alertBilling, isChargingStatus, isForAnotherOrg, isStillCharging, paymentOwner, resolveSubscriptionPrice, type SubscriptionPrice } from "@/lib/stripe-subscriptions";
import { reconcilePlanEntitlements } from "@/lib/plan-entitlements";
import { getPlan } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { syncSmartcardMemberLimitForPlan } from "@/lib/smartcard-link";
import { archiveBinding, recordPayment } from "@/lib/billing";
import { notifyAdmins } from "@/lib/admin-notifications";

export async function POST(req: NextRequest) {
  const stripe = getStripeClient();
  if (!stripe) return NextResponse.json({ error: "Billing not configured" }, { status: 503 });

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) return NextResponse.json({ error: "Billing not configured" }, { status: 503 });

  const signature = req.headers.get("stripe-signature") ?? "";
  const rawBody = await req.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const orgId = session.metadata?.organizationId;
        if (orgId && session.subscription) {
          const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
          const owner = await prisma.organization.findFirst({ where: { id: orgId, stripeCustomerId: customerId ?? "" }, select: ORG });
          if (!owner) throw new Error("Checkout customer mismatch");
          const subscriptionId =
            typeof session.subscription === "string" ? session.subscription : session.subscription.id;
          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          const subscriptionCustomer = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
          if (subscription.id !== subscriptionId || subscriptionCustomer !== customerId) throw new Error("Subscription customer mismatch");
          await syncSubscription(stripe, owner, subscription, event.created, true);
        }
        break;
      }
      case "customer.subscription.updated":
      case "customer.subscription.created": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
        const org = await prisma.organization.findFirst({
          where: { stripeCustomerId: customerId },
          select: ORG,
        });
        if (!org) break;
        const tied = org.stripeEventAt?.getTime() === event.created * 1000;
        const current = tied ? await stripe.subscriptions.retrieve(subscription.id) : subscription;
        const customer = typeof current.customer === "string" ? current.customer : current.customer.id;
        if (current.id !== subscription.id || customer !== customerId) throw new Error("Subscription customer mismatch");
        if (tied && current.status === "canceled") await cancelSubscription(org.id, current.id, event.created);
        else await syncSubscription(stripe, org, current, event.created);
        break;
      }
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
        const org = await prisma.organization.findFirst({
          where: { stripeCustomerId: customerId },
          select: { id: true },
        });
        if (org) await cancelSubscription(org.id, subscription.id, event.created);
        break;
      }
      case "invoice.paid": {
        // Cada cobro mensual recorre el vencimiento. Se identifica por la factura: un reintento del webhook no duplica nada.
        const invoice = event.data.object as Stripe.Invoice;
        const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
        const linked = invoice.parent?.subscription_details?.subscription;
        const subscriptionId = typeof linked === "string" ? linked : linked?.id;
        // A standalone implementation invoice must never grant a month of module access.
        if (!customerId || !subscriptionId || !invoice.id) break;
        const org = await prisma.organization.findFirst({ where: { stripeCustomerId: customerId }, select: ORG });
        if (!org) break;
        if (invoice.currency !== "mxn") throw new Error("Unsupported invoice currency");
        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        const subscriptionCustomer = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
        if (subscription.id !== subscriptionId || subscriptionCustomer !== customerId) throw new Error("Invoice subscription customer mismatch");
        const amountMxn = (invoice.amount_paid ?? 0) / 100;
        const savedId = org.stripeSubscriptionId;
        const linkedSaved = savedId === subscription.id;
        const terminated = ["canceled", "incomplete_expired"].includes(subscription.status);
        // Otra suscripción de este cliente, distinta de la guardada. Si la guardada sigue cobrando, el pago no se suma, pero
        // alguien tiene que verlo. Si ya no cobra (se pregunta a Stripe) o esta ya terminó, se revisa como cualquier otra.
        if (savedId && !linkedSaved) {
          const recorded = await prisma.billingPayment.findUnique({ where: { organizationId_externalRef: { organizationId: org.id, externalRef: invoice.id } }, select: { id: true } });
          if (recorded && !isChargingStatus(subscription.status)) break;
          if (recorded || (!terminated && await isStillCharging(stripe, savedId))) {
            await alertBilling(org, {
              action: "billing.payment_other_subscription", ref: invoice.id, subject: "pago de otra suscripción",
              text: `Stripe cobró $${amountMxn} MXN (factura ${invoice.id}) de la suscripción ${subscription.id}, pero la guardada es ${savedId}. Puede estar pagando dos veces. Este pago ${recorded ? "ya estaba registrado" : "no extendió su vigencia"}. Revisa en Stripe cuál se queda, cancela la otra y decide si corresponde un reembolso. Si la buena es esta, verifica el alta y reenvía el evento.`,
              metadata: { invoice: invoice.id, subscription: subscription.id, saved: savedId, amountMxn },
            });
            break;
          }
        }
        const lines = [...invoice.lines.data];
        if (invoice.lines.has_more) {
          for await (const line of stripe.invoices.listLineItems(invoice.id, { starting_after: lines.at(-1)!.id })) lines.push(line);
        }
        const price = await resolveSubscriptionPrice(org.id, subscription, stripe, lines);
        const owner = await paymentOwner(org, subscription, price);
        if (owner !== "verified") {
          const first = owner === "unknown" && !terminated && invoice.billing_reason === "subscription_create";
          const wait = first && Date.now() < (event.created + 15 * 60) * 1000;
          await alertBilling(org, {
            action: first && !wait ? "billing.payment_review" : "billing.payment_rejected", ref: invoice.id, subject: "pago sin registrar",
            text: `Stripe cobró $${amountMxn} MXN (factura ${invoice.id}, suscripción ${subscription.id}), pero no se pudo comprobar que sea la mensualidad de este cliente. No se registró ni se extendió su vigencia.${wait ? " Stripe lo reintentará." : ""} Revísalo en Stripe; si es su mensualidad, verifica el alta y reenvía el evento.`,
            metadata: { invoice: invoice.id, subscription: subscription.id, amountMxn, eventCreated: event.created, eventId: event.id },
          });
          if (wait) throw new Error("Subscription not linked yet");
          break;
        }
        // Una suscripción terminada que ya no está ligada deja su pago, pero no se vuelve a ligar ni activa nada.
        const paymentOnly = terminated && !linkedSaved;
        // Al ligar, el estado recién consultado a Stripe es el actual aunque la factura sea anterior al último evento aplicado.
        const appliedAt = linkedSaved ? event.created : Math.max(event.created, Math.ceil((org.stripeEventAt?.getTime() ?? 0) / 1000));
        // Only non-proration recurring lines cover a paid period. Fetch all lines, not just the first page.
        const ends = lines.filter(line => {
          const details = line.parent?.subscription_item_details;
          return details && !details.proration && details.subscription === subscriptionId;
        }).map(line => line.period.end);
        // El pago se registra antes de tocar el plan: si algo falla después, quien ya pagó no se queda sin vigencia.
        if (ends.length) {
          const out = await recordPayment(org.id, { amountMxn, method: "STRIPE", stripeBinding: paymentOnly ? undefined : { subscriptionId, customerId, replaces: savedId, eventAt: new Date(appliedAt * 1000) }, periodEnd: new Date(Math.max(...ends) * 1000), externalRef: invoice.id });
          if (out.applied) await logAudit({ organizationId: org.id, action: "billing.payment", resource: "Organization", resourceId: org.id, metadata: { source: "stripe", invoice: invoice.id, periodEnd: out.periodEnd.toISOString() } });
        }
        if (price.kind === "unknown") {
          await alertBilling(org, {
            action: "billing.payment_unrecognized_price", ref: invoice.id, subject: "pago con un precio sin reconocer",
            text: `${ends.length ? `Se registró su pago de $${amountMxn} MXN` : `Stripe cobró $${amountMxn} MXN, sin un periodo que registrar`} (factura ${invoice.id}). Su plan y sus módulos no cambiaron, porque ${price.reason}. Precio: ${price.priceId}. Revisa su suscripción en Stripe y el precio en Admin → Planes.`,
            metadata: { invoice: invoice.id, subscription: subscription.id, priceId: price.priceId, amountMxn },
          });
        }
        if (!paymentOnly) await applySubscriptionToOrg(stripe, org.id, subscription, appliedAt, price);
        break;
      }
      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        const org = await prisma.organization.findFirst({ where: { stripeCustomerId: invoice.customer as string }, select: { id: true, name: true } });
        if (org) {
          await logAudit({ organizationId: org.id, action: "billing.payment_failed", resource: "Organization", resourceId: org.id, metadata: { invoice: invoice.id ?? null } });
          const text = `${org.name}: Stripe no pudo cobrar la mensualidad.`;
          await notifyAdmins({ subject: `Cobranza: falló el cobro de ${org.name}`, html: `<p>${text}</p>`, text }).catch(() => undefined);
        }
        break;
      }
      default:
        break;
    }
  } catch (error) {
    console.error("[stripe webhook] processing failed:", error);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}

/** En empate gana la baja. El id impide que una baja vieja toque otra suscripción. */
async function cancelSubscription(organizationId: string, subscriptionId: string, created: number) {
  const stripeEventAt = new Date(created * 1000);
  await prisma.$transaction(async tx => {
    const result = await tx.organization.updateMany({
      where: { id: organizationId, stripeSubscriptionId: subscriptionId, OR: [{ stripeEventAt: null }, { stripeEventAt: { lte: stripeEventAt } }] },
      data: { stripeSubscriptionId: null, stripeSubscriptionStatus: "canceled", stripeEventAt },
    });
    if (!result.count) return;
    await archiveBinding(tx, organizationId, subscriptionId);
    await tx.auditLog.create({ data: {
      organizationId, action: "billing.subscription_canceled", resource: "Organization", resourceId: organizationId,
      metadata: { retainedPaidPeriod: true },
    } });
  });
}

const ORG = { id: true, name: true, stripeSubscriptionId: true, stripeEventAt: true } as const;

/** Alta o cambio de una suscripción. `contracted`: viene de la página de pago que creó Reymen para esta organización. */
async function syncSubscription(stripe: Stripe, org: { id: string; name: string; stripeSubscriptionId: string | null }, subscription: Stripe.Subscription, eventCreatedSec: number, contracted = false) {
  const price = await resolveSubscriptionPrice(org.id, subscription, stripe);
  if (price.kind === "foreign") throw new Error("Custom price organization mismatch");
  const otherOrg = isForAnotherOrg(org.id, subscription);
  if (otherOrg || price.kind === "unknown") {
    const own = !otherOrg && (contracted || org.stripeSubscriptionId === subscription.id || subscription.metadata?.organizationId === org.id);
    await alertBilling(org, {
      action: "billing.subscription_unrecognized", ref: `${subscription.id}:${subscription.items.data[0]?.price.id ?? ""}`, subject: "suscripción sin reconocer",
      text: `${own ? "Su plan y sus módulos no cambiaron" : "No se ligó la suscripción a este cliente"}, porque ${!otherOrg && price.kind === "unknown" ? price.reason : "Stripe dice que es de otra organización"} (suscripción ${subscription.id}). Revísala en Stripe y el precio en Admin → Planes.`,
      metadata: { subscription: subscription.id, status: subscription.status },
    });
    if (!own) return;
  }
  await applySubscriptionToOrg(stripe, org.id, subscription, eventCreatedSec, price);
}

async function applySubscriptionToOrg(stripe: Stripe, orgId: string, subscription: Stripe.Subscription, eventCreatedSec: number, price: SubscriptionPrice) {
  const saved = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { id: true, name: true, plan: true, stripeSubscriptionId: true } });
  if (saved.stripeSubscriptionId !== subscription.id) {
    // Una suscripción terminada nunca ocupa el lugar de la vigente, ni una segunda el de la que sigue cobrando.
    if (["canceled", "incomplete_expired"].includes(subscription.status)) return;
    if (saved.stripeSubscriptionId && await isStillCharging(stripe, saved.stripeSubscriptionId)) {
      if (isChargingStatus(subscription.status)) await alertBilling(saved, {
        action: "billing.second_subscription", ref: subscription.id, subject: "dos suscripciones activas",
        text: `Tiene dos suscripciones cobrando en Stripe: ${saved.stripeSubscriptionId} (la guardada) y ${subscription.id}. Reymen conserva la guardada y no cambió nada. Cancela la que sobre en Stripe y decide si corresponde un reembolso.`,
        metadata: { saved: saved.stripeSubscriptionId, second: subscription.id },
      });
      return;
    }
  }
  // Solo un precio de catálogo reconocido cambia el plan. Con precio pactado, o sin reconocer, se conserva el que tiene.
  const fromCatalog = price.kind === "plan";
  const plan = fromCatalog ? price.plan : saved.plan;
  const catalogPlan = await getPlan(plan);
  // An incomplete/unpaid checkout must not provision paid products. Existing access on payment trouble is retained for manual review.
  const provision = ["active", "trialing"].includes(subscription.status);

  // En empate solo se actualiza el vínculo actual. Una baja ya aplicada no se deshace.
  const eventAt = new Date(eventCreatedSec * 1000);
  const applied = await prisma.$transaction(async tx => {
  await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${orgId} FOR UPDATE`;
  const current = await tx.organization.findUniqueOrThrow({ where: { id: orgId }, select: { plan: true, customPlan: true, customMonthlyPriceMxn: true, stripeSubscriptionId: true } });
  // Otro evento ligó otra suscripción mientras se consultaba a Stripe: se falla para que Stripe reintente con lo nuevo.
  if (current.stripeSubscriptionId !== saved.stripeSubscriptionId) throw new Error("Subscription changed while processing");
  const result = await tx.organization.updateMany({
    where: { id: orgId, OR: [
      { stripeEventAt: null }, { stripeEventAt: { lt: eventAt } },
      { stripeEventAt: eventAt, stripeSubscriptionId: subscription.id },
    ] },
    data: {
      ...(provision && !current.customPlan && current.customMonthlyPriceMxn === null && fromCatalog ? { plan } : {}),
      stripeSubscriptionId: subscription.id,
      stripeSubscriptionStatus: subscription.status,
      stripeEventAt: eventAt,
    },
  });
  if (result.count && current.stripeSubscriptionId && current.stripeSubscriptionId !== subscription.id) {
    await archiveBinding(tx, orgId, current.stripeSubscriptionId);
  }
  if (result.count && provision && current.plan !== plan && !current.customPlan && current.customMonthlyPriceMxn === null && fromCatalog) await reconcilePlanEntitlements(tx, orgId, catalogPlan.modules);
  return result;
  });
  if (applied.count === 0 || !provision || price.kind === "unknown" || price.kind === "foreign") return;
  // Only invoice.paid advances billingPeriodEnd. Active status alone does not prove renewal payment.

  // SmartCard guarda su propio límite de integrantes; se iguala al del plan.
  const smartcardMemberLimit = await syncSmartcardMemberLimitForPlan(orgId, plan);

  await logAudit({
    organizationId: orgId,
    action: "billing.plan_change",
    resource: "Organization",
    resourceId: orgId,
    metadata: { plan, status: subscription.status, source: "stripe", smartcardMemberLimit },
  });
}
