// @vitest-environment node
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestUser, takeWolfSlug } from "@/test/helpers";
import { bookArrival, getArrivalSlots } from "./arrival-booking";
import { decideAppointmentRequest, processAppointmentRequests, requestAppointment, respondToAppointmentRequest } from "./appointment-requests";

// Solo con la base desechable de TEST_DATABASE_URL: lo que la base en memoria no puede probar (carreras y llaves reales).
const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
const { GET: dueReminders } = await import("@/app/api/v1/appointments/due-reminders/route");
const { updateAppointmentStatus, rescheduleAppointment } = await import("@/actions/appointments");

describe("citas del chat con autorización (PostgreSQL)", () => {
  let org: { id: string; n8nWebhookSecret: string }, owner: { id: string }, admin: { id: string };
  const now = new Date("2026-12-04T12:00:00Z");
  const NINE = "2026-12-07T15:00:00.000Z", TEN = "2026-12-07T16:00:00.000Z";
  const ask = (startsAt = NINE, extra: Record<string, unknown> = {}) => ({ sessionId: randomUUID(), requestKey: randomUUID(), contactVersion: 0, name: "Persona Prueba", phone: "8112345678", startsAt, consent: true as const, ...extra });
  const row = (id: string) => prisma.appointmentRequest.findUniqueOrThrow({ where: { id }, include: { appointment: true, conversation: { include: { messages: true } } } });
  const codes = (results: PromiseSettledResult<unknown>[]) => results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => (r.reason as { code?: string }).code);

  let release = async () => {};
  beforeAll(async () => {
    release = await takeWolfSlug();
    org = await createTestOrg("Chat appointments fixture");
    owner = await createTestUser(org.id, "OWNER", "appt-owner");
    admin = await createTestUser(org.id, "ADMIN", "appt-admin");
    await prisma.organization.update({ where: { id: org.id }, data: { slug: "taller-wolf", timezone: "America/Monterrey", customPlan: true } });
    for (const name of ["WORKSHOP", "CRM"] as const) await prisma.organizationModule.upsert({ where: { organizationId_module: { organizationId: org.id, module: name } }, create: { organizationId: org.id, module: name }, update: { status: "ACTIVE" } });
    const service = await prisma.service.create({ data: { organizationId: org.id, name: "Recepción", durationMinutes: 30 } });
    await prisma.availabilityRule.createMany({ data: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ organizationId: org.id, dayOfWeek, startMinute: 540, endMinute: 1140 })) });
    for (const [k, v] of Object.entries({ WORKSHOP_WOLF_LANDING_ENABLED: "true", WORKSHOP_WOLF_ORG_ID: org.id, WORKSHOP_WOLF_BOOKING_ENABLED: "true", WORKSHOP_WOLF_CHAT_BOOKING_ENABLED: "true", WORKSHOP_WOLF_ARRIVAL_SERVICE_ID: service.id })) vi.stubEnv(k, v);
  }, 60_000);
  beforeEach(async () => {
    await prisma.appointmentReminderLog.deleteMany({ where: { appointment: { organizationId: org.id } } });
    await prisma.appointment.deleteMany({ where: { organizationId: org.id } });
  });
  afterAll(async () => { vi.unstubAllEnvs(); if (org) await cleanupOrg(org.id); await release(); });

  it("dos clientes a la vez por el mismo horario: uno lo aparta y el otro no deja contacto", async () => {
    const before = await prisma.lead.count({ where: { organizationId: org.id } });
    const results = await Promise.allSettled([requestAppointment(ask(), now), requestAppointment(ask(), now)]);
    expect(codes(results)).toEqual(["slot_unavailable"]);
    expect(await prisma.lead.count({ where: { organizationId: org.id } })).toBe(before + 1);
  });

  it("el mismo envío repetido a la vez crea una sola solicitud", async () => {
    const data = ask();
    const [a, b] = await Promise.all([requestAppointment(data, now), requestAppointment(data, now)]);
    expect(a).toEqual(b);
    expect(await prisma.appointment.count({ where: { organizationId: org.id } })).toBe(1);
  });

  it("dos personas deciden a la vez: gana una y el cliente recibe un solo aviso", async () => {
    const { request: { id } } = await requestAppointment(ask(NINE, { whatsappConsent: true }), now);
    const base = { organizationId: org.id, requestId: id, expectedVersion: 1, now };
    const results = await Promise.allSettled([
      decideAppointmentRequest({ ...base, userId: owner.id, decision: { type: "approve" } }),
      decideAppointmentRequest({ ...base, userId: admin.id, decision: { type: "reject" } }),
    ]);
    expect(codes(results)).toEqual(["stale"]);
    const after = await row(id);
    expect(after.version).toBe(2);
    expect(after.appointment.status).toBe(after.status === "APPROVED" ? "CONFIRMED" : "CANCELLED");
    expect(after.conversation!.messages.filter((m) => m.externalId?.startsWith(`appt:${id}:v2:`))).toHaveLength(1);
    expect(await prisma.domainEvent.count({ where: { organizationId: org.id, subjectId: id, type: "appointment_request.customer_notice" } })).toBe(2);
  });

  it("doble toque simultáneo de la misma persona: una decisión, sin error", async () => {
    const { request: { id } } = await requestAppointment(ask(), now);
    const tap = () => decideAppointmentRequest({ organizationId: org.id, requestId: id, expectedVersion: 1, userId: owner.id, decision: { type: "approve" }, now });
    const results = await Promise.all([tap(), tap()]);
    expect(results.map((r) => r.repeated).sort()).toEqual([false, true]);
    expect(await prisma.auditLog.count({ where: { organizationId: org.id, resourceId: id, action: "appointment_request.approve" } })).toBe(1);
  });

  it("autorizar justo cuando vence deja un solo resultado coherente", async () => {
    const { request: { id } } = await requestAppointment(ask(), now);
    await Promise.allSettled([
      decideAppointmentRequest({ organizationId: org.id, requestId: id, expectedVersion: 1, userId: owner.id, decision: { type: "approve" }, now: new Date("2026-12-07T14:59:59Z") }),
      processAppointmentRequests(new Date(NINE), { organizationId: org.id }),
    ]);
    const after = await row(id);
    expect([["APPROVED", "CONFIRMED"], ["EXPIRED", "CANCELLED"]]).toContainEqual([after.status, after.appointment.status]);
  });

  it("dos relojes a la vez avisan «en revisión» una sola vez", async () => {
    const { request: { id } } = await requestAppointment(ask(), now);
    const at = new Date(now.getTime() + 2 * 3_600_000);
    await Promise.all([processAppointmentRequests(at, { organizationId: org.id }), processAppointmentRequests(at, { organizationId: org.id })]);
    const after = await row(id);
    expect(after.status).toBe("PENDING");
    expect(after.conversation!.messages.filter((m) => m.externalId?.endsWith(":in_review"))).toHaveLength(1);
  });

  it("la pendiente no se confirma ni se mueve con las acciones normales, y rechazada no se reactiva", async () => {
    authMock.mockResolvedValue({ user: { id: owner.id, organizationId: org.id, role: "OWNER" } });
    const { request: { id } } = await requestAppointment(ask(), now);
    const { appointmentId } = await row(id);
    await expect(updateAppointmentStatus(appointmentId, "CONFIRMED")).rejects.toThrow(/espera autorización/);
    await expect(rescheduleAppointment({ appointmentId, startTime: TEN, endTime: "2026-12-07T16:30:00.000Z" })).rejects.toThrow();
    await decideAppointmentRequest({ organizationId: org.id, requestId: id, expectedVersion: 1, userId: owner.id, decision: { type: "reject" }, now });
    await expect(updateAppointmentStatus(appointmentId, "SCHEDULED")).rejects.toThrow(/ya se cerró/);
  });

  it("reprogramar y cancelar una autorizada deja los avisos en la conversación y conserva la versión en orden", async () => {
    authMock.mockResolvedValue({ user: { id: owner.id, organizationId: org.id, role: "OWNER" } });
    const { request: { id } } = await requestAppointment(ask(), now);
    await decideAppointmentRequest({ organizationId: org.id, requestId: id, expectedVersion: 1, userId: owner.id, decision: { type: "approve" }, now });
    const { appointmentId } = await row(id);
    expect(await rescheduleAppointment({ appointmentId, startTime: TEN, endTime: "2026-12-07T16:30:00.000Z" })).toEqual({ success: true, remindCustomer: true });
    expect(await updateAppointmentStatus(appointmentId, "CANCELLED",{status:"CONFIRMED",startTime:TEN,endTime:"2026-12-07T16:30:00.000Z"})).toEqual({ success: true, remindCustomer: true });
    const after = await row(id);
    expect(after.version).toBe(4);
    expect(after.conversation!.messages.map((m) => m.externalId)).toEqual(expect.arrayContaining([`appt:${id}:v3:rescheduled`, `appt:${id}:v4:cancelled`]));
  });

  it("el tope por teléfono cuenta el número de cada solicitud, aunque el contacto cambie de número", async () => {
    const sessionId = randomUUID();
    const phones = ["8177770001", "8177770002"];
    const request = async (phone: string, contactVersion: number) => {
      const data = ask(NINE, { sessionId, phone, contactVersion });
      const { request: { id } } = await requestAppointment(data, now);
      await respondToAppointmentRequest({ organizationId: org.id, requesterHandle: `web:${sessionId}`, requestId: id, expectedVersion: 1, accept: false, now });
      return id;
    };
    for (let n = 0; n < 10; n++) await request(phones[n % 2], n);
    for (const phone of phones) await expect(request(phone, 10)).rejects.toMatchObject({ code: "phone_limit" });
    expect(await prisma.appointmentRequest.count({ where: { organizationId: org.id, phoneKey: phones[0] } })).toBe(5);
  });

  it("ni pendiente ni autorizada genera recordatorio", async () => {
    await prisma.appointmentReminderRule.create({ data: { organizationId: org.id, offsetMinutes: 60 * 24 * 365, template: "x" } });
    const real = new Date();
    const day = new Date(real.getTime() + 24 * 3_600_000);
    while (![1, 2, 3, 4, 5].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
    const { slots } = await getArrivalSlots(day.toISOString().slice(0, 10), real);
    const due = async () => (await (await dueReminders(new NextRequest(`http://localhost/api/v1/appointments/due-reminders?orgId=${org.id}`, { headers: { "x-api-key": org.n8nWebhookSecret } }))).json()).data;
    const { request: { id } } = await requestAppointment(ask(slots[0], { whatsappConsent: true }), real);
    expect(await due()).toEqual([]);
    await decideAppointmentRequest({ organizationId: org.id, requestId: id, expectedVersion: 1, userId: owner.id, decision: { type: "approve" } });
    expect(await due()).toEqual([]);
  });

  it("agendar.html no cambia: sigue agendando directo y respeta lo apartado por el chat", async () => {
    await requestAppointment(ask(), now);
    const arrival = (startsAt: string) => bookArrival({ requestKey: randomUUID(), name: "Web Prueba", phone: "8199998888", startsAt, consent: true, source: "web" }, now);
    await expect(arrival(NINE)).rejects.toMatchObject({ code: "slot_unavailable" });
    await arrival(TEN);
    expect(await prisma.appointment.findFirstOrThrow({ where: { organizationId: org.id, source: "wolf_web" }, include: { request: true } })).toMatchObject({ status: "SCHEDULED", request: null });
  });

  it("proponer y aceptar; borrar la cita borra su solicitud", async () => {
    const data = ask();
    const { request: { id } } = await requestAppointment(data, now);
    await decideAppointmentRequest({ organizationId: org.id, requestId: id, expectedVersion: 1, userId: owner.id, decision: { type: "propose", startsAt: TEN }, now });
    expect(await respondToAppointmentRequest({ organizationId: org.id, requesterHandle: `web:${data.sessionId}`, requestId: id, expectedVersion: 2, accept: true, now })).toMatchObject({ status: "confirmed", startsAt: TEN });
    await prisma.appointment.deleteMany({ where: { organizationId: org.id } });
    expect(await prisma.appointmentRequest.count({ where: { organizationId: org.id } })).toBe(0);
  });
});
