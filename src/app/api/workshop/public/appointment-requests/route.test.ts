// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rate: vi.fn(), available: vi.fn(), status: vi.fn(), create: vi.fn(), answer: vi.fn(), org: vi.fn(), repeated: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { organization: { findFirst: async () => ({ id: "org_reymen", name: "Reymen" }) } } }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: (...a: unknown[]) => mocks.rate(...a) }));
vi.mock("@/lib/workshop/landing", () => ({ getWolfLandingOrg: () => mocks.org() }));
vi.mock("@/lib/workshop/appointment-requests", async (original) => ({
  ...(await original<typeof import("@/lib/workshop/appointment-requests")>()),
  chatBookingAvailable: () => mocks.available(), getCustomerRequest: (...a: unknown[]) => mocks.status(...a), hasAppointmentRequest: (...a: unknown[]) => mocks.repeated(...a), requestAppointment: (...a: unknown[]) => mocks.create(...a), respondToAppointmentRequest: (...a: unknown[]) => mocks.answer(...a),
}));
const { AppointmentRequestError } = await import("@/lib/workshop/appointment-requests");
const { POST } = await import("./route");

const sessionId = "session_0123456789";
const WOLF = { origin: "https://wolf.example", "x-forwarded-host": "wolf.example" };
const send = (body: unknown, headers: Record<string, string> = WOLF) => POST(new NextRequest("http://localhost/api/workshop/public/appointment-requests", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "10.0.0.1", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));
const create = { action: "create", sessionId, requestKey: "request_0123456789", contactVersion: 0, name: "Luis Prueba", phone: "81 2345 6789", startsAt: "2026-12-07T15:00:00.000Z", consent: true };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("WORKSHOP_WOLF_SITE_ORIGIN", "https://wolf.example");
  mocks.org.mockResolvedValue({ id: "org_wolf", name: "Wolf" });
  mocks.available.mockResolvedValue(true);
  mocks.rate.mockResolvedValue({ allowed: true });
  mocks.create.mockResolvedValue({ request: { status: "pending" }, contactVersion: 1 });
  mocks.repeated.mockResolvedValue(false);
  mocks.status.mockResolvedValue(null);
  mocks.answer.mockResolvedValue({ status: "confirmed" });
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/workshop/public/appointment-requests", () => {
  it("solo atiende al sitio de Wolf", async () => {
    for (const headers of [{}, { origin: "https://reymen.mx" }, { origin: "https://wolf.example" }, { "x-forwarded-host": "wolf.example" }] as Record<string, string>[]) expect((await send(create, headers)).status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("consulta, pide y responde con la organización del servidor y la sesión del chat", async () => {
    expect(await (await send({ action: "status", sessionId })).json()).toEqual({ enabled: true, whatsappNotices: false, request: null });
    expect(mocks.status).toHaveBeenCalledWith("org_wolf", `web:${sessionId}`);
    const res = await send(create);
    expect(await res.json()).toEqual({ request: { status: "pending" }, contactVersion: 1 });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(mocks.create.mock.calls[0][0]).not.toHaveProperty("action");
    await send({ action: "answer", sessionId, requestId: "r1", version: 2, accept: true });
    expect(mocks.answer).toHaveBeenCalledWith({ organizationId: "org_wolf", requesterHandle: `web:${sessionId}`, requestId: "r1", expectedVersion: 2, accept: true });
  });

  it("apagado, se puede seguir viendo y respondiendo; sin organización de Wolf, no", async () => {
    mocks.available.mockResolvedValue(false);
    mocks.status.mockResolvedValue({ status: "proposed" });
    expect(await (await send({ action: "status", sessionId })).json()).toEqual({ enabled: false, whatsappNotices: false, request: { status: "proposed" } });
    expect((await send({ action: "answer", sessionId, requestId: "r1", version: 2, accept: false })).status).toBe(200);
    mocks.org.mockResolvedValue(null);
    expect((await send({ action: "status", sessionId })).status).toBe(404);
  });

  it("rechaza cuerpos inválidos, enormes o con campos que no le tocan al navegador", async () => {
    for (const bad of ["{", "", "x".repeat(9000), { action: "approve", sessionId }, { ...create, organizationId: "otra" }, { ...create, status: "APPROVED" }, { ...create, consent: false }, { action: "status", sessionId: "x" }, { action: "answer", sessionId, requestId: "r1", version: 2, accept: "sí" }]) {
      expect((await send(bad)).status).toBe(400);
    }
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.answer).not.toHaveBeenCalled();
  });

  it("el campo trampa parece éxito y no guarda nada", async () => {
    expect((await send({ ...create, website: "http://spam" })).status).toBe(200);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each([["slot_unavailable", 409], ["stale", 409], ["active_request", 409], ["capacity", 422], ["phone_limit", 429], ["unavailable", 404], ["not_found", 404]] as const)("traduce %s a %i", async (code, status) => {
    mocks.create.mockRejectedValue(new AppointmentRequestError(code));
    const res = await send(create);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: code });
  });

  it("el conflicto de teléfono dice la versión y la terminación; un fallo interno no filtra detalles", async () => {
    mocks.create.mockRejectedValueOnce(new AppointmentRequestError("contact_changed", { version: 2, phoneEnding: "0002" }));
    expect(await (await send(create)).json()).toEqual({ error: "contact_changed", version: 2, phoneEnding: "0002" });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.create.mockRejectedValueOnce(new Error("detalle interno"));
    const res = await send(create);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "server" });
  });

  it("los topes van del visitante al total", async () => {
    mocks.rate.mockImplementation(async (key: string) => (key.startsWith("wolf-appointment-create:") ? { allowed: false, retryAfterSeconds: 90 } : { allowed: true }));
    const res = await send(create);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("90");
    expect(mocks.rate.mock.calls.some(([key]) => key === "wolf-appointment-total")).toBe(false);
  });

  it("un reintento ya guardado no gasta topes ni se bloquea por ellos", async () => {
    mocks.repeated.mockResolvedValue(true);
    mocks.rate.mockImplementation(async (key: string) => ({ allowed: key.startsWith("wolf-appointment-any:") }));
    expect((await send(create)).status).toBe(200);
    expect(mocks.repeated).toHaveBeenCalledWith("org_wolf", `web:${sessionId}`, create.requestKey);
    expect(mocks.rate).toHaveBeenCalledTimes(1);
  });
});
