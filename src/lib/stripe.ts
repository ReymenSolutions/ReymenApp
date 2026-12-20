import Stripe from "stripe";
import { getPlans } from "./plans";
import { prisma } from "./prisma";

let client: Stripe | null = null;

/** Null when STRIPE_SECRET_KEY isn't configured — callers must handle that (billing is optional). */
export function getStripeClient(): Stripe | null {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  if (!client) {
    client = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2026-08-26.dahlia" });
  }
  return client;
}

export function isStripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

/** Precio de la variable de entorno STRIPE_PRICE_<LLAVE> (p. ej. STRIPE_PRICE_PROFESSIONAL). */
export const envPriceFor = (plan: string): string | null => process.env[`STRIPE_PRICE_${plan.toUpperCase()}`] || null;

/**
 * Precio con el que se contrata hoy un plan: el que se captura en Admin → Planes y, si no hay, el de su variable de entorno.
 * Sin ninguno, ese plan no se cobra en línea.
 */
export async function stripePriceIdFor(plan: string): Promise<string | null> {
  const found = (await getPlans({ includeInactive: true })).find((p) => p.key === plan);
  return found?.stripePriceId || envPriceFor(plan);
}

/**
 * Planes que usan o usaron un precio de Stripe. Al reemplazarlo, quienes ya lo contrataron lo siguen pagando, así que se busca
 * también en la variable de entorno (aunque el panel la tape), en cada versión guardada del plan y, para los precios
 * anteriores a ese historial, en el «antes» de la bitácora.
 */
export async function plansForPriceId(priceId: string): Promise<string[]> {
  const plans = await getPlans({ includeInactive: true });
  const [revisions, edits] = await Promise.all([
    prisma.planRevision.findMany({
      where: { OR: [{ snapshot: { path: ["stripePriceId"], equals: priceId } }, { snapshot: { path: ["replacedStripePriceId"], equals: priceId } }] },
      select: { plan: { select: { key: true } } },
    }),
    prisma.auditLog.findMany({ where: { action: "plan.update", metadata: { path: ["changes", "stripePriceId", "from"], equals: priceId } }, select: { metadata: true } }),
  ]);
  const past = new Set<unknown>([...revisions.map((r) => r.plan.key), ...edits.map((e) => (e.metadata as { key?: unknown } | null)?.key)]);
  return plans.filter((p) => p.stripePriceId === priceId || envPriceFor(p.key) === priceId || past.has(p.key)).map((p) => p.key);
}

/** El plan de un precio de Stripe, vigente o anterior. Null si no es de ninguno, o si es de varios: no se adivina. */
export async function planForPriceId(priceId: string | null | undefined): Promise<string | null> {
  const plans = priceId ? await plansForPriceId(priceId) : [];
  return plans.length === 1 ? plans[0] : null;
}
