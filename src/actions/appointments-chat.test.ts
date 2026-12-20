// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeChatDb } from "@/test/fake-chat-db";

// Las acciones normales de Citas sobre una cita que se pidió en el chat, con base en memoria.
const db = createFakeChatDb();
vi.mock("@/lib/prisma", () => ({ prisma: new Proxy({}, { get: (_t, key) => db.client[key as keyof typeof db.client] }) }));
let role = "OWNER";
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "user_1", organizationId: "org_a", role } }) }));
vi.mock("@/lib/modules", () => ({ assertModuleEnabled: vi.fn(), hasModule: async () => true }));
vi.mock("@/lib/availability", () => ({ isWithinAvailability: async () => true }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/lib/metrics", () => ({ recordMetric: vi.fn(), METRIC_KEYS: {} }));
vi.mock("@/lib/push", () => ({ notifyInboundMessage: vi.fn() }));
vi.mock("@/lib/workshop/landing", () => ({ getWolfLandingOrg: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const { rescheduleAppointment, updateAppointmentStatus } = await import("./appointments");
const { getCustomerRequest } = await import("@/lib/workshop/appointment-requests");

const NINE = new Date("2030-01-07T15:00:00Z"), TEN = new Date("2030-01-07T16:00:00Z");
const half = (d: Date) => new Date(d.getTime() + 30 * 60_000);
const seen = (start=NINE)=>({status:"CONFIRMED" as const,startTime:start.toISOString(),endTime:half(start).toISOString()});
const move = (to: Date) => rescheduleAppointment({ appointmentId: "cita", startTime: to.toISOString(), endTime: half(to).toISOString() });
const notices = () => db.tables.message.map((m) => String(m.content));
const view = () => getCustomerRequest("org_a", "web:s");

beforeEach(async () => {
  role = "OWNER";
  db.reset();
  await db.client.organization.create({ data: { id: "org_a", timezone: "America/Monterrey" } });
  await db.client.conversation.create({ data: { id: "conv", organizationId: "org_a", channel: "webchat" } });
  await db.client.appointment.create({ data: { id: "cita", organizationId: "org_a", title: "Visita", startTime: NINE, endTime: half(NINE), status: "CONFIRMED", source: "wolf_chat" } });
});
const fromChat = (status = "APPROVED") => db.client.appointmentRequest.create({ data: { id: "sol", organizationId: "org_a", appointmentId: "cita", conversationId: "conv", requesterHandle: "web:s", requestKey: "k", lang: "es", status, version: 2 } });

describe("cambiar una cita ya autorizada del chat", () => {
  it("reprogramarla avisa en la conversación, lo ve el cliente y recuerda al equipo avisarle", async () => {
    await fromChat();
    expect(await move(TEN)).toEqual({ success: true, remindCustomer: true });
    expect(notices()).toEqual([expect.stringMatching(/^El taller cambió tu cita: ahora es el lunes, 7 de enero de 2030.*10:00/)]);
    expect(notices()[0]).not.toContain("..");
    expect(await view()).toMatchObject({ status: "confirmed", startsAt: TEN.toISOString(), version: 3, moved: true, live: true });
    // Cada cambio se avisa, también si vuelve a la hora de antes.
    await move(NINE);
    expect(notices()).toHaveLength(2);
    expect(db.tables.auditLog.map((a) => a.action)).toEqual(["appointment_request.staff_rescheduled", "appointment_request.staff_rescheduled"]);
  });

  it("guardar la misma hora o el mismo estado no avisa de nada", async () => {
    await fromChat();
    expect(await move(NINE)).toEqual({ success: true, remindCustomer: false });
    const write = vi.spyOn(db.client.appointment, "update");
    expect(await updateAppointmentStatus("cita", "CONFIRMED")).toEqual({ success: true, remindCustomer: false });
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
    expect(notices()).toEqual([]);
  });

  it("cancelarla avisa, y reactivarla vuelve a avisar", async () => {
    await fromChat();
    expect(await updateAppointmentStatus("cita", "CANCELLED",seen())).toEqual({ success: true, remindCustomer: true });
    expect(await view()).toMatchObject({ status: "cancelled", live: false });
    expect(await updateAppointmentStatus("cita", "CONFIRMED")).toEqual({ success: true, remindCustomer: true });
    expect(notices()).toEqual([expect.stringContaining("El taller canceló tu cita"), expect.stringContaining("Tu cita quedó confirmada")]);
  });

  it("reactivarla como Programada no dice que está confirmada, ni en el aviso ni al consultarla", async () => {
    await fromChat();
    await updateAppointmentStatus("cita", "CANCELLED",seen());
    expect(await updateAppointmentStatus("cita", "SCHEDULED")).toEqual({ success: true, remindCustomer: true });
    expect(notices().at(-1)).toMatch(/^El taller dejó tu cita programada para el .*Todavía no está confirmada\.$/);
    expect(await view()).toMatchObject({ status: "scheduled", live: true });
  });

  it("reactivar una que pasó por autorización exige poder autorizar; cancelarla, o reactivar una normal, no", async () => {
    role = "AGENT";
    await fromChat();
    await updateAppointmentStatus("cita", "CANCELLED",seen());
    for (const status of ["SCHEDULED", "CONFIRMED"] as const) await expect(updateAppointmentStatus("cita", status)).rejects.toThrow("Solo quien autoriza citas puede reactivar esta");
    expect(db.tables.appointment[0].status).toBe("CANCELLED");
    expect(notices()).toHaveLength(1);
    // El gerente también autoriza, así que también reactiva.
    role = "MANAGER";
    expect(await updateAppointmentStatus("cita", "CONFIRMED")).toEqual({ success: true, remindCustomer: true });
    role = "AGENT";
    await updateAppointmentStatus("cita", "CANCELLED",seen());
    db.tables.appointmentRequest.splice(0);
    expect(await updateAppointmentStatus("cita", "SCHEDULED")).toEqual({ success: true, remindCustomer: false });
  });

  it("«no asistió» no se confunde con una cancelación del taller", async () => {
    await fromChat();
    expect(await updateAppointmentStatus("cita", "NO_SHOW")).toEqual({ success: true, remindCustomer: false });
    expect(await view()).toMatchObject({ status: "no_show", live: false, version: 3 });
    expect(notices()).toEqual([expect.stringContaining("registró que no llegaste")]);
  });

  it("todo cambio de estado sube la versión y queda en la conversación con su propio texto", async () => {
    await fromChat();
    const seen: [string, number, boolean][] = [];
    for (const status of ["SCHEDULED", "CONFIRMED", "COMPLETED"] as const) {
      const { remindCustomer } = await updateAppointmentStatus("cita", status);
      const now = await view();
      seen.push([now!.status, now!.version, remindCustomer]);
    }
    expect(seen).toEqual([["scheduled", 3, true], ["confirmed", 4, true], ["completed", 5, false]]);
    expect(notices()).toEqual([expect.stringContaining("Todavía no está confirmada"), expect.stringContaining("Tu cita quedó confirmada"), expect.stringContaining("como atendida")]);
  });

  it("si otra persona la cambió al mismo tiempo, no se pisa ni se avisa", async () => {
    await fromChat();
    const real = db.client.appointment.findFirst;
    vi.spyOn(db.client.appointment, "findFirst").mockImplementationOnce(async (args) => { const seen = await real(args); db.tables.appointment[0].status = "CANCELLED"; return seen; });
    await expect(updateAppointmentStatus("cita", "SCHEDULED")).rejects.toThrow("Otra persona cambió esta cita");
    expect(db.tables.appointment[0].status).toBe("CANCELLED");
    expect(notices()).toEqual([]);
  });

  it("si el aviso no se puede guardar, el cambio tampoco", async () => {
    await fromChat();
    vi.spyOn(db.client.message, "create").mockRejectedValueOnce(new Error("db"));
    await expect(updateAppointmentStatus("cita", "CANCELLED",seen())).rejects.toThrow("db");
    expect(db.tables.appointment[0].status).toBe("CONFIRMED");
  });

  it("una cita sin solicitud del chat funciona igual que siempre", async () => {
    expect(await move(TEN)).toEqual({ success: true, remindCustomer: false });
    expect(await updateAppointmentStatus("cita", "CANCELLED",seen(TEN))).toEqual({ success: true, remindCustomer: false });
    expect(db.tables.message).toHaveLength(0);
    expect(db.tables.appointment[0]).toMatchObject({ status: "CANCELLED", startTime: TEN });
  });
});

it("rechaza el horario anterior y no deja aviso de cancelación",async()=>{
  await fromChat();
  await move(TEN);
  await expect(updateAppointmentStatus("cita","CANCELLED",seen())).rejects.toThrow(/cambió/);
  await expect(updateAppointmentStatus("cita","CANCELLED",{...seen(TEN),status:"SCHEDULED"})).rejects.toThrow(/cambió/);
  await expect(updateAppointmentStatus("cita","CANCELLED")).rejects.toThrow(/cambió/);
  expect(notices()).toHaveLength(1);
  expect(db.tables.appointment[0].status).toBe("CONFIRMED");
});
