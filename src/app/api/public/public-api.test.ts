// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { createTestOrg, createTestUser, cleanupOrg } from "@/test/helpers";

const preview = vi.fn();
vi.mock("@/lib/ai-auto-reply", () => ({ previewAgentReply: (...a: unknown[]) => preview(...a) }));
const choose = vi.fn();
vi.mock("@/lib/ai-draft", () => ({ isDraftProviderConfigured: () => true, generateText: (...a: unknown[]) => choose(...a) }));
type Mail = { to: string; subject: string; html: string; text?: string };
const sendEmail = vi.fn<(m: Mail) => Promise<{ sent: boolean }>>(async () => ({ sent: true }));
vi.mock("@/lib/email", () => ({ sendEmail: (m: Mail) => sendEmail(m) }));

const leads = await import("./leads/route");
const chat = await import("./chat/route");
const plans = await import("./plans/route");

let n = 0;
function req(path: string, body: unknown, headers: Record<string, string> = {}) {
  n += 1;
  return new NextRequest(`http://localhost/api/public/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": `10.${Math.floor(Math.random() * 250)}.${Math.floor(n / 250)}.${n % 250}`, ...headers },
    body: JSON.stringify(body),
  });
}
const ORIGIN = { origin: "https://reymen.mx" };

describe("API pública del sitio", () => {
  let org: { id: string; slug: string };

  beforeAll(async () => {
    org = await createTestOrg("Web Org");
    process.env.WEB_LEADS_ORG_SLUG = org.slug;
  });
  afterEach(() => {
    preview.mockReset();
    delete process.env.PUBLIC_PLANS_ENABLED;
  });
  afterAll(async () => {
    delete process.env.WEB_LEADS_ORG_SLUG;
    await cleanupOrg(org.id);
  });

  const lead = (extra: Record<string, unknown> = {}) => ({ name: "Ana Prueba", contact: "55 1234 5678", business: "Café Sol", vertical: "restaurantes", consent: true, ...extra });

  describe("leads", () => {
    it("rechaza un origen no permitido", async () => {
      const res = await leads.POST(req("leads", lead(), { origin: "https://malo.example" }));
      expect(res.status).toBe(403);
    });

    it("exige el consentimiento", async () => {
      const res = await leads.POST(req("leads", lead({ consent: false }), ORIGIN));
      expect(res.status).toBe(400);
    });

    it("crea el lead con WhatsApp normalizado y el consentimiento guardado", async () => {
      const res = await leads.POST(req("leads", lead(), ORIGIN));
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe("https://reymen.mx");
      const created = await prisma.lead.findFirstOrThrow({ where: { organizationId: org.id, phone: "+525512345678" } });
      expect(created).toMatchObject({ name: "Ana Prueba", source: "web" });
      expect(created.metadata).toMatchObject({ business: "Café Sol", consent: { accepted: true } });
    });

    it("avisa a los dueños con un correo con formato y sin HTML del visitante", async () => {
      const owner = await createTestUser(org.id, "OWNER", "web-owner");
      sendEmail.mockClear();
      const res = await leads.POST(req("leads", lead({ name: "Eva <b>Hack</b>", contact: "eva@example.com", message: "<script>x</script> hola" }), ORIGIN));
      expect(res.status).toBe(200);
      const mail = sendEmail.mock.calls.map((c) => c[0]).find((m) => m.to === owner.email);
      expect(mail).toBeTruthy();
      expect(mail!.html).toContain("Reymen");
      expect(mail!.html).toContain("Ver en el CRM");
      expect(mail!.html).not.toContain("<script>x");
      expect(mail!.html).toContain("&lt;b&gt;Hack");
    });

    it("el campo trampa parece éxito pero no guarda nada", async () => {
      const res = await leads.POST(req("leads", lead({ name: "Bot Malo", contact: "bot@spam.example", website: "http://spam" }), ORIGIN));
      expect(res.status).toBe(200);
      expect(await prisma.lead.count({ where: { organizationId: org.id, name: "Bot Malo" } })).toBe(0);
    });

    it("limita a 5 envíos por hora desde la misma IP", async () => {
      const ip = { ...ORIGIN, "x-real-ip": `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` };
      const codes: number[] = [];
      for (let i = 0; i < 6; i++) codes.push((await leads.POST(req("leads", lead({ contact: `bot${i}@example.com` }), ip))).status);
      expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
      expect(codes[5]).toBe(429);
    });
  });

  describe("planes", () => {
    it("apagado por defecto (404) y visible al encenderlo", async () => {
      const off = await plans.GET(new NextRequest("http://localhost/api/public/plans", { headers: ORIGIN }));
      expect(off.status).toBe(404);
      process.env.PUBLIC_PLANS_ENABLED = "true";
      const on = await plans.GET(new NextRequest("http://localhost/api/public/plans", { headers: ORIGIN }));
      expect(on.status).toBe(200);
      expect(Array.isArray((await on.json()).plans)).toBe(true);
    });
  });

  describe("chat", () => {
    const sid = "sess_abcdefghijklmnop";
    const msg = (message: string, sessionId = sid) => req("chat", { sessionId, message }, ORIGIN);

    it("responde 503 si el canal está apagado", async () => {
      await prisma.agentChannelSetting.upsert({ where: { organizationId_channel: { organizationId: org.id, channel: "webchat" } }, create: { organizationId: org.id, channel: "webchat", mode: "OFF" }, update: { mode: "OFF" } });
      expect((await chat.POST(msg("Hola"))).status).toBe(503);
    });

    it("guarda la conversación y devuelve la respuesta del agente", async () => {
      await prisma.organizationModule.upsert({ where: { organizationId_module: { organizationId: org.id, module: "AI_WHATSAPP" } }, create: { organizationId: org.id, module: "AI_WHATSAPP" }, update: {} });
      await prisma.agentChannelSetting.update({ where: { organizationId_channel: { organizationId: org.id, channel: "webchat" } }, data: { mode: "AUTO" } });
      preview.mockResolvedValue({ action: "reply", reply: "¡Hola! Cuéntame de tu negocio." });
      const res = await chat.POST(msg("Hola, quiero un POS"));
      expect(await res.json()).toEqual({ reply: "¡Hola! Cuéntame de tu negocio.", handoff: false });
      const conv = await prisma.conversation.findFirstOrThrow({ where: { organizationId: org.id, channel: "webchat", contactHandle: `web:${sid}` }, include: { messages: { orderBy: { createdAt: "asc" } } } });
      expect(conv.messages.map((m) => m.role)).toEqual(["USER", "ASSISTANT"]);
    });

    it("si el agente duda, pasa a una persona y deja de responder", async () => {
      const s2 = "sess_zzzzzzzzzzzzzzzz";
      preview.mockResolvedValue({ action: "escalate", kind: "model", reason: "pide precios" });
      const res = await chat.POST(msg("¿Cuánto cuesta?", s2));
      expect(await res.json()).toMatchObject({ reply: null, handoff: true });
      const conv = await prisma.conversation.findFirstOrThrow({ where: { organizationId: org.id, contactHandle: `web:${s2}` } });
      expect(conv.status).toBe("ESCALATED");
      preview.mockClear();
      expect(await (await chat.POST(msg("¿Hola?", s2))).json()).toMatchObject({ handoff: true });
      expect(preview).not.toHaveBeenCalled();
    });

    it("valida el mensaje y el origen", async () => {
      expect((await chat.POST(req("chat", { sessionId: "x", message: "hola" }, ORIGIN))).status).toBe(400);
      expect((await chat.POST(req("chat", { sessionId: sid, message: "x".repeat(501) }, ORIGIN))).status).toBe(400);
      expect((await chat.POST(req("chat", { sessionId: sid, message: "hola" }, { origin: "https://malo.example" }))).status).toBe(403);
    });
  });

  describe("chat de tallerwolf.com", () => {
    const WOLF = "https://wolf.example";
    const from = (path: string, body: unknown, headers: Record<string, string> = {}) => req(path, body, { origin: WOLF, "x-forwarded-host": "wolf.example", ...headers });
    const contact = (sessionId: string, extra: Record<string, unknown> = {}) => ({ name: "Luis Prueba", contact: "81 2345 6789", consent: true, sessionId, operationId: `op_${sessionId}`, contactVersion: 0, ...extra });
    let wolf: { id: string };

    beforeAll(async () => {
      wolf = await createTestOrg("Wolf Chat Org");
      for (const name of ["WORKSHOP", "CRM", "AI_WHATSAPP"] as const) {
        await prisma.organizationModule.upsert({ where: { organizationId_module: { organizationId: wolf.id, module: name } }, create: { organizationId: wolf.id, module: name }, update: { status: "ACTIVE" } });
      }
      vi.stubEnv("WORKSHOP_WOLF_LANDING_ENABLED", "true");
      vi.stubEnv("WORKSHOP_WOLF_ORG_ID", wolf.id);
      vi.stubEnv("WORKSHOP_WOLF_SITE_ORIGIN", WOLF);
    });
    afterAll(async () => {
      vi.unstubAllEnvs();
      await cleanupOrg(wolf.id);
    });
    const picks = (id: string) => choose.mockResolvedValue({ text: JSON.stringify({ id }), model: "test", inputTokens: 0, outputTokens: 0 });
    const setMode = (mode: "AUTO" | "SUGGEST" | "OFF") =>
      prisma.agentChannelSetting.upsert({ where: { organizationId_channel: { organizationId: wolf.id, channel: "webchat" } }, create: { organizationId: wolf.id, channel: "webchat", mode }, update: { mode } });

    it("la conversación y el WhatsApp entran a Wolf, nunca a la organización de Reymen", async () => {
      await setMode("AUTO");
      const sessionId = "wolf_session_0000001";
      picks("warranty");
      expect(await (await chat.POST(from("chat", { sessionId, message: "¿Dan garantía?" }))).json()).toMatchObject({ reply: expect.stringContaining("90 días o 5,000 km"), handoff: false, topic: "warranty" });
      expect(choose.mock.calls[0][0]).toMatchObject({ organizationId: wolf.id });
      expect(preview).not.toHaveBeenCalled();
      expect((await leads.POST(from("leads", contact(sessionId)))).status).toBe(200);

      const conversations = await prisma.conversation.findMany({ where: { contactHandle: `web:${sessionId}` }, include: { lead: true, messages: true } });
      expect(conversations).toHaveLength(1);
      expect(conversations[0]).toMatchObject({ organizationId: wolf.id, status: "ESCALATED", contactName: "Luis Prueba", contactPhone: "+528123456789" });
      expect(conversations[0].lead).toMatchObject({ organizationId: wolf.id, name: "Luis Prueba", phone: "+528123456789", doNotContact: true });
      expect(conversations[0].messages.some((m) => m.content.includes("+528123456789"))).toBe(true);
      expect(await prisma.lead.count({ where: { organizationId: org.id, phoneKey: "8123456789" } })).toBe(0);
    });

    it("un reintento no duplica el mensaje; se liga al contacto que ya tenía ese teléfono sin cambiarlo", async () => {
      const existing = await prisma.lead.create({ data: { organizationId: wolf.id, name: "Cliente anterior", phone: "+528111112222", phoneKey: "8111112222" } });
      const sessionId = "wolf_session_0000002";
      const body = contact(sessionId, { contact: "8111112222", message: "Hace ruido al frenar" });
      expect((await leads.POST(from("leads", body))).status).toBe(200);
      expect((await leads.POST(from("leads", body))).status).toBe(200);
      const conversation = await prisma.conversation.findFirstOrThrow({ where: { organizationId: wolf.id, contactHandle: `web:${sessionId}` }, include: { messages: true } });
      const written = conversation.messages.filter((m) => m.role === "USER");
      expect(written).toHaveLength(1);
      expect(written[0].content).toContain("Hace ruido al frenar");
      expect(conversation.messages.filter((m) => m.role === "SYSTEM")).toHaveLength(1);
      expect(conversation.leadId).toBe(existing.id);
      expect(await prisma.lead.count({ where: { organizationId: wolf.id, phoneKey: "8111112222" } })).toBe(1);
      expect(await prisma.lead.findUniqueOrThrow({ where: { id: existing.id } })).toMatchObject({ name: "Cliente anterior", doNotContact: false });
    });

    it("un visitante anónimo no ocupa cupo y dos envíos simultáneos del mismo mensaje dejan uno solo", async () => {
      await setMode("AUTO");
      const before = await prisma.lead.count({ where: { organizationId: wolf.id } });
      const sessionId = "wolf_session_0000005";
      picks("services");
      const body = { sessionId, message: "¿Trabajan con Nissan?", messageId: "wolf_message_0000001" };
      const replies = await Promise.all([chat.POST(from("chat", body)), chat.POST(from("chat", body))]);
      for (const res of replies) expect(await res.json()).toMatchObject({ handoff: false, topic: "services" });
      const conversation = await prisma.conversation.findFirstOrThrow({ where: { organizationId: wolf.id, contactHandle: `web:${sessionId}` }, include: { messages: { orderBy: { createdAt: "asc" } } } });
      expect(conversation.messages.map((m) => m.role)).toEqual(["USER", "ASSISTANT"]);
      expect(conversation.leadId).toBeNull();
      expect(await prisma.lead.count({ where: { organizationId: wolf.id } })).toBe(before);
      // Contesta el endpoint: no queda un trabajo que el reloj pueda responder otra vez.
      expect(await prisma.webhookEvent.count({ where: { organizationId: wolf.id, externalEventId: { startsWith: "auto:" }, payload: { path: ["conversationId"], equals: conversation.id } } })).toBe(0);
    });

    it("con el plan lleno queda pendiente y se concilia al haber cupo; dos conciliaciones a la vez crean un contacto", async () => {
      await prisma.organization.update({ where: { id: wolf.id }, data: { customPlan: true, customMaxLeads: await prisma.lead.count({ where: { organizationId: wolf.id } }) } });
      const sessionId = "wolf_session_0000006";
      expect((await leads.POST(from("leads", contact(sessionId, { contact: "8155556666" })))).status).toBe(200);
      const where = { organizationId: wolf.id, contactHandle: `web:${sessionId}` };
      expect(await prisma.conversation.findFirstOrThrow({ where })).toMatchObject({ leadId: null, contactPhone: "+528155556666", status: "ESCALATED" });
      await prisma.organization.update({ where: { id: wolf.id }, data: { customMaxLeads: null } });
      const { reconcileChatContacts } = await import("@/lib/workshop/web-chat");
      await Promise.all([reconcileChatContacts({ organizationId: wolf.id }), reconcileChatContacts({ organizationId: wolf.id })]);
      const created = await prisma.lead.findMany({ where: { organizationId: wolf.id, externalId: `webchat:${sessionId}` } });
      expect(created).toMatchObject([{ phone: "+528155556666", doNotContact: true }]);
      expect((await prisma.conversation.findFirstOrThrow({ where })).leadId).toBe(created[0].id);
    });

    it("dos pestañas corrigen a la vez desde la misma versión: una se aplica y la otra recibe el conflicto", async () => {
      const sessionId = "wolf_session_0000007";
      const send = (phone: string, operationId: string, contactVersion: number) => leads.POST(from("leads", contact(sessionId, { contact: phone, operationId, contactVersion })));
      expect(await (await send("8111110000", "op_first_0000000001", 0)).json()).toEqual({ success: true, version: 1 });
      const both = await Promise.all([send("8122220000", "op_second_000000001", 1), send("8133330000", "op_third_0000000001", 1)]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
      const winner = both[0].status === 200 ? "+528122220000" : "+528133330000";
      // El reintento atrasado del primero tampoco gana.
      expect((await send("8111110000", "op_first_0000000001", 0)).status).toBe(409);
      const conversations = await prisma.conversation.findMany({ where: { organizationId: wolf.id, contactHandle: `web:${sessionId}` }, include: { lead: true } });
      expect(conversations).toHaveLength(1);
      expect([conversations[0].contactPhone, conversations[0].lead?.phone]).toEqual([winner, winner]);
    });

    it("con la IA apagada responde 503 y el WhatsApp sí se guarda", async () => {
      await setMode("OFF");
      const sessionId = "wolf_session_0000003";
      expect((await chat.POST(from("chat", { sessionId, message: "Hola" }))).status).toBe(503);
      expect((await leads.POST(from("leads", contact(sessionId, { contact: "8133334444", message: "Hola" })))).status).toBe(200);
      expect(await prisma.conversation.count({ where: { organizationId: wolf.id, contactHandle: `web:${sessionId}`, status: "ESCALATED" } })).toBe(1);
    });

    it("en Sugerir guarda el mensaje y lo deja a una persona sin llamar a la IA", async () => {
      await setMode("SUGGEST");
      const sessionId = "wolf_session_0000004";
      expect(await (await chat.POST(from("chat", { sessionId, message: "Hola" }))).json()).toMatchObject({ reply: null, handoff: true });
      expect(preview).not.toHaveBeenCalled();
      expect(await prisma.conversation.count({ where: { organizationId: wolf.id, contactHandle: `web:${sessionId}`, status: "ESCALATED" } })).toBe(1);
    });
  });
});
