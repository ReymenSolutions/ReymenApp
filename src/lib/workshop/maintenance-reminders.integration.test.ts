// @vitest-environment node
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg } from "@/test/helpers";
import { setMaintenanceConsent } from "./maintenance-reminders";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { GET: due } = await import("@/app/api/v1/workshop/maintenance-reminders/due/route");
const { POST: ack } = await import("@/app/api/webhooks/n8n/workshop-reminder-ack/route");
const { POST: revoke } = await import("@/app/api/webhooks/n8n/workshop-consent-revoke/route");

type Org = { id: string; n8nWebhookSecret: string };
const signed = (url: string, body: object, secret: string, ts = Math.floor(Date.now() / 1000)) => {
  const raw = JSON.stringify(body);
  return new NextRequest(url, { method: "POST", body: raw, headers: { "content-type": "application/json", "x-timestamp": String(ts), "x-signature": `sha256=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}` } });
};

describe("recordatorios de mantenimiento (n8n)", () => {
  let orgA: Org, orgB: Org;
  let vehicleId: string, customerId: string;

  beforeAll(async () => {
    orgA = await createTestOrg("Reminders A");
    orgB = await createTestOrg("Reminders B");
    for (const o of [orgA, orgB]) await prisma.organizationModule.create({ data: { organizationId: o.id, module: "WORKSHOP", status: "ACTIVE", source: "ADMIN_GRANTED" } });
    const customer = await prisma.customer.create({ data: { organizationId: orgA.id, phone: "+528111111111", phoneKey: "8111111111", name: "Ana López" } });
    customerId = customer.id;
    const vehicle = await prisma.workshopVehicle.create({ data: { organizationId: orgA.id, customerId, marca: "Nissan", modelo: "Versa", anio: 2019, placas: `T${Date.now() % 1e6}`, proximoServicioFecha: new Date(Date.now() - 2 * 86_400_000) } });
    vehicleId = vehicle.id;
  });

  afterAll(async () => {
    for (const o of [orgA, orgB].filter(Boolean)) {
      await prisma.rateLimitHit.deleteMany({ where: { key: { contains: o.id } } });
      await prisma.workshopReminderLog.deleteMany({ where: { organizationId: o.id } });
      await prisma.workshopReminderConsent.deleteMany({ where: { organizationId: o.id } });
      await prisma.workshopVehicle.deleteMany({ where: { organizationId: o.id } });
      await prisma.organizationModule.deleteMany({ where: { organizationId: o.id, module: "WORKSHOP" } });
      await prisma.customer.deleteMany({ where: { organizationId: o.id } });
      await cleanupOrg(o.id);
    }
  });

  const listDue = async (org: Org, key = org.n8nWebhookSecret) => {
    const res = await due(new NextRequest(`http://localhost/api/v1/workshop/maintenance-reminders/due?orgId=${org.id}`, { headers: { "x-api-key": key } }));
    return { status: res.status, body: res.status === 200 ? await res.json() as { reminders: { idempotencyKey: string; contact: { phone: string; consent: { granted: boolean } }; channel: { params: string[] }; callbackUrl: string }[] } : null };
  };
  const ackUrl = (org: Org) => `http://localhost/api/webhooks/n8n/workshop-reminder-ack?orgId=${org.id}`;

  it("sin permiso no hay recordatorios; con permiso aparece uno con el contrato del blueprint", async () => {
    expect((await listDue(orgA)).body!.reminders).toHaveLength(0);
    await setMaintenanceConsent(prisma, orgA.id, customerId, true, "staff", null);
    const { body } = await listDue(orgA);
    expect(body!.reminders).toHaveLength(1);
    const r = body!.reminders[0];
    expect(r.idempotencyKey).toMatch(new RegExp(`^wsr:${vehicleId}:next_service_date:\\d{4}-\\d{2}-\\d{2}$`));
    expect(r.contact.consent.granted).toBe(true);
    expect(r.channel.params[0]).toBe("Ana");
    expect(r.callbackUrl).toContain(`workshop-reminder-ack?orgId=${orgA.id}`);
  });

  it("exige la llave propia de la organización", async () => {
    expect((await due(new NextRequest(`http://localhost/api/v1/workshop/maintenance-reminders/due?orgId=${orgA.id}`))).status).toBe(401);
    expect((await listDue(orgA, orgB.n8nWebhookSecret)).status).toBe(401);
  });

  it("un fallo se reofrece con :r1; un envío ya no se repite; el acuse es idempotente y por organización", async () => {
    const key = (await listDue(orgA)).body!.reminders[0].idempotencyKey;
    expect((await ack(signed(ackUrl(orgA), { idempotencyKey: key, status: "failed", reason: "timeout" }, orgA.n8nWebhookSecret))).status).toBe(200);
    const retry = (await listDue(orgA)).body!.reminders[0].idempotencyKey;
    expect(retry).toBe(`${key}:r1`);
    expect((await ack(signed(ackUrl(orgA), { idempotencyKey: retry, status: "sent", providerMessageId: "wamid.1" }, orgA.n8nWebhookSecret))).status).toBe(200);
    expect((await ack(signed(ackUrl(orgA), { idempotencyKey: retry, status: "sent", providerMessageId: "wamid.1" }, orgA.n8nWebhookSecret))).status).toBe(200);
    expect(await prisma.workshopReminderLog.count({ where: { organizationId: orgA.id } })).toBe(2);
    expect((await listDue(orgA)).body!.reminders).toHaveLength(0);
    // Firma inválida, vieja o de otra organización.
    expect((await ack(signed(ackUrl(orgA), { idempotencyKey: key, status: "sent" }, orgB.n8nWebhookSecret))).status).toBe(401);
    expect((await ack(signed(ackUrl(orgA), { idempotencyKey: key, status: "sent" }, orgA.n8nWebhookSecret, Math.floor(Date.now() / 1000) - 600))).status).toBe(401);
    expect((await ack(signed(ackUrl(orgB), { idempotencyKey: key, status: "sent" }, orgB.n8nWebhookSecret))).status).toBe(404);
    expect((await ack(signed(ackUrl(orgA), { idempotencyKey: "otra-cosa", status: "sent" }, orgA.n8nWebhookSecret))).status).toBe(400);
  });

  it("la baja por WhatsApp revoca el permiso solo en esa organización", async () => {
    await prisma.workshopVehicle.update({ where: { id: vehicleId }, data: { proximoServicioKm: 1000, kilometrajeActual: 1200 } });
    expect((await listDue(orgA)).body!.reminders.map((r) => r.idempotencyKey)).toEqual([`wsr:${vehicleId}:next_service_km:km1000`]);
    const other = await revoke(signed(`http://localhost/api/webhooks/n8n/workshop-consent-revoke?orgId=${orgB.id}`, { phone: "528111111111" }, orgB.n8nWebhookSecret));
    expect(await other.json()).toMatchObject({ revoked: 0 });
    const res = await revoke(signed(`http://localhost/api/webhooks/n8n/workshop-consent-revoke?orgId=${orgA.id}`, { phone: "528111111111" }, orgA.n8nWebhookSecret));
    expect(await res.json()).toMatchObject({ ok: true, revoked: 1 });
    expect((await prisma.workshopReminderConsent.findFirstOrThrow({ where: { organizationId: orgA.id, customerId } })).source).toBe("optout");
    expect((await listDue(orgA)).body!.reminders).toHaveLength(0);
  });
});
