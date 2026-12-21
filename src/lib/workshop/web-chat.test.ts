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
/** Proveedor de IA de Wolf: devuelve texto crudo, como el real. */
const generate = vi.fn();
const says = (text: string) => generate.mockResolvedValue({ text, model: "test", inputTokens: 0, outputTokens: 0 });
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
vi.mock("@/lib/ai-draft", () => ({ isDraftProviderConfigured: () => true, generateText: (...a: unknown[]) => generate(...a) }));
vi.mock("@/lib/ai-auto-reply", () => ({ previewAgentReply: (...a: unknown[]) => preview(...a) }));
vi.mock("@/lib/webhook-ingest", () => ({ ingestWebhookEvent: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
const booking = vi.fn();
vi.mock("@/lib/workshop/appointment-requests", () => ({ chatAppointmentState: (...a: unknown[]) => booking(...a) }));
vi.mock("@/lib/workshop/landing", () => ({ getWolfLandingOrg: () => wolfOrg() }));

const { escalateUnansweredChats, reconcileChatContacts } = await import("./web-chat");
const { appointmentText, catalogIdOf, catalogText } = await import("./chat-catalog");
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
/** `op(n, versión que veía la pantalla)`. Un reintento repite ambos. */
const op = (n: number, contactVersion: number) => ({ operationId: `operation_${String(n).padStart(10, "0")}`, contactVersion });
const leave = (extra: Record<string, unknown> = {}) => leads.POST(post("leads", { ...contact, ...op(++operation, operation - 1), ...extra }, fromWolf));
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
  says('{"id":"services"}');
  mode.mockResolvedValue("AUTO");
  booking.mockResolvedValue("off");
  rateLimit.mockResolvedValue({ allowed: true });
});
afterEach(() => vi.unstubAllEnvs());

describe("a qué organización entra", () => {
  it("con el origen y el host de Wolf usa su organización y permite su CORS", async () => {
    const res = await say();
    expect(await res.json()).toEqual({ reply: catalogText("services", "es"), handoff: false, topic: "services" });
    expect(res.headers.get("access-control-allow-origin")).toBe(WOLF);
    expect(db.tables.conversation).toHaveLength(1);
    expect(db.tables.conversation[0].organizationId).toBe(WOLF_ORG.id);
    expect(generate.mock.calls[0][0]).toMatchObject({ organizationId: WOLF_ORG.id });
    expect(preview).not.toHaveBeenCalled();
  });

  it("reymen.mx conserva su organización, su contacto y sus respuestas", async () => {
    preview.mockResolvedValue({ action: "reply", reply: "Podemos agendar una demostración." });
    expect(await (await say({}, fromReymen)).json()).toEqual({ reply: "Podemos agendar una demostración.", handoff: false });
    expect(db.tables.conversation[0].organizationId).toBe(REYMEN_ORG.id);
    expect(db.tables.lead).toMatchObject([{ organizationId: REYMEN_ORG.id, name: "Visitante web", source: "webchat" }]);
    expect(wolfOrg).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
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

  it.each([["vacío", ""], ["inválido", "tallerwolf.com"], ["de otro protocolo", "ftp://wolf.example"]])("con el origen de Wolf %s, Wolf se rechaza aunque esté en WEB_ALLOWED_ORIGINS, y Reymen sigue igual", async (_name, value) => {
    vi.stubEnv("WORKSHOP_WOLF_SITE_ORIGIN", value);
    vi.stubEnv("WEB_ALLOWED_ORIGINS", `https://tallerwolf.com,https://test.tallerwolf.com,${WOLF},https://campana.reymen.example`);
    for (const headers of [{ origin: "https://tallerwolf.com" }, { origin: "https://test.tallerwolf.com", "x-forwarded-host": "app.reymen.mx" }, fromWolf]) {
      expect((await say({}, headers)).status).toBe(403);
      expect((await leads.POST(post("leads", contact, headers))).status).toBe(403);
    }
    expect(db.tables.conversation).toHaveLength(0);
    expect((await say({}, fromReymen)).status).toBe(200);
    expect((await say({}, { origin: "https://campana.reymen.example", "x-forwarded-host": "app.reymen.mx" })).status).toBe(200);
    expect(db.tables.conversation.every((c) => c.organizationId === REYMEN_ORG.id)).toBe(true);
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
    expect(generate).toHaveBeenCalledTimes(1);
    expect(rateLimit.mock.calls.some(([key]) => String(key).startsWith("public:chat-org:"))).toBe(false);
    expect((await say({ messageId, message: "Otro texto" })).status).toBe(409);
  });

  it("un reintento tras un fallo a medias contesta sin repetir el mensaje", async () => {
    const messageId = "message_0123456789";
    await processConversationEvent({ channel: "webchat", contactHandle: `web:${sessionId}`, message: { role: "USER", content: "¿Trabajan con Nissan?", externalId: `web:${messageId}` } }, WOLF_ORG.id, undefined, { anonymous: true, answeredByCaller: true });
    expect(await (await say({ messageId })).json()).toEqual({ reply: catalogText("services", "es"), handoff: false, topic: "services" });
    expect(roles()).toEqual(["USER", "ASSISTANT"]);
  });

  it.each([
    ["la escalan", { status: "ESCALATED" }],
    ["la toma alguien", { aiHandled: false, assignedToId: "user_1" }],
  ])("si %s mientras la IA redacta, la respuesta no se guarda ni se entrega", async (_name, change) => {
    generate.mockImplementation(async () => {
      Object.assign(db.tables.conversation[0], change);
      return { text: '{"id":"services"}' };
    });
    expect(await (await say()).json()).toMatchObject({ reply: null, handoff: true });
    expect(roles()).toEqual(["USER"]);
  });

  it("una conversación tomada por una persona guarda el mensaje y no llama a la IA", async () => {
    await say();
    Object.assign(db.tables.conversation[0], { aiHandled: false, assignedToId: "user_1" });
    generate.mockClear();
    expect(await (await say({ message: "¿Siguen ahí?" })).json()).toMatchObject({ handoff: true });
    expect(generate).not.toHaveBeenCalled();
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
    expect(generate).not.toHaveBeenCalled();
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

  it("el límite cuenta solo las que se escalan", async () => {
    for (let n = 0; n < 60; n++) {
      const c = await db.client.conversation.create({ data: { organizationId: WOLF_ORG.id, channel: "webchat", contactHandle: `web:otro_${n}`, lastMessageRole: "USER", lastMessageAt: new Date(0) } });
      await db.client.message.create({ data: { conversationId: c.id, role: "USER", content: "x", externalId: `contact:${n}` } });
    }
    await processConversationEvent({ channel: "webchat", contactHandle: `web:${sessionId}`, message: { role: "USER", content: "¿Hola?", externalId: "web:message_0123456789" } }, WOLF_ORG.id, undefined, { anonymous: true, answeredByCaller: true });
    expect(await escalateUnansweredChats(new Date(), { limit: 1 })).toBe(1);
    expect(db.tables.conversation.at(-1)!.status).toBe("ESCALATED");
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

describe("la IA solo elige; nunca escribe al visitante", () => {
  const PROMISES = ["Ya estás en el calendario del taller", "Your appt is locked in", "Tu lugar está confirmado para el viernes", "<b>Te esperamos hoy</b>"];
  const MALICIOUS = [
    ...PROMISES,
    ...PROMISES.map((reply) => JSON.stringify({ action: "reply", reply })),
    ...PROMISES.map((reply) => JSON.stringify({ id: "hours", reply })),
    ...PROMISES.map((reply) => JSON.stringify({ id: reply })),
    ...PROMISES.map((reply) => `{"id":"hours"} ${reply}`),
    "", "null", "[]", '{"id":"handoff"}', '{"id":"constructor"}',
  ];
  const onlyApproved = () => {
    for (const m of db.tables.message) {
      if (m.role === "ASSISTANT") expect(catalogIdOf(String(m.content)), String(m.content)).not.toBeNull();
      for (const promise of PROMISES) expect(String(m.content)).not.toContain(promise);
    }
  };

  it.each(MALICIOUS)("si el proveedor devuelve %j pasa a una persona, también al reintentar y en el reloj", async (text) => {
    says(text);
    const messageId = "message_0123456789";
    const first = await (await say({ messageId, message: "¿Me dan servicio el finde?" })).json();
    expect(first).toEqual({ reply: null, handoff: true, notice: expect.any(String) });
    expect(await (await say({ messageId, message: "¿Me dan servicio el finde?" })).json()).toEqual(first);
    await escalateUnansweredChats(new Date(Date.now() + 3_600_000));
    await reconcileChatContacts();
    expect(db.tables.conversation[0].status).toBe("ESCALATED");
    expect(enqueueAutoReply).not.toHaveBeenCalled();
    onlyApproved();
  });

  it.each(["¿Me dan servicio el finde?", "Is there an appt for tmrw?", "¿Tienen espacio el viernes?"])("«%s» clasificado como cita recibe el texto aprobado en su idioma", async (message) => {
    says('{"id":"appointment"}');
    expect(await (await say({ message })).json()).toEqual({ reply: catalogText("appointment", "es"), handoff: false, topic: "appointment" });
    expect((await (await say({ message, lang: "en" })).json()).reply).toBe(catalogText("appointment", "en"));
    onlyApproved();
  });

  it.each([["form", "appointment_form"], ["status", "appointment_status"]] as const)("según lo que esa sesión puede hacer (%s) el servidor elige el texto, y el reintento lo repite", async (state, topic) => {
    booking.mockResolvedValue(state);
    says('{"id":"appointment"}');
    const messageId = "message_0123456789";
    const expected = { reply: appointmentText(state, "es"), handoff: false, topic };
    expect(await (await say({ messageId, message: "Quiero una cita" })).json()).toEqual(expected);
    expect(await (await say({ messageId, message: "Quiero una cita" })).json()).toEqual(expected);
    expect(booking).toHaveBeenCalledWith(WOLF_ORG.id, `web:${sessionId}`);
  });

  it("si lo guardado como respuesta no es un texto aprobado, un reintento no lo entrega", async () => {
    const messageId = "message_0123456789";
    await say({ messageId });
    db.tables.message.find((m) => m.role === "ASSISTANT")!.content = PROMISES[0];
    expect(db.tables.conversation[0].status).toBe("OPEN");
    expect(await (await say({ messageId })).json()).toMatchObject({ reply: null, handoff: true });
    expect(db.tables.conversation[0]).toMatchObject({ status: "ESCALATED", aiHandled: false });
    await say({ messageId });
    expect(db.tables.message.filter((m) => m.role === "SYSTEM")).toHaveLength(1);
  });

  it("la clasificación espera menos que el navegador (45 s)", async () => {
    await say();
    expect((generate.mock.calls[0][3] as { timeoutMs: number }).timeoutMs).toBeLessThanOrEqual(20_000);
  });

  it("un error, un rechazo o la falta de presupuesto pasan a una persona sin mostrar el detalle", async () => {
    generate.mockRejectedValueOnce(new Error("clave interna"));
    const res = await say();
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).not.toContain("clave interna");
    expect(JSON.stringify(db.tables.message)).not.toContain("clave interna");
    db.reset();
    generate.mockResolvedValueOnce({ refused: true, model: "test" });
    expect(await (await say()).json()).toMatchObject({ reply: null, handoff: true });
  });

  it("si pide a una persona no se llama a la IA", async () => {
    expect(await (await say({ message: "Quiero hablar con un asesor" })).json()).toMatchObject({ handoff: true });
    expect(generate).not.toHaveBeenCalled();
  });
});

describe("WhatsApp del visitante de Wolf", () => {
  it("crea el contacto al dejar sus datos, ligado a la conversación y con doNotContact", async () => {
    await say();
    expect(await (await leave({ message: "Ruido al frenar" })).json()).toEqual({ success: true, version: 1 });
    expect(db.tables.lead).toMatchObject([{ organizationId: WOLF_ORG.id, externalId: `webchat:${sessionId}`, name: "Luis Prueba", phone: "+528123456789", phoneKey: "8123456789", doNotContact: true, source: "webchat" }]);
    expect(db.tables.conversation).toMatchObject([{ status: "ESCALATED", aiHandled: false, contactPhone: "+528123456789", leadId: db.tables.lead[0].id }]);
    expect(db.tables.message.at(-1)!.content).toMatch(/^Ruido al frenar\n\n.*\+528123456789$/);
  });

  it("un reintento no duplica y una corrección actualiza el mismo contacto", async () => {
    expect(await (await leave(op(1, 0))).json()).toEqual({ success: true, version: 1 });
    expect(await (await leave(op(1, 0))).json()).toEqual({ success: true, version: 1 });
    expect(db.tables.message).toHaveLength(1);
    expect(await (await leave({ contact: "81 9999 0000", ...op(2, 1) })).json()).toEqual({ success: true, version: 2 });
    expect(db.tables.lead).toMatchObject([{ phone: "+528199990000", phoneKey: "8199990000" }]);
    expect(db.tables.conversation[0].contactPhone).toBe("+528199990000");
    expect(db.tables.message).toHaveLength(2);
  });

  const C = { contact: "81 3333 0000" };
  const conflict = async (res: Response, version: number, phoneEnding: string) => {
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Contact changed", version, phoneEnding });
  };
  describe.each([["con cupo", false], ["con el plan lleno", true]])("orden de las correcciones, %s", (_name, full) => {
    beforeEach(() => { planFull = full; });
    const settle = async () => { planFull = false; await reconcileChatContacts(); return phones(); };

    it("A → B → reintento de A: deja B y avisa que A no se aplicó", async () => {
      await leave({ ...A, ...op(1, 0) });
      await leave({ ...B, ...op(2, 1) });
      await conflict(await leave({ ...A, ...op(1, 0) }), 2, "0000");
      expect(await settle()).toEqual(["+528122220000", "+528122220000"]);
    });

    it("dos pestañas: la atrasada recibe conflicto, queda anotada y al confirmar se aplica", async () => {
      await leave({ ...A, ...op(1, 0) });
      await leave({ ...B, ...op(2, 1) });
      await conflict(await leave({ ...C, ...op(3, 1) }), 2, "0000");
      await conflict(await leave({ ...C, ...op(3, 1) }), 2, "0000");
      expect(db.tables.message.filter((m) => String(m.content).includes("sin confirmarlo"))).toHaveLength(1);
      expect(db.tables.conversation[0].contactPhone).toBe("+528122220000");
      expect(await (await leave({ ...C, ...op(4, 2) })).json()).toEqual({ success: true, version: 3 });
      expect(await settle()).toEqual(["+528133330000", "+528133330000"]);
    });

    it("A → B → A a propósito deja A en un solo contacto", async () => {
      await leave({ ...A, ...op(1, 0) });
      await leave({ ...B, ...op(2, 1) });
      expect((await leave({ ...A, ...op(3, 2) })).status).toBe(200);
      expect(await settle()).toEqual(["+528111110000", "+528111110000"]);
      expect(db.tables.lead).toHaveLength(1);
    });

    it("tras recargar sin haber visto la respuesta, repetir los mismos datos no es conflicto ni duplica", async () => {
      await leave({ ...A, ...op(1, 0) });
      expect(await (await leave({ ...A, ...op(2, 0) })).json()).toEqual({ success: true, version: 1 });
      expect(db.tables.message.filter((m) => m.role === "USER")).toHaveLength(1);
    });
  });

  it("la nota de un conflicto lleva también lo que escribió el visitante", async () => {
    await leave({ ...A, ...op(1, 0) });
    await leave({ ...B, ...op(2, 1) });
    await leave({ ...C, ...op(3, 1), message: "Es urgente, no frena" });
    const note = db.tables.message.find((m) => String(m.content).includes("sin confirmarlo"))!;
    expect(note.content).toContain("+528133330000");
    expect(note.content).toContain("Su mensaje: Es urgente, no frena");
  });

  describe("si el equipo ya cerró la conversación", () => {
    const close = () => { db.tables.conversation.at(-1)!.status = "RESOLVED"; };

    it("al volver a escribir, la nueva lleva nombre, teléfono y contacto vigentes", async () => {
      await leave({ ...A, ...op(1, 0) });
      await leave({ ...B, ...op(2, 1) });
      close();
      says('{"id":"handoff"}');
      expect(await (await say({ message: "¿Siguen ahí?" })).json()).toMatchObject({ handoff: true });
      expect(db.tables.conversation).toHaveLength(2);
      expect(db.tables.conversation[1]).toMatchObject({ status: "ESCALATED", contactName: "Luis Prueba", contactPhone: "+528122220000", phoneKey: "8122220000", leadId: db.tables.lead[0].id });
      expect(db.tables.lead).toHaveLength(1);
    });

    it("con el contacto pendiente por cupo, la nueva lleva el teléfono y se liga al conciliar", async () => {
      planFull = true;
      await leave({ ...A, ...op(1, 0) });
      close();
      await say({ message: "¿Siguen ahí?" });
      expect(db.tables.conversation[1]).toMatchObject({ contactPhone: "+528111110000", leadId: null });
      planFull = false;
      expect(await reconcileChatContacts()).toBe(1);
      expect(db.tables.conversation.map((c) => c.leadId)).toEqual([db.tables.lead[0].id, db.tables.lead[0].id]);
    });

    it("respeta el contacto con el que el equipo lo fusionó y el teléfono que corrigió", async () => {
      await leave({ ...A, ...op(1, 0) });
      const merged = await db.client.lead.create({ data: { organizationId: WOLF_ORG.id, name: "Cliente", phone: "+528100000009" } });
      db.tables.lead[0].deletedAt = new Date();
      db.tables.conversation[0].leadId = merged.id;
      close();
      await say({ message: "¿Siguen ahí?" });
      expect(db.tables.conversation[1].leadId).toBe(merged.id);
      expect(db.tables.lead[1].phone).toBe("+528100000009");
    });

    it("la nueva copia lo que el equipo corrigió en el contacto y no lo pisa con lo que dejó en el chat", async () => {
      await leave({ ...A, ...op(1, 0) });
      Object.assign(db.tables.lead[0], { name: "Luis Corregido" });
      close();
      await say({ message: "¿Siguen ahí?" });
      expect(db.tables.lead).toMatchObject([{ name: "Luis Corregido", phone: "+528111110000" }]);
      expect(db.tables.conversation[1]).toMatchObject({ contactName: "Luis Corregido", contactPhone: "+528111110000", leadId: db.tables.lead[0].id });
      db.tables.lead[0].phone = "+528100000009";
      db.tables.conversation[1].status = "RESOLVED";
      await say({ message: "Hola otra vez", messageId: undefined });
      expect(db.tables.conversation[2]).toMatchObject({ contactPhone: "+528100000009", phoneKey: "8100000009" });
    });

    it("quien no dejó sus datos, otra sesión y reymen.mx siguen sin teléfono", async () => {
      await leave({ ...A, ...op(1, 0) });
      close();
      await say({ sessionId: "session_9876543210" });
      await say({}, fromReymen);
      expect(db.tables.conversation.slice(1).map((c) => c.contactPhone)).toEqual([null, null]);
    });

    it.each([["el mismo envío", op(1, 0)], ["los mismos datos desde una pantalla atrasada", op(2, 0)]])("repetir %s abre otra y avisa, una sola vez", async (_name, again) => {
      await leave({ ...A, ...op(1, 0) });
      close();
      expect(await (await leave({ ...A, ...again })).json()).toEqual({ success: true, version: 2 });
      expect(await (await leave({ ...A, ...again })).json()).toEqual({ success: true, version: 2 });
      expect(db.tables.conversation).toHaveLength(2);
      expect(db.tables.conversation[1]).toMatchObject({ status: "ESCALATED", unreadCount: 1, contactPhone: "+528111110000", leadId: db.tables.lead[0].id });
    });
  });

  it("la misma llave con otros datos se rechaza", async () => {
    await leave({ ...A, ...op(1, 0) });
    expect((await leave({ ...B, ...op(1, 0) })).status).toBe(409);
    expect(phones()).toEqual(["+528111110000", "+528111110000"]);
  });

  it("los pendientes que no se pueden conciliar no tapan a los que sí, ni uno que falla detiene a los demás", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await db.client.conversation.create({ data: { organizationId: WOLF_ORG.id, channel: "webchat", contactHandle: "web:sin_permiso_guardado", contactPhone: "+528100000001" } });
    planFull = true;
    await leave({ ...A, ...op(1, 0) });
    await leave({ ...B, ...op(2, 0), sessionId: "session_9876543210" });
    planFull = false;
    const create = vi.spyOn(db.client.lead, "create").mockRejectedValueOnce(new Error("db"));
    expect(await reconcileChatContacts()).toBe(1);
    create.mockRestore();
    expect(await reconcileChatContacts({ limit: 1 })).toBe(1);
    expect(db.tables.lead.map((l) => l.phone).sort()).toEqual(["+528111110000", "+528122220000"]);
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

  it("otra persona en el mismo chat no cambia el contacto de quien tiene una cita en pie; queda nota y aviso", async () => {
    await leave({ ...A, ...op(1, 0) });
    const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000);
    const visit = await db.client.appointment.create({ data: { organizationId: WOLF_ORG.id, leadId: db.tables.lead[0].id, status: "PENDING_APPROVAL", startTime: soon(24), endTime: soon(25) } });
    const unread = Number(db.tables.conversation[0].unreadCount);
    expect((await leave({ ...B, name: "Ana Otra", ...op(2, 1) })).status).toBe(200);
    expect(db.tables.lead).toMatchObject([{ name: "Luis Prueba", phone: "+528111110000" }]);
    expect(db.tables.conversation).toMatchObject([{ contactName: "Luis Prueba", contactPhone: "+528111110000", status: "ESCALATED", unreadCount: unread + 1 }]);
    const notes = () => db.tables.message.filter((m) => m.role === "SYSTEM" && String(m.content).startsWith("Dejaron otros datos"));
    expect(notes()).toMatchObject([{ content: expect.stringMatching(/Ana Otra, \+528122220000.*Luis Prueba, \+528111110000/) }]);
    // Reintentar el mismo envío no repite la nota.
    await leave({ ...B, name: "Ana Otra", ...op(2, 1) });
    expect(notes()).toHaveLength(1);
    // Sin cita en pie, corregir el dato vuelve a funcionar.
    db.tables.appointment.find((a) => a.id === visit.id)!.status = "CANCELLED";
    await leave({ ...B, name: "Luis Prueba", ...op(3, 2) });
    expect(db.tables.lead).toMatchObject([{ name: "Luis Prueba", phone: "+528122220000" }]);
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
    for (const bad of [{ contact: "luis@example.com" }, { contact: "12345" }, { sessionId: undefined }, { operationId: undefined }, { contactVersion: undefined }, { contactVersion: -1 }, { consent: false }]) expect((await leave(bad)).status).toBe(400);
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
    for (const path of ["public/chat", "public/leads", "workshop/public/appointment-requests"]) {
      const block = conf.match(new RegExp(`location = /api/${path} \\{[\\s\\S]*?\\n    \\}`))?.[0] ?? "";
      for (const line of ["limit_except POST { deny all; }", "client_max_body_size 8k;", "limit_req zone=", "proxy_set_header X-Forwarded-Host $host;", `proxy_pass http://${upstream}:3000;`]) expect(block).toContain(line);
    }
    expect(conf).not.toMatch(/location[^{]*\/api\/public\/?\s*\{/);
  });

  it("ningún envío del sitio sigue una redirección", () => {
    for (const file of ["app.js", "booking.js"]) {
      const posts = readFileSync(`sites/taller-wolf/v8/assets/${file}`, "utf8").match(/method: ?["']POST["'],[^}]*/g) ?? [];
      expect(posts.length).toBeGreaterThan(0);
      for (const post of posts) expect(post).toMatch(/redirect: ?["']error["']/);
    }
  });

  it("el aviso de privacidad no promete plazos de conservación ni borrados automáticos", () => {
    const html = readFileSync("sites/taller-wolf/v8/privacidad.html", "utf8");
    expect(html).not.toMatch(/90 días desde|12 meses desde|90 days after|12 months after|se eliminan o se anonimizan|is deleted or anonymized/);
  });
});

it("guarda ambas dudas en Inbox y solo escala la segunda consecutiva", async () => {
  says('{"id":"clarify"}');
  expect(await (await say({ message: "xyz" })).json()).toMatchObject({ topic: "clarify", handoff: false });
  expect(await (await say({ message: "abc" })).json()).toMatchObject({ handoff: true });
  expect(db.tables.message.filter(m => m.role === "USER").map(m => m.content)).toEqual(["xyz", "abc"]);
  expect(db.tables.conversation[0].status).toBe("ESCALATED");
});
