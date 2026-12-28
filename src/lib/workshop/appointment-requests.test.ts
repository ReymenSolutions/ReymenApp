// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeChatDb } from "@/test/fake-chat-db";

// Sin PostgreSQL: base en memoria. La disponibilidad (arrival-booking) es la real.
const db = createFakeChatDb();
let maxLeads: number | null = null;
vi.mock("@/lib/prisma", () => ({ prisma: new Proxy({}, { get: (_t, key) => db.client[key as keyof typeof db.client] }) }));
vi.mock("@/lib/workshop/landing", () => ({ getWolfLandingOrg: async () => ({ id: "org_wolf", name: "Wolf" }) }));
vi.mock("@/lib/modules", () => ({ hasModule: async () => true }));
vi.mock("@/lib/plans", () => ({ getOrgLimits: async () => ({ leads: maxLeads }) }));
vi.mock("@/lib/metrics", () => ({ recordMetric: vi.fn(), METRIC_KEYS: { APPOINTMENTS_BOOKED: "booked", LEADS_CAPTURED: "leads" } }));
vi.mock("@/lib/push", () => ({ notifyInboundMessage: vi.fn() }));

const { recordMetric } = await import("@/lib/metrics");
const { getArrivalSlots } = await import("./arrival-booking");
const { chatAppointmentState, decideAppointmentRequest, getAppointmentBellItems, getCustomerRequest, getProposalSlots, getStaffRequest, processAppointmentRequests, requestAppointment, respondToAppointmentRequest, reviewHours, revokeStatusConsentByPhone } = await import("./appointment-requests");

const ORG = "org_wolf", OWNER = "user_owner";
const now = new Date("2026-12-04T12:00:00Z"); // viernes
const NINE = "2026-12-07T15:00:00.000Z", TEN = "2026-12-07T16:00:00.000Z"; // lunes 9:00 y 10:00 en Monterrey
const later = (hours: number) => new Date(now.getTime() + hours * 3_600_000);
const session = (n: number) => `session_${String(n).padStart(16, "0")}`;
let key = 0;
const ask = (extra: Record<string, unknown> = {}) => ({ sessionId: session(1), requestKey: `request_${String(++key).padStart(12, "0")}`, contactVersion: db.tables.message.filter((m) => String(m.externalId).startsWith("contact:")).length, name: "Luis Prueba", phone: "81 2345 6789", startsAt: NINE, consent: true as const, marca: "Nissan", modelo: "Sentra", notes: "Ruido al frenar", ...extra });
const decide = (decision: Parameters<typeof decideAppointmentRequest>[0]["decision"], expectedVersion = 1, extra: Record<string, unknown> = {}) =>
  decideAppointmentRequest({ organizationId: ORG, requestId: String(db.tables.appointmentRequest[0].id), expectedVersion, decision, userId: OWNER, now, ...extra });
const answer = (accept: boolean, expectedVersion: number, extra: Record<string, unknown> = {}) =>
  respondToAppointmentRequest({ organizationId: ORG, requesterHandle: `web:${session(1)}`, requestId: String(db.tables.appointmentRequest[0].id), expectedVersion, accept, now, ...extra });
const appointment = () => db.tables.appointment[0];
const notices = () => db.tables.message.filter((m) => m.role === "ASSISTANT").map((m) => String(m.content));
const events = (type: string) => db.tables.domainEvent.filter((e) => e.type === `appointment_request.${type}`);
const slots = async () => (await getArrivalSlots("2026-12-07", now)).slots;

beforeEach(async () => {
  vi.clearAllMocks();
  db.reset();
  maxLeads = null;
  for (const [k, v] of Object.entries({ WORKSHOP_WOLF_BOOKING_ENABLED: "true", WORKSHOP_WOLF_CHAT_BOOKING_ENABLED: "true", WORKSHOP_WOLF_ARRIVAL_SERVICE_ID: "service_arrival", WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS: "" })) vi.stubEnv(k, v);
  await db.client.organization.create({ data: { id: ORG, slug: "taller-wolf", isActive: true, timezone: "America/Monterrey" } });
  await db.client.service.create({ data: { id: "service_arrival", organizationId: ORG, isActive: true, durationMinutes: 30, bufferMinutes: 0 } });
  for (const dayOfWeek of [1, 2, 3, 4, 5]) await db.client.availabilityRule.create({ data: { organizationId: ORG, isActive: true, dayOfWeek, startMinute: 540, endMinute: 1140 } });
});
afterEach(() => vi.unstubAllEnvs());

describe("pedir una cita", () => {
  it("aparta el horario como pendiente, avisa al dueño y no la cuenta como cita agendada", async () => {
    expect(await slots()).toContain(NINE);
    expect(await requestAppointment(ask(), now)).toMatchObject({ request: { status: "pending", version: 1, startsAt: NINE, timezone: "America/Monterrey", inReview: false }, contactVersion: 1 });
    expect(appointment()).toMatchObject({ status: "PENDING_APPROVAL", source: "wolf_chat", organizationId: ORG });
    expect(await slots()).not.toContain(NINE);
    expect(db.tables.lead).toMatchObject([{ name: "Luis Prueba", phone: "+528123456789", doNotContact: true }]);
    expect(db.tables.conversation).toMatchObject([{ unreadCount: 1, lastMessageRole: "USER", leadId: db.tables.lead[0].id }]);
    expect(notices()).toEqual([expect.stringContaining("Todavía no está confirmada")]);
    expect(db.tables.message.map((m) => m.content).join(" ")).not.toContain("..");
    expect(events("owner_notice")).toHaveLength(1);
    expect(recordMetric).not.toHaveBeenCalledWith(ORG, "booked", expect.anything(), expect.anything());
  });

  it("repetir el envío devuelve la misma; con otros datos es conflicto", async () => {
    const data = ask();
    const first = await requestAppointment(data, now);
    expect(await requestAppointment(data, now)).toEqual(first);
    expect(db.tables.appointment).toHaveLength(1);
    expect(db.tables.message).toHaveLength(2);
    await expect(requestAppointment({ ...data, startsAt: TEN }, now)).rejects.toMatchObject({ code: "request_conflict" });
    await expect(requestAppointment({ ...data, sessionId: session(2) }, now)).rejects.toMatchObject({ code: "request_conflict" });
  });

  it("una pestaña atrasada no cambia el WhatsApp sin confirmarlo, ni aparta nada", async () => {
    await requestAppointment(ask(), now);
    await decide({ type: "reject" });
    const late = { phone: "81 9999 0000", startsAt: TEN, contactVersion: 0 };
    await expect(requestAppointment(ask(late), now)).rejects.toMatchObject({ code: "contact_changed", details: { version: 1, phoneEnding: "6789" } });
    expect(db.tables.appointment).toHaveLength(1);
    expect(await requestAppointment(ask({ ...late, contactVersion: 1 }), now)).toMatchObject({ contactVersion: 2 });
    expect(db.tables.lead).toMatchObject([{ phone: "+528199990000" }]);
  });

  it("solo una solicitud abierta por sesión", async () => {
    await requestAppointment(ask(), now);
    await expect(requestAppointment(ask({ startsAt: TEN }), now)).rejects.toMatchObject({ code: "active_request" });
    expect(db.tables.appointment).toHaveLength(1);
  });

  it("rechaza horario ocupado, fuera de horario, pasado, desalineado y demasiado lejano, sin dejar nada", async () => {
    await requestAppointment(ask(), now);
    const other = (startsAt: string) => requestAppointment(ask({ sessionId: session(2), startsAt }), now);
    await expect(other(NINE)).rejects.toMatchObject({ code: "slot_unavailable" });
    await expect(other("2026-12-07T06:00:00.000Z")).rejects.toMatchObject({ code: "slot_unavailable" });
    await expect(other("2026-12-06T16:00:00.000Z")).rejects.toMatchObject({ code: "slot_unavailable" });
    await expect(other("2026-12-07T15:10:00.000Z")).rejects.toMatchObject({ code: "slot_unavailable" });
    await expect(other("2026-12-03T15:00:00.000Z")).rejects.toMatchObject({ code: "date_invalid" });
    await expect(other("2027-03-01T15:00:00.000Z")).rejects.toMatchObject({ code: "date_invalid" });
    expect(db.tables.lead).toHaveLength(1);
    expect(db.tables.conversation).toHaveLength(1);
  });

  it("un cliente que ya existía con ese teléfono no se modifica ni se duplica; el dueño ve quién la pidió", async () => {
    await db.client.lead.create({ data: { organizationId: ORG, name: "Cliente anterior", phone: "+528123456789", phoneKey: "8123456789" } });
    await requestAppointment(ask(), now);
    expect(db.tables.lead).toMatchObject([{ name: "Cliente anterior", doNotContact: false }]);
    expect(db.tables.lead).toHaveLength(1);
    expect(appointment()).toMatchObject({ leadId: db.tables.lead[0].id, description: expect.stringContaining("La pidió: Luis Prueba") });
    expect(await getStaffRequest(ORG, String(appointment().id))).toMatchObject({ status: "PENDING" });
  });

  it("por teléfono cuenta solo las creadas: cinco en 24 horas, desde cualquier sesión", async () => {
    const other = (n: number, extra: Record<string, unknown> = {}) => ask({ sessionId: session(n), contactVersion: 0, ...extra });
    await requestAppointment(other(90, { phone: "81 5555 5555" }), now);
    // Intentos que no se concretan: no cuentan.
    for (let n = 10; n < 18; n++) await expect(requestAppointment(other(n), now)).rejects.toMatchObject({ code: "slot_unavailable" });
    for (let n = 20; n < 25; n++) {
      await requestAppointment(other(n, { startsAt: TEN }), now);
      db.tables.appointmentRequest.at(-1)!.status = "WITHDRAWN";
      db.tables.appointment.at(-1)!.status = "CANCELLED";
    }
    await expect(requestAppointment(other(30, { startsAt: TEN }), now)).rejects.toMatchObject({ code: "phone_limit" });
    expect(await requestAppointment(other(31, { startsAt: TEN }), later(24))).toMatchObject({ request: { status: "pending" } });
  });

  it("alternar números en el mismo chat no esquiva el tope de cada número", async () => {
    const close = () => { db.tables.appointmentRequest.at(-1)!.status = "WITHDRAWN"; db.tables.appointment.at(-1)!.status = "CANCELLED"; };
    for (let n = 0; n < 5; n++) {
      await requestAppointment(ask({ startsAt: TEN }), now); close();
      await requestAppointment(ask({ startsAt: TEN, phone: "81 5555 5555" }), now); close();
    }
    expect(db.tables.lead).toHaveLength(1);
    await expect(requestAppointment(ask({ startsAt: TEN }), now)).rejects.toMatchObject({ code: "phone_limit" });
    await expect(requestAppointment(ask({ startsAt: TEN, phone: "81 5555 5555" }), now)).rejects.toMatchObject({ code: "phone_limit" });
  });

  it("si el contacto tiene otra cita en pie, no cambia de nombre ni de teléfono; la ficha dice quién pidió esta", async () => {
    await requestAppointment(ask(), now);
    await decide({ type: "reject" });
    await db.client.appointment.create({ data: { organizationId: ORG, leadId: db.tables.lead[0].id, title: "Del taller", status: "SCHEDULED", startTime: new Date("2026-12-08T15:00:00Z"), endTime: new Date("2026-12-08T15:30:00Z") } });
    await requestAppointment(ask({ name: "Ana Otra", phone: "81 9999 0000", startsAt: TEN, whatsappConsent: true }), now);
    expect(db.tables.lead).toMatchObject([{ name: "Luis Prueba", phone: "+528123456789" }]);
    expect(db.tables.conversation).toMatchObject([{ contactName: "Luis Prueba", contactPhone: "+528123456789", unreadCount: 2 }]);
    expect(db.tables.message.filter((m) => m.role === "SYSTEM")).toMatchObject([{ content: expect.stringMatching(/Ana Otra, \+528199990000.*otra persona.*Luis Prueba/) }]);
    expect(db.tables.appointment.at(-1)).toMatchObject({ description: expect.stringContaining("La pidió: Ana Otra, +528199990000") });
    // El permiso es del número de esta cita, no del contacto.
    expect(db.tables.appointmentRequest.at(-1)).toMatchObject({ whatsappConsentPhone: "+528199990000", phoneKey: "8199990000" });
  });

  it("exige consentimiento y teléfono, y no acepta organización ni estado del navegador", async () => {
    for (const bad of [{ consent: false }, { phone: "abc1234567x" }, { organizationId: "otra" }, { status: "APPROVED" }]) {
      await expect(requestAppointment(ask(bad) as never, now)).rejects.toMatchObject({ code: "invalid" });
    }
  });

  it("apagada por defecto y sin cupo no aparta nada", async () => {
    maxLeads = 0;
    await expect(requestAppointment(ask(), now)).rejects.toMatchObject({ code: "capacity" });
    expect(db.tables.conversation).toHaveLength(0);
    vi.stubEnv("WORKSHOP_WOLF_CHAT_BOOKING_ENABLED", "");
    await expect(requestAppointment(ask(), now)).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("decidir", () => {
  beforeEach(async () => { await requestAppointment(ask(), now); });

  it("autorizar confirma la cita y solo entonces se lo dice al cliente", async () => {
    expect(notices().join()).not.toMatch(/quedó confirmada/);
    expect(await decide({ type: "approve" })).toEqual({ status: "APPROVED", repeated: false });
    expect(appointment().status).toBe("CONFIRMED");
    expect(notices().at(-1)).toContain("Tu cita quedó confirmada");
    expect(await getCustomerRequest(ORG, `web:${session(1)}`, now)).toMatchObject({ status: "confirmed" });
    expect(recordMetric).toHaveBeenCalledWith(ORG, "booked", 1, now);
    expect(db.tables.auditLog.at(-1)).toMatchObject({ action: "appointment_request.approve", userId: OWNER, organizationId: ORG });
    expect(db.tables.lead[0].doNotContact).toBe(true);
  });

  it("la campana la muestra hasta que se decide, solo en su organización", async () => {
    expect(await getAppointmentBellItems(ORG, now)).toMatchObject([{ label: "Cita por autorizar", detail: expect.stringContaining("Luis Prueba"), href: `/portal/appointments/${appointment().id}` }]);
    expect(await getAppointmentBellItems("org_otra", now)).toEqual([]);
    await decide({ type: "approve" });
    expect(await getAppointmentBellItems(ORG, now)).toEqual([]);
  });

  it("con una cita confirmada por llegar no se puede pedir otra y siempre se ve la confirmada", async () => {
    await decide({ type: "approve" });
    await expect(requestAppointment(ask({ startsAt: TEN }), now)).rejects.toMatchObject({ code: "active_request" });
    expect(db.tables.appointment).toHaveLength(1);
    // Aunque exista una posterior ya cerrada, la vigente es la que se muestra.
    const other = await db.client.appointment.create({ data: { organizationId: ORG, startTime: new Date(TEN), endTime: new Date(TEN), status: "CANCELLED" } });
    await db.client.appointmentRequest.create({ data: { organizationId: ORG, appointmentId: other.id, requesterHandle: `web:${session(1)}`, requestKey: "posterior", status: "REJECTED", createdAt: later(1) } });
    expect(await getCustomerRequest(ORG, `web:${session(1)}`, now)).toMatchObject({ status: "confirmed", startsAt: NINE, live: true });
    // Ya pasada, sí puede pedir otra.
    const after = new Date("2026-12-07T15:30:00Z");
    expect(await requestAppointment(ask({ startsAt: TEN }), after)).toMatchObject({ request: { status: "pending", live: true } });
  });

  it("si el equipo canceló la confirmada, sí se puede pedir otra", async () => {
    await decide({ type: "approve" });
    appointment().status = "CANCELLED";
    expect(await getCustomerRequest(ORG, `web:${session(1)}`, now)).toMatchObject({ status: "cancelled", live: false });
    expect(await requestAppointment(ask({ startsAt: TEN }), now)).toMatchObject({ request: { status: "pending" } });
  });

  it("apagar las citas del chat detiene solo las nuevas", async () => {
    await decide({ type: "propose", startsAt: TEN });
    vi.stubEnv("WORKSHOP_WOLF_CHAT_BOOKING_ENABLED", "false");
    await expect(requestAppointment(ask({ sessionId: session(2) }), now)).rejects.toMatchObject({ code: "unavailable" });
    expect(await getCustomerRequest(ORG, `web:${session(1)}`, now)).toMatchObject({ status: "proposed" });
    expect(await answer(true, 2)).toMatchObject({ status: "confirmed" });
  });

  it("el chat ofrece ver la vigente, el formulario o agendar.html", async () => {
    vi.useFakeTimers({ now });
    try {
      expect(await chatAppointmentState(ORG, `web:${session(1)}`)).toBe("status");
      expect(await chatAppointmentState(ORG, `web:${session(2)}`)).toBe("form");
      vi.stubEnv("WORKSHOP_WOLF_CHAT_BOOKING_ENABLED", "false");
      expect(await chatAppointmentState(ORG, `web:${session(1)}`)).toBe("status");
      expect(await chatAppointmentState(ORG, `web:${session(2)}`)).toBe("off");
    } finally { vi.useRealTimers(); }
  });

  it("un doble toque no repite nada", async () => {
    await decide({ type: "approve" });
    const before = [db.tables.message.length, db.tables.auditLog.length];
    expect(await decide({ type: "approve" })).toEqual({ status: "APPROVED", repeated: true });
    expect([db.tables.message.length, db.tables.auditLog.length]).toEqual(before);
    expect(vi.mocked(recordMetric).mock.calls.filter((c) => String(c[1]) === "booked")).toHaveLength(1);
  });

  it("si otra persona ya decidió sobre esa versión, la segunda falla", async () => {
    await decide({ type: "reject" });
    await expect(decide({ type: "approve" }, 1, { userId: "user_admin" })).rejects.toMatchObject({ code: "stale" });
    await expect(decide({ type: "reject" }, 1, { userId: "user_admin" })).rejects.toMatchObject({ code: "stale" });
    expect(appointment().status).toBe("CANCELLED");
  });

  it("rechazar libera el horario", async () => {
    await decide({ type: "reject" });
    expect(await slots()).toContain(NINE);
    expect(await getCustomerRequest(ORG, `web:${session(1)}`, now)).toMatchObject({ status: "rejected" });
    // Ya cerrada, el cliente puede pedir otra.
    expect(await requestAppointment(ask({ startsAt: TEN }), now)).toMatchObject({ request: { status: "pending", startsAt: TEN }, contactVersion: 2 });
  });

  it("proponer otra hora mueve el apartado y espera al cliente; al aceptar queda confirmada", async () => {
    expect(await getProposalSlots(ORG, String(db.tables.appointmentRequest[0].id), "2026-12-07", now)).not.toContain(NINE);
    await decide({ type: "propose", startsAt: TEN });
    expect(appointment()).toMatchObject({ status: "PENDING_APPROVAL", startTime: new Date(TEN), endTime: new Date("2026-12-07T16:30:00.000Z") });
    expect(await slots()).toContain(NINE);
    expect(await slots()).not.toContain(TEN);
    expect(notices().at(-1)).toContain("propone otra hora");
    await expect(decide({ type: "approve" }, 2)).rejects.toMatchObject({ code: "stale" });
    expect(await answer(true, 2)).toMatchObject({ status: "confirmed", startsAt: TEN });
    expect(appointment().status).toBe("CONFIRMED");
    expect(events("owner_notice").map((e) => (e.payload as { kind: string }).kind)).toEqual(["review", "accepted"]);
    // Doble toque del cliente.
    expect(await answer(true, 2)).toMatchObject({ status: "confirmed" });
    expect(vi.mocked(recordMetric).mock.calls.filter((c) => String(c[1]) === "booked")).toHaveLength(1);
  });

  it("el cliente puede no aceptar; y no puede aceptar lo que nadie propuso ni responder por otra sesión", async () => {
    await expect(answer(true, 1)).rejects.toMatchObject({ code: "stale" });
    await expect(answer(false, 1, { requesterHandle: `web:${session(9)}` })).rejects.toMatchObject({ code: "not_found" });
    await decide({ type: "propose", startsAt: TEN });
    await expect(answer(true, 1)).rejects.toMatchObject({ code: "stale" });
    expect(await answer(false, 2)).toMatchObject({ status: "withdrawn" });
    expect(await slots()).toContain(TEN);
  });

  it("no propone una hora ocupada, fuera de horario ni la misma", async () => {
    await requestAppointment(ask({ sessionId: session(2), startsAt: TEN }), now);
    await expect(decide({ type: "propose", startsAt: TEN })).rejects.toMatchObject({ code: "slot_unavailable" });
    await expect(decide({ type: "propose", startsAt: "2026-12-07T06:00:00.000Z" })).rejects.toMatchObject({ code: "slot_unavailable" });
    await expect(decide({ type: "propose", startsAt: NINE })).rejects.toMatchObject({ code: "invalid" });
    expect(appointment().startTime).toEqual(new Date(NINE));
  });

  it("otra organización no la ve ni la decide", async () => {
    for (const decision of [{ type: "approve" }, { type: "reject" }, { type: "propose", startsAt: TEN }] as const) {
      await expect(decide(decision, 1, { organizationId: "org_otra" })).rejects.toMatchObject({ code: "not_found" });
    }
    expect(await getStaffRequest("org_otra", String(appointment().id))).toBeNull();
    expect(await getCustomerRequest("org_otra", `web:${session(1)}`, now)).toBeNull();
    expect(appointment().status).toBe("PENDING_APPROVAL");
  });

  it("ya pasada la hora no se puede autorizar", async () => {
    await expect(decide({ type: "approve" }, 1, { now: new Date("2026-12-07T15:00:00Z") })).rejects.toMatchObject({ code: "past" });
  });
});

describe("permiso para avisos de esta cita", () => {
  it("sin permiso no sale ningún aviso al cliente; con él, solo los de su estado y sin datos personales", async () => {
    await requestAppointment(ask(), now);
    await decide({ type: "approve" });
    expect(events("customer_notice")).toHaveLength(0);
    await requestAppointment(ask({ sessionId: session(2), startsAt: TEN, whatsappConsent: true }), now);
    expect(events("customer_notice")).toMatchObject([{ payload: { kind: "created", version: 1, channel: "whatsapp" } }]);
    expect(JSON.stringify(db.tables.domainEvent)).not.toMatch(/8123456789|Luis/);
    expect(db.tables.appointmentRequest[1]).toMatchObject({ whatsappConsentVersion: "wolf-appointment-status-v1", whatsappConsentPhone: "+528123456789" });
    expect(db.tables.lead.every((l) => l.doNotContact)).toBe(true);
  });

  it("la baja detiene los avisos siguientes, solo en su organización", async () => {
    await requestAppointment(ask({ whatsappConsent: true }), now);
    expect(await revokeStatusConsentByPhone("org_otra", "8123456789", now)).toBe(0);
    expect(await revokeStatusConsentByPhone(ORG, "528123456789", now)).toBe(1);
    await decide({ type: "approve" });
    expect(events("customer_notice")).toHaveLength(1);
    expect(notices().at(-1)).toContain("confirmada");
  });
});

describe("reloj", () => {
  it("a las X horas avisa una sola vez que está en revisión; sigue pendiente y se puede decidir", async () => {
    await requestAppointment(ask(), now);
    expect(await processAppointmentRequests(later(1.9))).toEqual({ expired: 0, reviewed: 0 });
    expect(await processAppointmentRequests(later(2))).toEqual({ expired: 0, reviewed: 1 });
    expect(await processAppointmentRequests(later(5))).toEqual({ expired: 0, reviewed: 0 });
    expect(notices().filter((n) => n.includes("en revisión"))).toHaveLength(1);
    expect(appointment().status).toBe("PENDING_APPROVAL");
    expect(await getCustomerRequest(ORG, `web:${session(1)}`, later(5))).toMatchObject({ status: "pending", inReview: true, version: 1 });
    expect(await decide({ type: "approve" }, 1, { now: later(5) })).toMatchObject({ status: "APPROVED" });
  });

  it("no avisa «en revisión» si el negocio ya respondió", async () => {
    await requestAppointment(ask(), now);
    await decide({ type: "propose", startsAt: TEN });
    expect(await processAppointmentRequests(later(3))).toEqual({ expired: 0, reviewed: 0 });
  });

  it("el plazo es configurable y un valor inválido usa 2 horas", () => {
    expect(reviewHours()).toBe(2);
    vi.stubEnv("WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS", "4");
    expect(reviewHours()).toBe(4);
    for (const bad of ["0", "-1", "abc", "1000"]) { vi.stubEnv("WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS", bad); expect(reviewHours()).toBe(2); }
  });

  it("un error en una solicitud no detiene el vencimiento ni el aviso de las demás, y se reintenta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await requestAppointment(ask(), now);
    await requestAppointment(ask({ sessionId: session(2), startsAt: TEN, contactVersion: 0 }), now);
    const write = vi.spyOn(db.client.message, "create").mockRejectedValueOnce(new Error("db"));
    expect(await processAppointmentRequests(later(3))).toEqual({ expired: 0, reviewed: 1 });
    expect(await processAppointmentRequests(later(3))).toEqual({ expired: 0, reviewed: 1 });
    write.mockRejectedValueOnce(new Error("db"));
    const after = new Date("2026-12-07T17:00:00Z");
    expect(await processAppointmentRequests(after)).toEqual({ expired: 1, reviewed: 0 });
    expect(await processAppointmentRequests(after)).toEqual({ expired: 1, reviewed: 0 });
    expect(db.tables.appointment.map((a) => a.status)).toEqual(["CANCELLED", "CANCELLED"]);
    write.mockRestore();
  });

  it("si llega la hora sin respuesta vence y se cancela, nunca se confirma", async () => {
    await requestAppointment(ask(), now);
    const at = new Date(NINE);
    expect(await getCustomerRequest(ORG, `web:${session(1)}`, at)).toMatchObject({ status: "expired" });
    expect(await processAppointmentRequests(at, { organizationId: "org_otra" })).toEqual({ expired: 0, reviewed: 0 });
    expect(await processAppointmentRequests(at)).toEqual({ expired: 1, reviewed: 0 });
    expect(appointment().status).toBe("CANCELLED");
    expect(db.tables.appointmentRequest[0].status).toBe("EXPIRED");
    expect(await processAppointmentRequests(at)).toEqual({ expired: 0, reviewed: 0 });
    expect(notices().filter((n) => n.includes("venció"))).toHaveLength(1);
  });
});
