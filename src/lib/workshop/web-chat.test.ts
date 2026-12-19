// @vitest-environment node
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Sin base de datos: se simulan las consultas para probar el destino, los modos y los errores de ambos endpoints.
const WOLF_ORG = { id: "org_wolf", name: "Wolf" };
const REYMEN_ORG = { id: "org_reymen", name: "Reymen" };
const wolfOrg = vi.fn<() => Promise<typeof WOLF_ORG | null>>();
const processEvent = vi.fn<(payload: { message: { role: string; content: string } }, orgId: string) => Promise<{ conversationId: string }>>();
const preview = vi.fn();
const mode = vi.fn();
const rateLimit = vi.fn();
const updateConversation = vi.fn();
const updateLead = vi.fn();
const findLead = vi.fn();
const tx = {
  $queryRaw: vi.fn(),
  conversation: { findFirstOrThrow: vi.fn(async () => ({ leadId: "lead_1", escalatedAt: null })), update: updateConversation },
  lead: { findFirst: findLead, update: updateLead },
};
vi.mock("@/lib/prisma", () => ({
  prisma: {
    organization: { findFirst: vi.fn(async () => REYMEN_ORG) },
    conversation: { findFirst: vi.fn(async () => null), update: (...a: unknown[]) => updateConversation(...a) },
    message: { count: vi.fn(async () => 0), findMany: vi.fn(async () => [{ role: "USER", content: "hola" }]), create: vi.fn() },
    $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
  },
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: (...a: unknown[]) => rateLimit(...a) }));
vi.mock("@/lib/modules", () => ({ hasModule: async () => true }));
vi.mock("@/lib/agent-mode", () => ({ getChannelMode: () => mode() }));
vi.mock("@/lib/ai-draft", () => ({ isDraftProviderConfigured: () => true }));
vi.mock("@/lib/ai-auto-reply", () => ({ previewAgentReply: (...a: unknown[]) => preview(...a) }));
vi.mock("@/lib/webhook-processors", () => ({ processConversationEvent: (p: { message: { role: string; content: string } }, o: string) => processEvent(p, o), processLeadEvent: vi.fn() }));
vi.mock("@/lib/webhook-ingest", () => ({ ingestWebhookEvent: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/workshop/landing", () => ({ getWolfLandingOrg: () => wolfOrg() }));

const { promisesAppointment } = await import("./web-chat");
const chat = await import("@/app/api/public/chat/route");
const leads = await import("@/app/api/public/leads/route");

const WOLF = "https://wolf.example";
const sessionId = "session_0123456789";
const post = (path: string, body: unknown, headers: Record<string, string>) =>
  new NextRequest(`http://localhost/api/public/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "10.0.0.1", ...headers }, body: JSON.stringify(body) });
const fromWolf = { origin: WOLF, "x-forwarded-host": "wolf.example" };
const say = (headers: Record<string, string> = fromWolf) => chat.POST(post("chat", { sessionId, message: "hola" }, headers));
const contact = { name: "Luis Prueba", contact: "81 2345 6789", consent: true, sessionId };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("WORKSHOP_WOLF_SITE_ORIGIN", WOLF);
  wolfOrg.mockResolvedValue(WOLF_ORG);
  processEvent.mockResolvedValue({ conversationId: "conv_1" });
  preview.mockResolvedValue({ action: "reply", reply: "Con gusto." });
  mode.mockResolvedValue("AUTO");
  rateLimit.mockResolvedValue({ allowed: true });
  findLead.mockResolvedValue({ id: "lead_1", metadata: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("chat: a qué organización entra", () => {
  it("el origen de Wolf usa la organización de Wolf y permite su CORS", async () => {
    const res = await say();
    expect(await res.json()).toEqual({ reply: "Con gusto.", handoff: false });
    expect(res.headers.get("access-control-allow-origin")).toBe(WOLF);
    expect(processEvent.mock.calls.map((c) => c[1])).toEqual([WOLF_ORG.id, WOLF_ORG.id]);
    expect(preview.mock.calls[0][0]).toBe(WOLF_ORG.id);
  });

  it("reymen.mx conserva su organización", async () => {
    await say({ origin: "https://reymen.mx" });
    expect(processEvent.mock.calls.every((c) => c[1] === REYMEN_ORG.id)).toBe(true);
    expect(wolfOrg).not.toHaveBeenCalled();
  });

  it("si Wolf no está disponible responde 503, sin caer en Reymen", async () => {
    wolfOrg.mockResolvedValue(null);
    expect((await say()).status).toBe(503);
    expect((await leads.POST(post("leads", contact, fromWolf))).status).toBe(503);
    expect(processEvent).not.toHaveBeenCalled();
  });

  it("por el host de Wolf exige el origen de Wolf", async () => {
    expect((await say({ "x-forwarded-host": "wolf.example" })).status).toBe(403);
    expect((await say({ "x-forwarded-host": "wolf.example", origin: "https://reymen.mx" })).status).toBe(403);
    expect((await say({ origin: "https://malo.example" })).status).toBe(403);
    expect(processEvent).not.toHaveBeenCalled();
  });
});

describe("chat: cuándo contesta la IA en Wolf", () => {
  it("en Sugerir guarda el mensaje y pasa a una persona sin llamar a la IA", async () => {
    mode.mockResolvedValue("SUGGEST");
    expect(await (await say()).json()).toMatchObject({ reply: null, handoff: true });
    expect(processEvent).toHaveBeenCalledTimes(1);
    expect(preview).not.toHaveBeenCalled();
  });

  it("no entrega una respuesta que da una cita por hecha", async () => {
    preview.mockResolvedValue({ action: "reply", reply: "Listo, tu cita quedó confirmada para mañana." });
    expect(await (await say()).json()).toMatchObject({ reply: null, handoff: true });
    expect(processEvent).toHaveBeenCalledTimes(1);
  });

  it("respeta el tope por organización", async () => {
    rateLimit.mockImplementation(async (key: string) => (key.startsWith("public:chat-org:") ? { allowed: false, retryAfterSeconds: 30 } : { allowed: true }));
    const res = await say();
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(processEvent).not.toHaveBeenCalled();
  });
});

describe("promisesAppointment", () => {
  it.each(["Tu cita quedó confirmada", "Ya agendé tu cita para el lunes", "Te aparté un lugar a las 10", "Your appointment is booked", "We have scheduled your appointment", "Reservé tu horario"])("detiene: %s", (text) => {
    expect(promisesAppointment(text)).toBe(true);
  });
  it.each(["Puedes pedir una cita en la página Agendar", "Abrimos de lunes a sábado", "Nuestro horario es de 9 a 7", "You can request an appointment on our site"])("deja pasar: %s", (text) => {
    expect(promisesAppointment(text)).toBe(false);
  });
});

describe("leads: WhatsApp del visitante de Wolf", () => {
  it("lo guarda en su conversación y completa el contacto anónimo con doNotContact", async () => {
    const res = await leads.POST(post("leads", { ...contact, message: "Ruido al frenar" }, fromWolf));
    expect(await res.json()).toEqual({ success: true });
    expect(processEvent.mock.calls[0][1]).toBe(WOLF_ORG.id);
    expect(processEvent.mock.calls[0][0].message.content).toMatch(/^Ruido al frenar\n\n.*\+528123456789$/);
    expect(updateConversation.mock.calls[0][0].data).toMatchObject({ status: "ESCALATED", contactPhone: "+528123456789", phoneKey: "8123456789" });
    expect(updateLead.mock.calls[0][0].data).toMatchObject({ name: "Luis Prueba", phone: "+528123456789", doNotContact: true });
  });

  it("no modifica un contacto que ya tenía sus datos", async () => {
    findLead.mockResolvedValue(null);
    expect((await leads.POST(post("leads", contact, fromWolf))).status).toBe(200);
    expect(updateLead).not.toHaveBeenCalled();
    expect(findLead.mock.calls[0][0].where).toMatchObject({ organizationId: WOLF_ORG.id, phone: null, email: null });
  });

  it("exige WhatsApp, sesión y consentimiento; el campo trampa no guarda nada", async () => {
    for (const bad of [{ contact: "luis@example.com" }, { contact: "12345" }, { sessionId: undefined }, { consent: false }]) {
      expect((await leads.POST(post("leads", { ...contact, ...bad }, fromWolf))).status).toBe(400);
    }
    expect((await leads.POST(post("leads", { ...contact, website: "http://spam" }, fromWolf))).status).toBe(200);
    expect(processEvent).not.toHaveBeenCalled();
  });

  it("un fallo al guardar se informa como error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    processEvent.mockRejectedValue(new Error("db"));
    expect((await leads.POST(post("leads", contact, fromWolf))).status).toBe(500);
  });
});

describe("nginx del sitio de Wolf", () => {
  it.each([["docker/nginx.wolf-site.conf", "reymen-test-app"], ["docker/nginx.wolf-production.conf", "reymen-ai-ops-preview"]])("%s solo envía a %s", (file, upstream) => {
    const conf = readFileSync(file, "utf8");
    const targets = [...conf.matchAll(/proxy_pass\s+([^;]+);/g)].map((m) => m[1]);
    expect(new Set(targets)).toEqual(new Set([`http://${upstream}:3000`]));
    for (const path of ["chat", "leads"]) {
      const block = conf.match(new RegExp(`location = /api/public/${path} \\{[\\s\\S]*?\\n    \\}`))?.[0] ?? "";
      expect(block).toContain("limit_except POST { deny all; }");
      expect(block).toContain("client_max_body_size 8k;");
      expect(block).toContain("limit_req zone=");
      expect(block).toContain(`proxy_pass http://${upstream}:3000;`);
    }
    expect(conf).not.toMatch(/location[^{]*\/api\/public\/?\s*\{/);
  });
});
