// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), decide: vi.fn(), slots: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: () => mocks.auth() }));
vi.mock("@/lib/modules", () => ({ assertModuleEnabled: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/workshop/appointment-requests", () => {
  class AppointmentRequestError extends Error { constructor(public code: string) { super(code); } }
  return { AppointmentRequestError, decideAppointmentRequest: mocks.decide, getProposalSlots: mocks.slots };
});
const { AppointmentRequestError } = await import("@/lib/workshop/appointment-requests");
const { decideAppointment, getAppointmentProposalSlots } = await import("./appointment-requests");

const signIn = (role: string, organizationId: string | null = "org_a") => mocks.auth.mockResolvedValue({ user: { id: "user_1", role, organizationId } });
const approve = { requestId: "r1", version: 1, decision: { type: "approve" as const } };

beforeEach(() => { vi.clearAllMocks(); mocks.decide.mockResolvedValue({ status: "APPROVED", repeated: false }); mocks.slots.mockResolvedValue([]); });

describe("acciones para decidir una cita", () => {
  it.each(["OWNER", "ADMIN", "SUPER_ADMIN", "MANAGER"])("%s puede decidir, con la organización de su sesión", async (role) => {
    signIn(role);
    expect(await decideAppointment({ ...approve, organizationId: "org_b" } as never)).toEqual({ success: true, status: "APPROVED" });
    expect(mocks.decide).toHaveBeenCalledWith({ organizationId: "org_a", userId: "user_1", requestId: "r1", expectedVersion: 1, decision: { type: "approve" } });
  });

  it.each(["AGENT", "VIEWER", "CLIENT"])("%s no puede decidir ni consultar horarios", async (role) => {
    signIn(role);
    await expect(decideAppointment(approve)).rejects.toThrow("Sin permisos");
    await expect(getAppointmentProposalSlots({ requestId: "r1", day: "2026-12-08" })).rejects.toThrow("Sin permisos");
    expect(mocks.decide).not.toHaveBeenCalled();
    expect(mocks.slots).not.toHaveBeenCalled();
  });

  it("sin sesión, sin organización o con datos raros no llega al servicio", async () => {
    mocks.auth.mockResolvedValue(null);
    await expect(decideAppointment(approve)).rejects.toThrow("No autorizado");
    signIn("OWNER", null);
    await expect(decideAppointment(approve)).rejects.toThrow("No autorizado");
    signIn("OWNER");
    await expect(decideAppointment({ ...approve, decision: { type: "confirm" } } as never)).rejects.toThrow("Datos inválidos");
    await expect(decideAppointment({ ...approve, version: 0 })).rejects.toThrow("Datos inválidos");
    expect(mocks.decide).not.toHaveBeenCalled();
  });

  it.each([["stale", /ya cambió/], ["past", /ya pasó/], ["slot_unavailable", /ya no está disponible/], ["not_found", /no encontrada/], ["not_configured", /no están configuradas/]] as const)("explica el error %s", async (code, text) => {
    signIn("OWNER");
    mocks.decide.mockRejectedValue(new AppointmentRequestError(code));
    await expect(decideAppointment(approve)).rejects.toThrow(text);
  });
});
