// @vitest-environment node
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeChatDb } from "@/test/fake-chat-db";
import { UserError } from "@/lib/user-error";

// Sin PostgreSQL: base en memoria y proveedor de IA simulado. La entrada del Inbox (processConversationEvent) es la real.
const WOLF_ORG = { id: "org_wolf", name: "Wolf" };
const REYMEN_ORG = { id: "org_reymen", name: "Reymen" };
const db = createFakeChatDb();
const wolfOrg = vi.fn<() => Promise<typeof WOLF_ORG | null>>();
const preview = vi.fn();
const mode = vi.fn();
const rateLimit = vi.fn();
const enqueueAutoReply = vi.fn();
let planFull = false;

vi.mock("@/lib/prisma", () => ({ prisma: new Proxy({}, { get: (_t, key) => (key === "organization" ? { findFirst: async () => REYMEN_ORG } : db.client[key as keyof typeof db.client]) }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: (...a: unknown[]) => rateLimit(...a) }));
vi.mock("@/lib/modules", () => ({ hasModule: async () => true }));
vi.mock("@/lib/metrics", () => ({ recordMetric: vi.fn(), METRIC_KEYS: {} }));
vi.mock("@/lib/push", () => ({ notifyInboundMessage: vi.fn(), notifyNewLead: vi.fn() }));
vi.mock("@/lib/crm-link", () => ({ findLeadByPhone: async () => null, linkOrphanConversations: vi.fn(), linkOrphanCustomers: vi.fn() }));
vi.mock("@/lib/plan-limits", () => ({
  withPlanCapacity: async (_org: string, _resource: string, work: (tx: unknown) => Promise<unknown>) => {
    if (planFull) throw new UserError("Alcanzaste el límite de leads de tu plan (1). Solicita más capacidad en Configuración.");
    return db.client.$transaction(work);
  },
}));
vi.mock("@/lib/ai-auto-jobs", () => ({ enqueueAutoReply: (...a: unknown[]) => enqueueAutoReply(...a), enqueuePipelineAnalysis: vi.fn() }));
vi.mock("@/lib/agent-mode", () => ({ getChannelMode: () => mode() }));
vi.mock("@/lib/ai-draft", () => ({ isDraftProviderConfigured: () => true }));
vi.mock("@/lib/ai-auto-reply", () => ({ previewAgentReply: (...a: unknown[]) => preview(...a) }));
vi.mock("@/lib/webhook-ingest", () => ({ ingestWebhookEvent: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/workshop/landing", () => ({ getWolfLandingOrg: () => wolfOrg() }));

const { escalateUnansweredChats, reconcileChatContacts } = await import("./web-chat");
const { SCHEDULE_REPLY } = await import("./chat-schedule");
const { processConversationEvent } = await import("@/lib/webhook-processors");
const chat = await import("@/app/api/public/chat/route");
const leads = await import("@/app/api/public/leads/route");

const WOLF = "https://wolf.example";
const sessionId = "session_0123456789";
const post = (path: string, body: unknown, headers: Record<string, string>) =>
  new NextRequest(`http://localhost/api/public/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "10.0.0.1", ...headers }, body: JSON.stringify(body) });
const fromWolf = { origin: WOLF, "x-forwarded-host": "wolf.example" };
const fromReymen = { origin: "https://reymen.mx" };
const say = (extra: Record<string, unknown> = {}, headers: Record<string, string> = fromWolf) => chat.POST(post("chat", { sessionId, message: "¿Trabajan con Nissan?", ...extra }, headers));
const contact = { name: "Luis Prueba", contact: "81 2345 6789", consent: true, sessionId };
let operation = 0;
/** Sin más datos es un envío nuevo de la persona; para un reintento se repite su `op(n)`. */
const op = (seq: number) => ({ operationId: `operation_${String(seq).padStart(10, "0")}`, operationSeq: seq });
const leave = (extra: Record<string, unknown> = {}) => leads.POST(post("leads", { ...contact, ...op(++operation), ...extra }, fromWolf));
const A = { contact: "81 1111 0000" }, B = { contact: "81 2222 0000" };
const phones = () => [db.tables.conversation[0].contactPhone, db.tables.lead[0]?.phone];
const roles = () => db.tables.message.map((m) => m.role);

beforeEach(() => {
  vi.clearAllMocks();
  db.reset();
  planFull = false;
  operation = 0;
  vi.stubEnv("WORKSHOP_WOLF_SITE_ORIGIN", WOLF);
  wolfOrg.mockResolvedValue(WOLF_ORG);
  preview.mockResolvedValue({ action: "reply", reply: "Sí, con gusto." });
  mode.mockResolvedValue("AUTO");
  rateLimit.mockResolvedValue({ allowed: true });
});
afterEach(() => vi.unstubAllEnvs());

describe("a qué organización entra", () => {
  it("con el origen y el host de Wolf usa su organización y permite su CORS", async () => {
    const res = await say();
    expect(await res.json()).toEqual({ reply: "Sí, con gusto.", handoff: false });
    expect(res.headers.get("access-control-allow-origin")).toBe(WOLF);
    expect(db.tables.conversation).toHaveLength(1);
    expect(db.tables.conversation[0].organizationId).toBe(WOLF_ORG.id);
    expect(preview.mock.calls[0][0]).toBe(WOLF_ORG.id);
  });

  it("reymen.mx conserva su organización, su contacto y sus respuestas", async () => {
    preview.mockResolvedValue({ action: "reply", reply: "Podemos agendar una demostración." });
    expect(await (await say({}, fromReymen)).json()).toEqual({ reply: "Podemos agendar una demostración.", handoff: false });
    expect(db.tables.conversation[0].organizationId).toBe(REYMEN_ORG.id);
    expect(db.tables.lead).toMatchObject([{ organizationId: REYMEN_ORG.id, name: "Visitante web", source: "webchat" }]);
    expect(wolfOrg).not.toHaveBeenCalled();
  });

  it.each([
    ["solo el origen de Wolf", { origin: WOLF }],
    ["origen de Wolf por otro host", { origin: WOLF, "x-forwarded-host": "app.reymen.mx" }],
    ["solo el host de Wolf", { "x-forwarded-host": "wolf.example" }],
    ["otro sitio por el host de Wolf", { ...fromReymen, "x-forwarded-host": "wolf.example" }],
    ["sin origen", {}],
    ["un origen no permitido", { origin: "https://malo.example" }],
  ] as [string, Record<string, string>][])("rechaza %s en ambos endpoints y no guarda nada", async (_name, headers) => {
    expect((await say({}, headers)).status).toBe(403);
    expect((await leads.POST(post("leads", contact, headers))).status).toBe(403);
    expect(db.tables.conversation).toHaveLength(0);
  });

  it("si Wolf no está disponible responde 503, sin caer en Reymen", async () => {
    wolfOrg.mockResolvedValue(null);
    expect((await say()).status).toBe(503);
    expect((await leave()).status).toBe(503);
    expect(db.tables.conversation).toHaveLength(0);
  });
});

describe("conversación", () => {
  it("un visitante anónimo no crea contacto en Wolf", async () => {
    await say();
    await say({ message: "¿Y con Honda?" });
    expect(db.tables.conversation).toHaveLength(1);
    expect(db.tables.lead).toHaveLength(0);
  });

  it("un reintento devuelve la misma respuesta sin duplicar mensajes ni volver a usar la IA o los cupos", async () => {
    const messageId = "message_0123456789";
    const first = await (await say({ messageId })).json();
    rateLimit.mockClear();
    expect(await (await say({ messageId })).json()).toEqual(first);
    expect(roles()).toEqual(["USER", "ASSISTANT"]);
    expect(preview).toHaveBeenCalledTimes(1);
    expect(rateLimit.mock.calls.some(([key]) => String(key).startsWith("public:chat-org:"))).toBe(false);
    expect((await say({ messageId, message: "Otro texto" })).status).toBe(409);
  });

  it("un reintento tras un fallo a medias contesta sin repetir el mensaje", async () => {
    const messageId = "message_0123456789";
    await processConversationEvent({ channel: "webchat", contactHandle: `web:${sessionId}`, message: { role: "USER", content: "¿Trabajan con Nissan?", externalId: `web:${messageId}` } }, WOLF_ORG.id, undefined, { anonymous: true, answeredByCaller: true });
    expect(await (await say({ messageId })).json()).toEqual({ reply: "Sí, con gusto.", handoff: false });
    expect(roles()).toEqual(["USER", "ASSISTANT"]);
  });

  it.each([
    ["la escalan", { status: "ESCALATED" }],
    ["la toma alguien", { aiHandled: false, assignedToId: "user_1" }],
  ])("si %s mientras la IA redacta, la respuesta no se guarda ni se entrega", async (_name, change) => {
    preview.mockImplementation(async () => {
      Object.assign(db.tables.conversation[0], change);
      return { action: "reply", reply: "Tarde" };
    });
    expect(await (await say()).json()).toMatchObject({ reply: null, handoff: true });
    expect(roles()).toEqual(["USER"]);
  });

  it("una conversación tomada por una persona guarda el mensaje y no llama a la IA", async () => {
    await say();
    Object.assign(db.tables.conversation[0], { aiHandled: false, assignedToId: "user_1" });
    preview.mockClear();
    expect(await (await say({ message: "¿Siguen ahí?" })).json()).toMatchObject({ handoff: true });
    expect(preview).not.toHaveBeenCalled();
    expect(db.tables.message.at(-1)).toMatchObject({ role: "USER", content: "¿Siguen ahí?" });
  });

  it("los mensajes del chat no entran a la cola automática; los demás canales sí", async () => {
    await say();
    await say({}, fromReymen);
    expect(enqueueAutoReply).not.toHaveBeenCalled();
    await processConversationEvent({ channel: "instagram", contactHandle: "@ana", contactName: "Ana", message: { role: "USER", content: "Hola" } }, "org_otro");
    expect(enqueueAutoReply).toHaveBeenCalledTimes(1);
    expect(db.tables.lead.filter((l) => l.organizationId === "org_otro")).toMatchObject([{ name: "Ana", source: "instagram" }]);
  });

  it("en Sugerir guarda el mensaje y pasa a una persona sin llamar a la IA", async () => {
    mode.mockResolvedValue("SUGGEST");
    expect(await (await say()).json()).toMatchObject({ reply: null, handoff: true });
    expect(db.tables.conversation[0].status).toBe("ESCALATED");
    expect(preview).not.toHaveBeenCalled();
  });

  it("un mensaje guardado que nadie contestó pasa a una persona, una sola vez", async () => {
    const write = (organizationId: string, handle: string) => processConversationEvent({ channel: "webchat", contactHandle: handle, message: { role: "USER", content: "¿Hola?", externalId: "web:message_0123456789" } }, organizationId, undefined, { anonymous: true, answeredByCaller: true });
    await write(WOLF_ORG.id, `web:${sessionId}`);
    await write(REYMEN_ORG.id, `web:${sessionId}`);
    const sentAt = (db.tables.conversation[0].lastMessageAt as Date).getTime();
    expect(await escalateUnansweredChats(new Date(sentAt + 9 * 60_000))).toBe(0);
    expect(await escalateUnansweredChats(new Date(sentAt + 11 * 60_000))).toBe(1);
    expect(await escalateUnansweredChats(new Date(sentAt + 20 * 60_000))).toBe(0);
    expect(db.tables.conversation.map((c) => c.status)).toEqual(["ESCALATED", "OPEN"]);
  });

  it("lo ya contestado no se escala", async () => {
    await say({ messageId: "message_0123456789" });
    expect(await escalateUnansweredChats(new Date(Date.now() + 3_600_000))).toBe(0);
  });

  it("limita a cada visitante antes de descontar del tope de todos", async () => {
    rateLimit.mockImplementation(async (key: string) => (key.startsWith("public:chat-visitor:") ? { allowed: false, retryAfterSeconds: 30 } : { allowed: true }));
    const res = await say();
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
    const calls = rateLimit.mock.calls as [string, { limit: number }][];
    expect(calls.some(([key]) => key.startsWith("public:chat-org:"))).toBe(false);
    expect(calls.find(([key]) => key.startsWith("public:chat-visitor:"))![1].limit).toBeLessThanOrEqual(240 / 4);
    expect(db.tables.message).toHaveLength(0);
  });
});

describe("fechas, espacio y citas: respuesta fija", () => {
  it.each(["¿Tienen espacio el viernes?", "Do you have space on Friday?", "¿Qué horario tienen?"])("el visitante pregunta «%s» y no se llama a la IA", async (message) => {
    expect(await (await say({ message })).json()).toEqual({ reply: SCHEDULE_REPLY.es, handoff: false });
    expect(preview).not.toHaveBeenCalled();
  });

  it.each(["Tu lugar está confirmado para el viernes", "Your spot is confirmed for Friday", "No puedo agendarte"])("la IA redacta «%s» y no se entrega ni se guarda", async (reply) => {
    preview.mockResolvedValue({ action: "reply", reply });
    expect(await (await say({ lang: "en" })).json()).toEqual({ reply: SCHEDULE_REPLY.en, handoff: false });
    expect(db.tables.message.some((m) => m.content === reply)).toBe(false);
  });

  it("un «sí, claro» de la IA después de la respuesta fija tampoco se entrega", async () => {
    await say({ message: "¿Tienen espacio el viernes?" });
    preview.mockResolvedValue({ action: "reply", reply: "Sí, claro." });
    expect(await (await say({ message: "¿Entonces sí?" })).json()).toEqual({ reply: SCHEDULE_REPLY.es, handoff: false });
  });

  it("si además pide a una persona, gana la persona", async () => {
    preview.mockResolvedValue({ action: "escalate", kind: "human", reason: "pidió a una persona" });
    expect(await (await say({ message: "Quiero cancelar mi cita" })).json()).toMatchObject({ handoff: true });
  });
});

describe("WhatsApp del visitante de Wolf", () => {
  it("crea el contacto al dejar sus datos, ligado a la conversación y con doNotContact", async () => {
    await say();
    expect(await (await leave({ message: "Ruido al frenar" })).json()).toEqual({ success: true });
    expect(db.tables.lead).toMatchObject([{ organizationId: WOLF_ORG.id, externalId: `webchat:${sessionId}`, name: "Luis Prueba", phone: "+528123456789", phoneKey: "8123456789", doNotContact: true, source: "webchat" }]);
    expect(db.tables.conversation).toMatchObject([{ status: "ESCALATED", aiHandled: false, contactPhone: "+528123456789", leadId: db.tables.lead[0].id }]);
    expect(db.tables.message.at(-1)!.content).toMatch(/^Ruido al frenar\n\n.*\+528123456789$/);
  });

  it("un reintento no duplica y una corrección actualiza el mismo contacto", async () => {
    await leave(op(1));
    await leave(op(1));
    expect(db.tables.message).toHaveLength(1);
    await leave({ contact: "81 9999 0000", ...op(2) });
    expect(db.tables.lead).toMatchObject([{ phone: "+528199990000", phoneKey: "8199990000" }]);
    expect(db.tables.conversation[0].contactPhone).toBe("+528199990000");
    expect(db.tables.message).toHaveLength(2);
  });

  it.each([["con cupo", false], ["con el plan lleno", true]])("A → B → reintento de A deja B (%s)", async (_name, full) => {
    planFull = full;
    await leave({ ...A, ...op(1) });
    await leave({ ...B, ...op(2) });
    expect((await leave({ ...A, ...op(1) })).status).toBe(200);
    expect(db.tables.message.filter((m) => m.role === "USER")).toHaveLength(2);
    planFull = false;
    await reconcileChatContacts();
    expect(phones()).toEqual(["+528122220000", "+528122220000"]);
  });

  it.each([["con cupo", false], ["con el plan lleno", true]])("si A llega por primera vez después de B, se anota pero no gana (%s)", async (_name, full) => {
    planFull = full;
    await leave({ ...B, ...op(2) });
    await leave({ ...A, ...op(1) });
    expect(db.tables.message.filter((m) => m.role === "USER").at(-1)!.content).toContain("llegó tarde");
    planFull = false;
    await reconcileChatContacts();
    expect(phones()).toEqual(["+528122220000", "+528122220000"]);
  });

  it.each([["con cupo", false], ["con el plan lleno", true]])("A → B → A a propósito deja A (%s)", async (_name, full) => {
    planFull = full;
    await leave({ ...A, ...op(1) });
    await leave({ ...B, ...op(2) });
    await leave({ ...A, ...op(3) });
    planFull = false;
    await reconcileChatContacts();
    expect(phones()).toEqual(["+528111110000", "+528111110000"]);
    expect(db.tables.lead).toHaveLength(1);
  });

  it("la misma llave con otros datos se rechaza", async () => {
    await leave({ ...A, ...op(1) });
    expect((await leave({ ...B, ...op(1) })).status).toBe(409);
    expect(phones()).toEqual(["+528111110000", "+528111110000"]);
  });

  it("los pendientes que no se pueden conciliar no tapan a los que sí", async () => {
    await db.client.conversation.create({ data: { organizationId: WOLF_ORG.id, channel: "webchat", contactHandle: "web:sin_permiso_guardado", contactPhone: "+528100000001" } });
    planFull = true;
    await leave();
    planFull = false;
    expect(await reconcileChatContacts({ limit: 1 })).toBe(1);
  });

  it("no pisa el teléfono que corrigió el equipo ni toca a otro contacto con ese número", async () => {
    await db.client.lead.create({ data: { organizationId: WOLF_ORG.id, name: "Cliente anterior", phone: "+528123456789" } });
    await leave();
    expect(db.tables.lead).toHaveLength(2);
    expect(db.tables.lead[0].name).toBe("Cliente anterior");
    db.tables.lead[1].phone = "+528100000000";
    await leave({ contact: "81 9999 0000" });
    expect(db.tables.lead[1].phone).toBe("+528100000000");
    expect(db.tables.message.at(-1)!.content).toContain("+528199990000");
  });

  it("con el plan lleno queda pendiente a la vista y se concilia una sola vez cuando hay cupo, con el último teléfono", async () => {
    planFull = true;
    expect((await leave()).status).toBe(200);
    expect((await leave({ contact: "81 9999 0000" })).status).toBe(200);
    expect(db.tables.lead).toHaveLength(0);
    expect(db.tables.conversation).toMatchObject([{ status: "ESCALATED", contactName: "Luis Prueba", contactPhone: "+528199990000", leadId: null }]);
    expect(db.tables.message.filter((m) => String(m.content).startsWith("Contacto pendiente"))).toHaveLength(1);
    expect(await reconcileChatContacts()).toBe(0);

    planFull = false;
    expect(await reconcileChatContacts({ organizationId: "org_otro" })).toBe(0);
    expect(await reconcileChatContacts()).toBe(1);
    expect(await reconcileChatContacts()).toBe(0);
    expect(db.tables.lead).toMatchObject([{ phone: "+528199990000", doNotContact: true, externalId: `webchat:${sessionId}` }]);
    expect(db.tables.conversation[0].leadId).toBe(db.tables.lead[0].id);
  });

  it("no repite un texto que el chat sí había guardado", async () => {
    const messageId = "message_0123456789";
    await say({ messageId, message: "Ruido al frenar" });
    await leave({ message: "Ruido al frenar", messageId });
    expect(db.tables.message.filter((m) => String(m.content).includes("Ruido al frenar"))).toHaveLength(1);
  });

  it("exige WhatsApp, sesión y consentimiento; el campo trampa no guarda nada", async () => {
    for (const bad of [{ contact: "luis@example.com" }, { contact: "12345" }, { sessionId: undefined }, { operationId: undefined }, { operationSeq: 0 }, { consent: false }]) expect((await leave(bad)).status).toBe(400);
    expect((await leave({ website: "http://spam" })).status).toBe(200);
    expect(db.tables.conversation).toHaveLength(0);
  });

  it("un fallo al guardar se informa como error y no deja nada a medias", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const create = vi.spyOn(db.client.lead, "create").mockRejectedValueOnce(new Error("db"));
    expect((await leave()).status).toBe(500);
    expect(db.tables.conversation).toHaveLength(0);
    create.mockRestore();
  });
});

describe("sitio de Wolf", () => {
  it.each([["docker/nginx.wolf-site.conf", "reymen-test-app"], ["docker/nginx.wolf-production.conf", "reymen-ai-ops-preview"]])("%s solo envía a %s", (file, upstream) => {
    const conf = readFileSync(file, "utf8");
    const targets = [...conf.matchAll(/proxy_pass\s+([^;]+);/g)].map((m) => m[1]);
    expect(new Set(targets)).toEqual(new Set([`http://${upstream}:3000`]));
    for (const path of ["chat", "leads"]) {
      const block = conf.match(new RegExp(`location = /api/public/${path} \\{[\\s\\S]*?\\n    \\}`))?.[0] ?? "";
      for (const line of ["limit_except POST { deny all; }", "client_max_body_size 8k;", "limit_req zone=", "proxy_set_header X-Forwarded-Host $host;", `proxy_pass http://${upstream}:3000;`]) expect(block).toContain(line);
    }
    expect(conf).not.toMatch(/location[^{]*\/api\/public\/?\s*\{/);
  });

  it("el aviso de privacidad no promete plazos de conservación ni borrados automáticos", () => {
    const html = readFileSync("sites/taller-wolf/v8/privacidad.html", "utf8");
    expect(html).not.toMatch(/90 días desde|12 meses desde|90 days after|12 months after|se eliminan o se anonimizan|is deleted or anonymized/);
  });
});
