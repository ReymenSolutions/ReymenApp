// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { createTestOrg, cleanupOrg } from "@/test/helpers";

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));

const { GET } = await import("./route");

function makeRequest(url: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(url, { headers });
}

describe("GET /api/v1/appointments/due-reminders", () => {
  let org: { id: string; n8nWebhookSecret: string };
  let otherOrg: { id: string; n8nWebhookSecret: string };

  beforeAll(async () => {
    org = await createTestOrg("Due Reminders Org");
    otherOrg = await createTestOrg("Due Reminders Other Org");
  });

  afterAll(async () => {
    await cleanupOrg(org.id);
    await cleanupOrg(otherOrg.id);
  });

  it("returns [] when no reminder rules are configured", async () => {
    const res = await GET(makeRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${org.id}`, { "x-api-key": org.n8nWebhookSecret }));
    const body = await res.json();
    expect(body.data).toEqual([]);
  });

  it("returns an appointment whose reminder window has opened and not yet been logged", async () => {
    const rule = await prisma.appointmentReminderRule.create({
      data: { organizationId: org.id, offsetMinutes: 60, template: "Hola {{contactName}}" },
    });
    const lead = await prisma.lead.create({ data: { organizationId: org.id, name: "Cliente Due", phone: "+15551112222" } });
    const apt = await prisma.appointment.create({
      data: {
        organizationId: org.id,
        leadId: lead.id,
        title: "Due Appointment",
        startTime: new Date(Date.now() + 30 * 60 * 1000), // 30 min out, within the 60-min window
        endTime: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const res = await GET(makeRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${org.id}`, { "x-api-key": org.n8nWebhookSecret }));
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ appointmentId: apt.id, ruleId: rule.id, contactName: "Cliente Due", contactPhone: "+15551112222" });
  });

  it("excludes an appointment whose reminder has already been logged", async () => {
    await prisma.appointmentReminderRule.deleteMany({ where: { organizationId: org.id } });
    const rule = await prisma.appointmentReminderRule.create({
      data: { organizationId: org.id, offsetMinutes: 60, template: "x" },
    });
    const apt = await prisma.appointment.create({
      data: { organizationId: org.id, title: "Already Sent", startTime: new Date(Date.now() + 30 * 60 * 1000), endTime: new Date(Date.now() + 60 * 60 * 1000) },
    });
    await prisma.appointmentReminderLog.create({ data: { appointmentId: apt.id, ruleId: rule.id } });

    const res = await GET(makeRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${org.id}`, { "x-api-key": org.n8nWebhookSecret }));
    const body = await res.json();
    expect(body.data.some((d: { appointmentId: string }) => d.appointmentId === apt.id)).toBe(false);
  });

  it("excludes an appointment whose reminder window has not opened yet", async () => {
    await prisma.appointmentReminderRule.deleteMany({ where: { organizationId: org.id } });
    const rule = await prisma.appointmentReminderRule.create({
      data: { organizationId: org.id, offsetMinutes: 60, template: "x" },
    });
    const apt = await prisma.appointment.create({
      data: { organizationId: org.id, title: "Too Far Out", startTime: new Date(Date.now() + 5 * 60 * 60 * 1000), endTime: new Date(Date.now() + 5.5 * 60 * 60 * 1000) },
    });

    const res = await GET(makeRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${org.id}`, { "x-api-key": org.n8nWebhookSecret }));
    const body = await res.json();
    expect(body.data.some((d: { appointmentId: string; ruleId: string }) => d.appointmentId === apt.id && d.ruleId === rule.id)).toBe(false);
  });

  it("excluye doNotContact, las reservas públicas de Wolf y las citas sin autorizar, sin perder las citas normales ni las que no tienen origen o contacto", async () => {
    // Empieza limpio: las pruebas anteriores dejan citas (y registros de recordatorio) en esta organización.
    await prisma.appointmentReminderLog.deleteMany({ where: { appointment: { organizationId: org.id } } });
    await prisma.appointment.deleteMany({ where: { organizationId: org.id } });
    await prisma.appointmentReminderRule.deleteMany({ where: { organizationId: org.id } });
    await prisma.appointmentReminderRule.create({ data: { organizationId: org.id, offsetMinutes: 60, template: "x" } });
    await prisma.appointmentReminderRule.create({ data: { organizationId: otherOrg.id, offsetMinutes: 60, template: "x" } });

    const ok = await prisma.lead.create({ data: { organizationId: org.id, name: "Acepta", phone: "+15550000001" } });
    const optedOut = await prisma.lead.create({ data: { organizationId: org.id, name: "No contactar", phone: "+15550000002", doNotContact: true } });
    const foreign = await prisma.lead.create({ data: { organizationId: otherOrg.id, name: "Otra organización", phone: "+15550000003" } });
    const create = (title: string, data: { source?: string; leadId?: string; status?: "PENDING_APPROVAL" | "SCHEDULED" | "CONFIRMED" }, organizationId = org.id) =>
      prisma.appointment.create({
        data: { organizationId, title, startTime: new Date(Date.now() + 30 * 60 * 1000), endTime: new Date(Date.now() + 60 * 60 * 1000), ...data },
      });

    await create("manual", { source: "manual", leadId: ok.id });
    await create("manual confirmada", { source: "manual", leadId: ok.id, status: "CONFIRMED" });
    await create("sin origen", { leadId: ok.id });
    await create("sin contacto", { source: "manual" });
    await create("sin origen ni contacto", {});
    await create("no contactar", { source: "manual", leadId: optedOut.id });
    await create("no contactar sin origen", { leadId: optedOut.id });
    // Con contacto que sí acepta: prueba que el origen excluye por sí solo, también ya confirmada.
    for (const source of ["wolf_web", "wolf_smartcard", "wolf_chat"]) {
      await create(`${source} agendada`, { source, leadId: ok.id });
      await create(`${source} confirmada`, { source, leadId: ok.id, status: "CONFIRMED" });
      await create(`${source} sin contacto`, { source });
    }
    // Ni el origen ni el contacto la excluyen: solo el estado.
    await create("sin autorizar", { source: "manual", leadId: ok.id, status: "PENDING_APPROVAL" });
    await create("ajena", { source: "manual", leadId: foreign.id }, otherOrg.id);

    const titles = async (o: typeof org) => {
      const res = await GET(makeRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${o.id}`, { "x-api-key": o.n8nWebhookSecret }));
      expect(res.status).toBe(200);
      return ((await res.json()).data as { title: string }[]).map((d) => d.title).sort();
    };
    try {
      expect(await titles(org)).toEqual(["manual", "manual confirmada", "sin contacto", "sin origen", "sin origen ni contacto"]);
      expect(await titles(otherOrg)).toEqual(["ajena"]);
    } finally {
      // Siempre se limpia la otra organización, aunque falle una expectativa, para no contaminar la prueba CRITICAL.
      await prisma.appointment.deleteMany({ where: { organizationId: otherOrg.id } });
      await prisma.appointmentReminderRule.deleteMany({ where: { organizationId: otherOrg.id } });
    }
  });

  it("CRITICAL: never returns another organization's appointments", async () => {
    const res = await GET(makeRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${otherOrg.id}`, { "x-api-key": otherOrg.n8nWebhookSecret }));
    const body = await res.json();
    expect(body.data).toEqual([]);
  });

  it("rejects a request authenticated with another org's key", async () => {
    const res = await GET(makeRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${org.id}`, { "x-api-key": otherOrg.n8nWebhookSecret }));
    expect(res.status).toBe(401);
  });

  it("rejects a request with no api key and no session", async () => {
    authMock.mockResolvedValue(null);
    const res = await GET(makeRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${org.id}`));
    expect(res.status).toBe(401);
  });
});
