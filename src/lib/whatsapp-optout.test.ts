// @vitest-environment node
import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createTestOrg, cleanupOrg } from "@/test/helpers";
import { GET } from "@/app/api/v1/appointments/due-reminders/route";
import { prisma } from "./prisma";
import { getDueFollowUps } from "./follow-ups";
import { isOptedOut } from "./whatsapp-optout";
import { applyWhatsappOpt } from "./workshop/appointment-whatsapp";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const phone = "+525512345678";
const oldFormat = "+5215512345678";

it("conserva la primera ALTA frente a una BAJA atrasada y ordena eventos concurrentes por hora original", async () => {
  const { id } = await createTestOrg("Orden de bajas");
  try {
    const opt = (kind: "in" | "out", time: number) => applyWhatsappOpt(id, kind === "in" ? oldFormat : phone, kind, new Date(time));
    await opt("in", 3000);
    await opt("out", 2000);
    expect(await isOptedOut(id, phone)).toBe(false);
    await Promise.all([opt("out", 7000), opt("in", 6000), opt("out", 4000), opt("in", 5000)]);
    expect(await isOptedOut(id, oldFormat)).toBe(true);
    await opt("in", 7000);
    await opt("out", 7000);
    expect(await isOptedOut(id, phone)).toBe(false);
    expect(await prisma.whatsappOptOut.count({ where: { organizationId: id } })).toBe(1);
  } finally {
    await cleanupOrg(id);
  }
});

it("BAJA solo retira WhatsApp de los recordatorios de citas y seguimientos", async () => {
  const { id: organizationId, n8nWebhookSecret } = await createTestOrg("Canales de baja");
  try {
    const lead = await prisma.lead.create({ data: { organizationId, name: "Cliente", phone, status: "NEW" } });
    await prisma.appointment.create({ data: { organizationId, leadId: lead.id, title: "Cita", startTime: new Date(Date.now() + 900000), endTime: new Date(Date.now() + 1800000) } });
    for (const channel of ["whatsapp", "sms", "email", "otro"]) {
      const rule = { organizationId, channel, template: "Hola" };
      await prisma.followUpRule.create({ data: { ...rule, name: channel, triggerStatus: "NEW", delayMinutes: 0 } });
      await prisma.appointmentReminderRule.create({ data: { ...rule, offsetMinutes: 60 } });
    }
    await applyWhatsappOpt(organizationId, oldFormat, "out");
    const response = await GET(new NextRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${organizationId}`, { headers: { "x-api-key": n8nWebhookSecret } }));
    for (const rows of [(await response.json()).data, await getDueFollowUps(organizationId)]) {
      expect(rows.map((row: { channel: string }) => row.channel).sort()).toEqual(["email", "otro", "sms"]);
    }
  } finally {
    await cleanupOrg(organizationId);
  }
});
