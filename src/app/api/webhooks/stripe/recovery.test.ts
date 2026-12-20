// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeBillingDb } from "@/test/fake-billing-db";

// Cobros con Stripe y la base simulados: ninguna clave, ninguna llamada. Las consultas reales están en route.test.ts, con
// PostgreSQL.
const db = createFakeBillingDb();
vi.mock("@/lib/prisma", () => ({ prisma: new Proxy({}, { get: (_t, key) => db.client[key as keyof typeof db.client] }) }));
const notifyAdmins = vi.fn<(email: { subject: string; text: string }) => Promise<void>>(async () => undefined);
vi.mock("@/lib/admin-notifications", () => ({ notifyAdmins: (email: { subject: string; text: string }) => notifyAdmins(email) }));
vi.mock("@/lib/smartcard-link", () => ({ syncSmartcardMemberLimitForPlan: vi.fn(async () => "updated") }));
vi.mock("@/lib/workshop/services", () => ({ seedWorkshopServices: vi.fn() }));
vi.mock("@/lib/guards", () => ({ requireAdmin: async () => ({ user: { id: "admin" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

type Sub = { id: string; status: string; customer: string; metadata?: Record<string, string>; items: { data: { price: { id: string } }[] } };
/** Suscripciones que existen en Stripe. */
const subs = new Map<string, Sub>();
let event: unknown;
vi.mock("stripe", () => ({
  default: class {
    webhooks = { constructEvent: () => event };
    subscriptionItems = { list: () => [{ price: { id: "price_de_dos" } }] };
    invoices = { listLineItems: () => [{ pricing: { price_details: { price: { id: "price_de_dos" } } } }] };
    subscriptions = {
      retrieve: async (id: string) => {
        const found = subs.get(id);
        if (!found) throw Object.assign(new Error("No such subscription"), { code: "resource_missing" });
        return found;
      },
    };
  },
}));

const { POST } = await import("./route");
const { updatePlan, createPlan, listPlansForAdmin } = await import("@/actions/admin/plans");
const { invalidatePlanCache } = await import("@/lib/plans");
const { planForPriceId, plansForPriceId, stripePriceIdFor } = await import("@/lib/stripe");

const DAY = 86_400, T0 = Math.floor(Date.now() / 1000);
let clock = T0;
const send = async (type: string, object: unknown, created = ++clock) => {
  event = { type, created, data: { object } };
  return (await POST(new NextRequest("http://localhost/api/webhooks/stripe", { method: "POST", headers: { "stripe-signature": "x" }, body: "{}" }))).status;
};
const sub = (priceId: string, extra: Partial<Sub> = {}): Sub => {
  const s = { id: "sub_1", status: "active", customer: "cus_1", metadata: { organizationId: "org_1" }, items: { data: [{ price: { id: priceId } }] }, ...extra };
  subs.set(s.id, s);
  return s;
};
const invoice = (id: string, days: number, extra: Record<string, unknown> = {}, subscription = "sub_1") => ({
  id, currency: "mxn", customer: "cus_1", amount_paid: 199900, parent: { subscription_details: { subscription } },
  lines: { data: [{ parent: { subscription_item_details: { subscription, proration: false } }, period: { end: T0 + days * DAY } }] }, ...extra,
});
const org = (id = "org_1") => db.tables.organization.find((o) => o.id === id)!;
const paidUntil = () => (org().billingPeriodEnd as Date | null)?.getTime();
const modules = () => db.tables.organizationModule.filter((m) => m.organizationId === "org_1").map((m) => [m.module, m.status]);
const payments = () => db.tables.billingPayment;
const lastAlert = () => notifyAdmins.mock.calls.at(-1)?.[0].text ?? "";
const fields = { name: "Professional", nameEn: "Professional", description: "", descriptionEn: "", priceMxn: 1999, maxLeads: 5000, maxUsers: 10, maxAutomations: 10, aiBudgetMxn: 200, maxAiAgents: 3, modules: ["CRM" as const, "AUTOMATIONS" as const], features: [], sortOrder: 1 };
const addPlan = (key: string, stripePriceId: string | null = null) => {
  db.tables.plan.push({ id: `plan_${key}`, ...fields, key, name: key, nameEn: key, modules: key === "starter" ? ["CRM"] : fields.modules, stripePriceId, accent: "slate", isActive: true, version: 1 });
};
const relink = (stripePriceId: string | null, key = "professional") => updatePlan(key, { ...fields, stripePriceId });

beforeEach(() => {
  db.reset();
  subs.clear();
  notifyAdmins.mockClear();
  clock = T0;
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_falsa");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_falsa");
  for (const k of ["STARTER", "PROFESSIONAL", "BUSINESS"]) vi.stubEnv(`STRIPE_PRICE_${k}`, "");
  addPlan("starter");
  addPlan("professional", "price_viejo");
  addPlan("business", "price_business");
  invalidatePlanCache();
  db.tables.organization.push(
    { id: "org_1", name: "Cliente Uno", plan: "professional", customPlan: false, customMonthlyPriceMxn: null, stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active", stripeEventAt: null, billingPeriodEnd: new Date((T0 + DAY) * 1000) },
    { id: "org_2", name: "Cliente Dos", plan: "starter", customPlan: false, customMonthlyPriceMxn: null, stripeCustomerId: "cus_2", stripeSubscriptionId: null, stripeSubscriptionStatus: null, stripeEventAt: null, billingPeriodEnd: null },
  );
  db.tables.organizationModule.push(
    { id: "m1", organizationId: "org_1", module: "CRM", status: "ACTIVE", source: "SUBSCRIBED" },
    { id: "m2", organizationId: "org_1", module: "AUTOMATIONS", status: "ACTIVE", source: "SUBSCRIBED" },
  );
});
afterEach(() => { vi.unstubAllEnvs(); invalidatePlanCache(); });

describe("precio reemplazado", () => {
  it("el cliente antiguo conserva su plan y su pago se registra una sola vez, sin avisos", async () => {
    // El precio viejo nunca tuvo versión guardada: la que lo reemplaza lo anota.
    await relink("price_nuevo");
    sub("price_viejo");
    const before = modules();
    expect(await send("invoice.paid", invoice("in_1", 31))).toBe(200);
    expect(await send("invoice.paid", invoice("in_1", 31))).toBe(200);
    expect(payments()).toMatchObject([{ organizationId: "org_1", amountMxn: 1999, externalRef: "in_1" }]);
    expect(payments()).toHaveLength(1);
    expect(paidUntil()).toBe((T0 + 31 * DAY) * 1000);
    expect([org().plan, modules()]).toEqual(["professional", before]);
    expect(notifyAdmins).not.toHaveBeenCalled();
    expect(await stripePriceIdFor("professional")).toBe("price_nuevo");
  });

  it("también si se borra, si se reemplaza varias veces o si venía de la variable de entorno", async () => {
    await relink(null);
    expect([await planForPriceId("price_viejo"), await stripePriceIdFor("professional")]).toEqual(["professional", null]);
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL", "price_env");
    await relink("price_a");
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL", "");
    await relink("price_b");
    for (const price of ["price_viejo", "price_env", "price_a", "price_b"]) expect(await planForPriceId(price), price).toBe("professional");
    expect(await planForPriceId("price_ajeno")).toBeNull();
  });

  it("el precio de la variable se reconoce aunque el panel ligue otro", async () => {
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL", "price_env");
    expect([await planForPriceId("price_env"), await stripePriceIdFor("professional")]).toEqual(["professional", "price_viejo"]);
  });

  it("reconoce los precios que solo quedaron en versiones o en la bitácora de antes de este cambio", async () => {
    db.tables.planRevision.push({ id: "r1", planId: "plan_business", version: 2, snapshot: { key: "business", stripePriceId: "price_b1" } });
    db.tables.auditLog.push({ id: "a1", action: "plan.update", resourceId: "plan_business", metadata: { key: "business", changes: { stripePriceId: { from: "price_b0", to: "price_b1" } } } });
    expect([await planForPriceId("price_b0"), await planForPriceId("price_b1")]).toEqual(["business", "business"]);
  });
});

describe("precio sin reconocer", () => {
  it("el pago de su propia suscripción se registra, no cambia plan ni módulos, y avisa una vez por factura", async () => {
    sub("price_desconocido");
    const before = modules();
    for (let i = 0; i < 2; i++) expect(await send("invoice.paid", invoice("in_1", 31))).toBe(200);
    expect([payments().length, paidUntil()]).toEqual([1, (T0 + 31 * DAY) * 1000]);
    expect([org().plan, modules()]).toEqual(["professional", before]);
    expect(notifyAdmins).toHaveBeenCalledTimes(1);
    expect(lastAlert()).toMatch(/Cliente Uno: Se registró su pago de \$1999 MXN \(factura in_1\).*price_desconocido/);
    await send("invoice.paid", invoice("in_2", 61));
    expect(notifyAdmins).toHaveBeenCalledTimes(2);
  });

  it("un precio de dos planes es ambiguo: no cambia el plan ni con metadatos", async () => {
    db.tables.planRevision.push({ id: "r1", planId: "plan_business", version: 2, snapshot: { stripePriceId: "price_viejo" } });
    expect((await plansForPriceId("price_viejo")).sort()).toEqual(["business", "professional"]);
    expect(await planForPriceId("price_viejo")).toBeNull();
    org().plan = "starter";
    sub("price_viejo");
    expect(await send("invoice.paid", invoice("in_1", 31))).toBe(200);
    expect([payments().length, org().plan]).toEqual([1, "starter"]);
    expect(lastAlert()).toContain("varios planes");
    await send("customer.subscription.updated", sub("price_viejo", { metadata: { organizationId: "org_1", plan: "business" } }));
    expect(org().plan).toBe("starter");
  });

  it("si la suscripción cambia de estado con un precio sin reconocer, el estado se actualiza y avisa una vez", async () => {
    for (let i = 0; i < 2; i++) expect(await send("customer.subscription.updated", sub("price_desconocido", { status: "past_due" }))).toBe(200);
    expect(org()).toMatchObject({ stripeSubscriptionStatus: "past_due", plan: "professional" });
    expect(notifyAdmins).toHaveBeenCalledTimes(1);
  });

  it("no acepta el pago de otro servicio cobrado al mismo cliente", async () => {
    org().stripeSubscriptionId = null;
    sub("price_hospedaje", { metadata: {} });
    expect(await send("invoice.paid", invoice("in_1", 365))).toBe(200);
    expect([payments().length, org().stripeSubscriptionId]).toEqual([0, null]);
    expect(lastAlert()).toContain("No se registró");
  });

  it("no acepta una suscripción anotada para otra organización, aunque el precio sea válido", async () => {
    org().stripeSubscriptionId = null;
    const s = sub("price_viejo", { metadata: { organizationId: "org_2" } });
    expect(await send("invoice.paid", invoice("in_1", 31))).toBe(200);
    expect(await send("customer.subscription.updated", s)).toBe(200);
    expect([payments().length, org().stripeSubscriptionId]).toEqual([0, null]);
    expect(lastAlert()).toContain("otra organización");
  });
});

describe("precio pactado y de otra organización", () => {
  it("con precio pactado registra el pago y conserva plan y acuerdo", async () => {
    db.tables.stripeContractPrice.push({ id: "c1", organizationId: "org_1", amountCents: 75000, stripePriceId: "price_pactado" });
    Object.assign(org(), { customMonthlyPriceMxn: 750, plan: "starter" });
    sub("price_pactado");
    expect(await send("invoice.paid", invoice("in_1", 31, { amount_paid: 75000 }))).toBe(200);
    expect(payments()).toMatchObject([{ amountMxn: 750 }]);
    expect(org()).toMatchObject({ plan: "starter", customMonthlyPriceMxn: 750 });
    expect(notifyAdmins).not.toHaveBeenCalled();
  });

  it("el precio pactado con otro cliente no liga una suscripción nueva; si es la ya ligada, rechaza el pago y avisa", async () => {
    db.tables.stripeContractPrice.push({ id: "c1", organizationId: "org_2", amountCents: 75000, stripePriceId: "price_de_dos" });
    const s = sub("price_de_dos");
    org().stripeSubscriptionId = null;
    expect(await send("invoice.paid", invoice("in_1", 31))).toBe(200);
    expect([payments().length, org().stripeSubscriptionId]).toEqual([0, null]);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await send("customer.subscription.updated", s)).toBe(500);
    quiet.mockRestore();
    org().stripeSubscriptionId = "sub_1";
    expect(await send("invoice.paid", invoice("in_2", 31))).toBe(200);
    expect([payments().length, org().plan]).toEqual([0, "professional"]);
    expect(lastAlert()).toContain("No se registró");
  });
});

describe("dos suscripciones", () => {
  const second = (extra: Partial<Sub> = {}) => sub("price_business", { id: "sub_2", ...extra });

  it("la segunda no reemplaza a la que sigue cobrando; avisa de la suscripción y de cada pago, una vez", async () => {
    sub("price_viejo");
    for (let i = 0; i < 2; i++) {
      expect(await send("customer.subscription.created", second())).toBe(200);
      expect(await send("invoice.paid", invoice("in_2", 31, {}, "sub_2"))).toBe(200);
    }
    expect(org()).toMatchObject({ stripeSubscriptionId: "sub_1", plan: "professional" });
    expect([payments().length, paidUntil()]).toEqual([0, (T0 + DAY) * 1000]);
    expect(notifyAdmins.mock.calls.map(([m]) => m.subject)).toEqual(["Cobranza: dos suscripciones activas (Cliente Uno)", "Cobranza: pago de otra suscripción (Cliente Uno)"]);
    expect(lastAlert()).toMatch(/in_2.*sub_2.*guardada es sub_1/);
  });

  it("las dos páginas de pago: gana la primera que llega, aunque la otra también mande su factura", async () => {
    Object.assign(org(), { stripeSubscriptionId: null, stripeSubscriptionStatus: null });
    sub("price_viejo");
    second();
    const done = (subscription: string) => send("checkout.session.completed", { metadata: { organizationId: "org_1" }, subscription, customer: "cus_1" });
    await done("sub_1");
    await done("sub_2");
    await send("invoice.paid", invoice("in_2", 31, {}, "sub_2"));
    await send("invoice.paid", invoice("in_1", 31));
    expect(org()).toMatchObject({ stripeSubscriptionId: "sub_1", plan: "professional" });
    expect(payments().map((p) => p.externalRef)).toEqual(["in_1"]);
    expect(notifyAdmins).toHaveBeenCalledTimes(2);
  });

  it("sin suscripción guardada, un precio reconocido sin metadatos es suyo aunque llegue antes que el alta", async () => {
    Object.assign(org(), { stripeSubscriptionId: null, stripeSubscriptionStatus: null, stripeEventAt: new Date((T0 + 500) * 1000) });
    sub("price_business", { metadata: {} });
    expect(await send("invoice.paid", invoice("in_1", 31))).toBe(200);
    expect(org()).toMatchObject({ stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active", plan: "business", stripeEventAt: new Date((T0 + 500) * 1000) });
    expect([payments().length, paidUntil()]).toEqual([1, (T0 + 31 * DAY) * 1000]);
  });

  it("la factura atrasada de una suscripción cancelada se registra sin ligarla ni reactivar nada", async () => {
    Object.assign(org(), { stripeSubscriptionId: null, stripeSubscriptionStatus: "canceled", plan: "starter", stripeEventAt: new Date((T0 + 500) * 1000) });
    sub("price_business", { status: "canceled" });
    const before = modules();
    for (let i = 0; i < 2; i++) expect(await send("invoice.paid", invoice("in_1", 31))).toBe(200);
    expect(org()).toMatchObject({ stripeSubscriptionId: null, stripeSubscriptionStatus: "canceled", plan: "starter" });
    expect([payments().length, paidUntil(), modules()]).toEqual([1, (T0 + 31 * DAY) * 1000, before]);
  });

  it("si la guardada ya no cobra en Stripe, la primera factura de la nueva se registra y la liga", async () => {
    for (const ended of ["canceled", "no existe"]) {
      Object.assign(org(), { stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active", plan: "professional", stripeEventAt: null });
      if (ended === "canceled") sub("price_viejo", { status: "canceled" }); else subs.delete("sub_1");
      second();
      expect(await send("invoice.paid", invoice(`in_${ended}`, 31, {}, "sub_2"))).toBe(200);
      expect(org()).toMatchObject({ stripeSubscriptionId: "sub_2", stripeSubscriptionStatus: "active", plan: "business" });
    }
    expect(payments()).toHaveLength(2);
    expect(notifyAdmins).not.toHaveBeenCalled();
  });

  it("primera factura sin forma de comprobarla: responde 500 y se registra cuando llega la página de pago", async () => {
    Object.assign(org(), { stripeSubscriptionId: null, stripeSubscriptionStatus: null });
    sub("price_desconocido", { metadata: {} });
    const first = invoice("in_1", 31, { billing_reason: "subscription_create" });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await send("invoice.paid", first)).toBe(500);
    quiet.mockRestore();
    expect(payments()).toHaveLength(0);
    expect(lastAlert()).toContain("verifica el alta y reenvía el evento");
    await send("checkout.session.completed", { metadata: { organizationId: "org_1" }, subscription: "sub_1", customer: "cus_1" });
    expect(await send("invoice.paid", first)).toBe(200);
    expect(payments()).toHaveLength(1);
  });

  it("un aviso atrasado de una suscripción terminada no desplaza a la vigente, y reenviar su factura no alarma", async () => {
    sub("price_viejo");
    payments().push({ id: "p0", organizationId: "org_1", externalRef: "in_0", periodEnd: new Date(T0 * 1000) });
    const old = second({ id: "sub_0", status: "canceled" });
    expect(await send("customer.subscription.updated", old)).toBe(200);
    expect(await send("invoice.paid", invoice("in_0", 1, {}, "sub_0"))).toBe(200);
    expect(org().stripeSubscriptionId).toBe("sub_1");
    expect(notifyAdmins).not.toHaveBeenCalled();
  });
});

describe("orden y reintentos", () => {
  it("un evento atrasado registra su pago, pero no acorta la vigencia ni regresa el plan", async () => {
    sub("price_business");
    await send("invoice.paid", invoice("in_nueva", 61), T0 + 1000);
    expect(org().plan).toBe("business");
    sub("price_viejo");
    expect(await send("invoice.paid", invoice("in_vieja", 31), T0 + 5)).toBe(200);
    expect([org().plan, paidUntil(), payments().length]).toEqual(["business", (T0 + 61 * DAY) * 1000, 2]);
  });

  it("si falla después de registrar el pago, el reintento de Stripe termina sin sumarlo dos veces", async () => {
    sub("price_viejo");
    const fail = vi.spyOn(db.client.organization, "updateMany").mockRejectedValueOnce(new Error("db"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await send("invoice.paid", invoice("in_1", 31))).toBe(500);
    expect(payments()).toHaveLength(1);
    expect(await send("invoice.paid", invoice("in_1", 31))).toBe(200);
    fail.mockRestore();
    quiet.mockRestore();
    expect([payments().length, paidUntil()]).toEqual([1, (T0 + 31 * DAY) * 1000]);
  });
});

describe("Admin → Planes", () => {
  it("no deja ligar un precio que es o fue de otro plan, ni el pactado con un cliente", async () => {
    db.tables.stripeContractPrice.push({ id: "c1", organizationId: "org_2", amountCents: 75000, stripePriceId: "price_pactado" });
    await relink("price_nuevo");
    for (const price of ["price_viejo", "price_nuevo", "price_pactado"]) {
      await expect(relink(price, "business")).rejects.toThrow(/otro plan o de un cliente/);
      await expect(createPlan({ ...fields, key: "extra", stripePriceId: price })).rejects.toThrow(/otro plan o de un cliente/);
    }
    // Volver a un precio propio sí se puede.
    await expect(relink("price_viejo")).resolves.toMatchObject({ success: true });
  });

  it("cuenta quién paga el plan en línea, aparte de quien dejó un precio pactado", async () => {
    db.tables.organization.push(
      { id: "org_3", plan: "professional", customMonthlyPriceMxn: null, stripeSubscriptionId: "sub_3", stripeSubscriptionStatus: "active" },
      { id: "org_4", plan: "professional", customMonthlyPriceMxn: 500, stripeSubscriptionId: "sub_4", stripeSubscriptionStatus: "active" },
      { id: "org_5", plan: "professional", customMonthlyPriceMxn: null, stripeSubscriptionId: null, stripeSubscriptionStatus: "canceled" },
    );
    db.tables.stripeContractPrice.push({ id: "c3", organizationId: "org_3", stripePriceId: "price_c3" });
    expect((await listPlansForAdmin()).find((p) => p.key === "professional")!.stripeUse).toEqual({ envPrice: null, subscribers: 1, returning: 1 });
  });
});

describe("propiedad de la mensualidad y orden de Stripe", () => {
  it.each(["suscripción", "factura"])("rechaza el segundo precio pactado ajeno en la %s", async (source) => {
    db.tables.stripeContractPrice.push({ id: "c1", organizationId: "org_2", amountCents: 75000, stripePriceId: "price_de_dos" });
    const s = sub("price_viejo");
    const paid = invoice("in_mix", 31);
    const line = { ...paid.lines.data[0], pricing: { price_details: { price: "price_de_dos" } } };
    if (source === "suscripción") s.items.data.push({ price: { id: "price_de_dos" } });
    else paid.lines.data.push(line);
    const before = paidUntil();
    expect(await send("invoice.paid", paid)).toBe(200);
    expect(payments()).toHaveLength(0);
    expect(paidUntil()).toBe(before);
    expect(lastAlert()).toContain("No se registró");
  });

  it.each(["suscripción", "factura"])("comprueba también la página siguiente de la %s", async (source) => {
    db.tables.stripeContractPrice.push({ organizationId: "org_2", stripePriceId: "price_de_dos" });
    const s = sub("price_viejo");
    const paid = invoice("in_page", 31);
    if (source === "suscripción") Object.assign(s.items, { has_more: true });
    else Object.assign(paid.lines, { has_more: true });
    expect(await send("invoice.paid", paid)).toBe(200);
    expect(payments()).toHaveLength(0);
    expect(lastAlert()).toContain("No se registró");
  });

  it("dos cambios del mismo segundo usan el precio actual de Stripe", async () => {
    const old = sub("price_viejo");
    const current = sub("price_business");
    expect(await send("customer.subscription.updated", current, T0)).toBe(200);
    expect(await send("customer.subscription.updated", old, T0)).toBe(200);
    expect(org().plan).toBe("business");
  });

  it("la implementación y el prorrateo no bloquean ni alargan la mensualidad", async () => {
    sub("price_viejo");
    const paid = invoice("in_normal", 31);
    const extra = invoice("extra", 80).lines.data[0];
    const lines = [paid.lines.data[0], { ...extra, parent: { invoice_item_details: {} } },
      { ...extra, parent: { subscription_item_details: { subscription: "sub_1", proration: true } } }];
    expect(await send("invoice.paid", { ...paid, lines: { data: lines } })).toBe(200);
    expect(paidUntil()).toBe((T0 + 31 * DAY) * 1000);
  });

  it("recuerda un Checkout verificado sin metadata ni precio conocido después de la baja", async () => {
    Object.assign(org(), { stripeSubscriptionId: null, stripeSubscriptionStatus: null });
    const s = sub("retirado", { metadata: {} });
    const checkout = { metadata: { organizationId: "org_1" }, customer: "cus_1", subscription: s.id };
    expect(await send("checkout.session.completed", checkout, T0 + 1)).toBe(200);
    expect(org().stripeSubscriptionId).toBe(s.id);
    s.status = "canceled";
    expect(await send("customer.subscription.deleted", s, T0 + 3)).toBe(200);
    const before = modules();
    for (let i = 0; i < 2; i++) expect(await send("invoice.paid", invoice("in_late", 31), T0 + 2)).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(org()).toMatchObject({ stripeSubscriptionId: null, stripeSubscriptionStatus: "canceled", plan: "professional" });
    expect(modules()).toEqual(before);
  });

  it.each([true, false])("en el mismo segundo gana la baja, baja primero = %s", async (first) => {
    const active = sub("price_viejo");
    const ended = sub("price_viejo", { status: "canceled" });
    const cancel = () => send("customer.subscription.deleted", ended, T0);
    if (first) await cancel();
    expect(await send("customer.subscription.updated", active, T0)).toBe(200);
    if (!first) await cancel();
    expect(org()).toMatchObject({ stripeSubscriptionId: null, stripeSubscriptionStatus: "canceled" });
  });

  it("cierra los reintentos de una primera factura desconocida y deja constancia para administración", async () => {
    Object.assign(org(), { stripeSubscriptionId: null, stripeSubscriptionStatus: null });
    sub("retirado", { metadata: {} });
    const first = invoice("in_wait", 31, { billing_reason: "subscription_create" });
    expect(await send("invoice.paid", first, T0 - 3600)).toBe(200);
    expect(payments()).toHaveLength(0);
    expect(db.tables.auditLog).toContainEqual(expect.objectContaining({
      action: "billing.payment_review", resourceId: "in_wait",
      metadata: expect.objectContaining({ subscription: "sub_1", amountMxn: 1999 }),
    }));
  });
});
