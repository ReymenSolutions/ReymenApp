// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeBillingDb } from "@/test/fake-billing-db";

// Contratar con tarjeta, con Stripe y la base simulados. Con PostgreSQL: billing.test.ts.
const db = createFakeBillingDb();
vi.mock("@/lib/prisma", () => ({ prisma: new Proxy({}, { get: (_t, key) => db.client[key as keyof typeof db.client] }) }));
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "u1", role: "OWNER", organizationId: "org_1" } }) }));
vi.mock("@/lib/admin-notifications", () => ({ notifyAdmins: vi.fn(async () => undefined) }));

type Session = { id: string; mode: string; status: string; customer: string; url: string; params: Record<string, unknown> };
type Sub = { id: string; status: string; metadata: Record<string, string>; items: { data: { price: { id: string } }[] } };
let sessions: Session[] = [];
let subs: Sub[] = [];
/** Lo que pasa en Stripe entre una llamada y otra. */
let beforeExpire: (session: Session) => void = () => undefined;
vi.mock("stripe", () => ({
  default: class {
    prices = { retrieve: async () => ({ active: true, currency: "mxn", recurring: { interval: "month", interval_count: 1 }, unit_amount: 199900 }) };
    customers = { create: async () => ({ id: "cus_1" }) };
    subscriptions = { list: async () => ({ data: subs }) };
    checkout = {
      sessions: {
        list: async ({ status }: { status: string }) => ({ data: sessions.filter((s) => s.status === status) }),
        expire: async (id: string) => {
          const session = sessions.find((s) => s.id === id)!;
          beforeExpire(session);
          if (session.status !== "open") throw new Error("This Session is not in an expireable state");
          session.status = "expired";
        },
        create: async (params: Record<string, unknown>) => {
          const session = { id: `cs_${sessions.length + 1}`, metadata: params.metadata, mode: String(params.mode), status: "open", customer: "cus_1", url: `https://checkout.test/${sessions.length + 1}`, params };
          sessions.push(session);
          return session;
        },
      },
    };
  },
}));

const { createCheckoutSession } = await import("./billing");
const { invalidatePlanCache } = await import("@/lib/plans");
const org = () => db.tables.organization[0];
const pay = (session: Session, id: string, extra: Partial<Sub> = {}) => {
  session.status = "complete";
  subs.push({ id, status: "active", metadata: { organizationId: "org_1" }, items: { data: [{ price: { id: "price_pro" } }] }, ...extra });
};

beforeEach(() => {
  db.reset();
  sessions = [];
  subs = [];
  beforeExpire = () => undefined;
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_falsa");
  for (const k of ["STARTER", "PROFESSIONAL"]) vi.stubEnv(`STRIPE_PRICE_${k}`, "");
  for (const [key, stripePriceId] of [["starter", "price_starter"], ["professional", "price_pro"]]) db.tables.plan.push({ id: key, key, name: key, nameEn: key, description: "", descriptionEn: "", priceMxn: 1999, aiBudgetMxn: 0, modules: [], features: [], stripePriceId, isActive: true, version: 1 });
  invalidatePlanCache();
  db.tables.organization.push({ id: "org_1", name: "Uno", plan: "professional", customPlan: false, customMonthlyPriceMxn: null, stripeCustomerId: "cus_1", stripeSubscriptionId: null, stripeSubscriptionStatus: null, billingPeriodEnd: null });
});
afterEach(() => { vi.unstubAllEnvs(); invalidatePlanCache(); });

describe("una sola página de pago", () => {
  it("abrir otra cierra la anterior; no toca pagos únicos", async () => {
    sessions.push({ id: "cs_unico", mode: "payment", status: "open", customer: "cus_1", url: "", params: {} });
    await createCheckoutSession("professional");
    const second = await createCheckoutSession("starter");
    expect(sessions.map((s) => s.status)).toEqual(["open", "expired", "open"]);
    expect(second.url).toBe(sessions[2].url);
    expect(sessions[2].params.subscription_data).toMatchObject({ metadata: { organizationId: "org_1", plan: "starter" } });
  });

  it("si la primera ya se pagó y Reymen aún no lo sabe, no abre otra", async () => {
    await createCheckoutSession("professional");
    pay(sessions[0], "sub_1");
    await expect(createCheckoutSession("professional")).rejects.toThrow(/Ya tienes una suscripción en Stripe/);
    expect(sessions).toHaveLength(1);
  });

  it("si se paga justo al cerrarla, tampoco abre otra", async () => {
    await createCheckoutSession("professional");
    beforeExpire = (session) => pay(session, "sub_1");
    await expect(createCheckoutSession("professional")).rejects.toThrow(/pago en proceso/);
    expect(sessions).toHaveLength(1);
  });

  it("otro servicio cobrado al mismo cliente, o una suscripción cancelada, no impiden contratar", async () => {
    subs.push({ id: "sub_hospedaje", status: "active", metadata: {}, items: { data: [{ price: { id: "price_hospedaje" } }] } }, { id: "sub_vieja", status: "canceled", metadata: { organizationId: "org_1" }, items: { data: [{ price: { id: "price_pro" } }] } });
    await expect(createCheckoutSession("professional")).resolves.toHaveProperty("url");
    Object.assign(org(), { stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active" });
    await expect(createCheckoutSession("professional")).rejects.toThrow(/portal de pagos/);
  });
});

describe("antes de cobrar", () => {
  it("un precio que es o fue de dos planes no abre página de pago, lo explica y avisa una vez", async () => {
    db.tables.planRevision.push({ id: "r1", planId: "starter", version: 2, snapshot: { stripePriceId: "price_pro" } });
    for (let i = 0; i < 2; i++) await expect(createCheckoutSession("professional")).rejects.toThrow(/mal configurado/);
    expect(sessions).toHaveLength(0);
    expect(db.tables.auditLog.filter((a) => a.action === "billing.checkout_price_ambiguous")).toHaveLength(1);
  });

  it("con días ya pagados exige la confirmación en el servidor", async () => {
    Object.assign(org(), { billingPeriodEnd: new Date(Date.now() + 5 * 86_400_000) });
    await expect(createCheckoutSession("professional")).rejects.toThrow(/confirma que quieres continuar/);
    expect(sessions).toHaveLength(0);
    await expect(createCheckoutSession("professional", true)).resolves.toHaveProperty("url");
  });
});
