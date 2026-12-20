// @vitest-environment node
import * as nodeCrypto from "node:crypto";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeChatDb } from "@/test/fake-chat-db";
import { createWebhookSignature } from "@/lib/webhook-validator";

// Recorrido completo con dobles: base en memoria, Twilio y n8n simulados. El código de los nodos de n8n es el del repositorio.
const db = createFakeChatDb();
vi.mock("@/lib/prisma", () => ({ prisma: new Proxy({}, { get: (_t, key) => db.client[key as keyof typeof db.client] }) }));
vi.mock("@/lib/workshop/landing", () => ({ getWolfLandingOrg: async () => ({ id: "org_wolf", name: "Wolf" }) }));
vi.mock("@/lib/modules", () => ({ hasModule: async () => true }));
vi.mock("@/lib/plans", () => ({ getOrgLimits: async () => ({ leads: null }) }));
vi.mock("@/lib/metrics", () => ({ recordMetric: vi.fn(), METRIC_KEYS: {} }));
vi.mock("@/lib/push", () => ({ notifyInboundMessage: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock("./maintenance-reminders", () => ({ revokeConsentByPhone: vi.fn(async () => 1) }));

const requests = await import("./appointment-requests");
const { APPOINTMENT_TEMPLATES, applyWhatsappOpt, deliverAppointmentNotice, handleInboundWhatsapp, reprocessWhatsappOpt, signDecision, whatsappNumber } = await import("./appointment-whatsapp");
const { POST } = await import("@/app/api/webhooks/n8n/workshop-whatsapp/route");
const { revokeConsentByPhone } = await import("./maintenance-reminders");

const ORG = "org_wolf", KEY = "llave-de-la-organizacion", OWNER_PHONE = "+528110000001", CLIENT = "+528123456789", TWILIO_TOKEN = "token-de-prueba";
const now = new Date("2026-12-04T12:00:00Z"), NINE = "2026-12-07T15:00:00.000Z", TEN = "2026-12-07T16:00:00.000Z";
const sessionId = "session_0000000000000001";
const FLAGS = { WORKSHOP_WOLF_WHATSAPP_OWNER_ENABLED: "true", WORKSHOP_WOLF_WHATSAPP_DECISIONS_ENABLED: "true", WORKSHOP_WOLF_WHATSAPP_CUSTOMER_ENABLED: "true" };
/** Lo que Reymen le pide a n8n, en orden. */
let outbox: { url: string; headers: Record<string, string>; body: string }[] = [];
const fetchMock = vi.fn();
const sent = () => outbox.map((o) => JSON.parse(o.body).data as { to: string; templateKey: string; audience: string; variables: Record<string, string> });

const request = () => db.tables.appointmentRequest[0];
const visit = () => db.tables.appointment[0];
const ask = (extra: Record<string, unknown> = {}) =>
  requests.requestAppointment({ sessionId, requestKey: "request_000000000001", contactVersion: 0, name: "Luis Prueba", phone: "81 2345 6789", startsAt: NINE, consent: true, marca: "Nissan", modelo: "Sentra", notes: "Ruido\nal   frenar", whatsappConsent: true, ...extra }, now);
const decide = (decision: Parameters<typeof requests.decideAppointmentRequest>[0]["decision"], expectedVersion = 1) =>
  requests.decideAppointmentRequest({ organizationId: ORG, requestId: String(request().id), expectedVersion, decision, userId: "user_owner", now });
/** Como el reloj: procesa lo pendiente de la bandeja. */
async function tick(at = now) {
  for (const event of db.tables.domainEvent.filter((e) => !e.done)) {
    await deliverAppointmentNotice(event as never, at);
    event.done = true;
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  vi.clearAllMocks();
  db.reset();
  outbox = [];
  fetchMock.mockImplementation(async (url: string, init: { headers: Record<string, string>; body: string }) => { outbox.push({ url, headers: init.headers, body: init.body }); return new Response('{"reply":"enviado"}'); });
  vi.stubGlobal("fetch", fetchMock);
  for (const [k, v] of Object.entries({
    ...FLAGS, REYMEN_ENV: "production", NEXT_PUBLIC_APP_URL: "https://app.example.test", AUTH_SECRET: "secreto-de-la-app", WORKSHOP_WOLF_ORG_ID: ORG,
    WORKSHOP_WOLF_OWNER_WHATSAPP: "81 1000 0001", WORKSHOP_WOLF_OWNER_USER_ID: "user_owner",
    WORKSHOP_WOLF_BOOKING_ENABLED: "true", WORKSHOP_WOLF_CHAT_BOOKING_ENABLED: "true", WORKSHOP_WOLF_ARRIVAL_SERVICE_ID: "service_arrival",
  })) vi.stubEnv(k, v);
  for (const [id, secret] of [[ORG, KEY], ["org_otra", "otra-llave"]]) await db.client.organization.create({ data: { id, slug: id === ORG ? "taller-wolf" : "otra", isActive: true, timezone: "America/Monterrey", n8nWebhookSecret: secret } });
  await db.client.user.create({ data: { id: "user_owner", organizationId: ORG, isActive: true, role: "OWNER", language: "es" } });
  await db.client.service.create({ data: { id: "service_arrival", organizationId: ORG, isActive: true, durationMinutes: 30, bufferMinutes: 0 } });
  for (const dayOfWeek of [1, 2, 3, 4, 5]) await db.client.availabilityRule.create({ data: { organizationId: ORG, isActive: true, dayOfWeek, startMinute: 540, endMinute: 1140 } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("plantillas", () => {
  it("cumplen las reglas de WhatsApp y existen en español y en inglés", () => {
    const keys = Object.keys(APPOINTMENT_TEMPLATES);
    for (const key of keys) {
      const { body, buttons = [] } = APPOINTMENT_TEMPLATES[key];
      expect(keys).toContain(key.endsWith("_es") ? key.replace(/_es$/, "_en") : key.replace(/_en$/, "_es"));
      expect(body, key).not.toMatch(/^\s*\{\{|\}\}\s*$|\}\}\s*\{\{/);
      const used = [...(body + buttons.map((b) => b.id).join(" ")).matchAll(/\{\{(\d)\}\}/g)].map((m) => Number(m[1]));
      expect(used, key).toEqual(used.map((_, i) => i + 1));
      for (const b of buttons) expect(b.title.length).toBeLessThanOrEqual(20);
    }
  });

  it("la guía y el flujo de n8n traen todas, con el mismo texto", () => {
    const guide = readFileSync("docs/workshop/WHATSAPP_CONEXION.md", "utf8"), flow = readFileSync("n8n/workflows/reymen-inbox-whatsapp-twilio.json", "utf8");
    for (const [key, { body, buttons = [] }] of Object.entries(APPOINTMENT_TEMPLATES)) {
      expect(flow).toContain(`${key}: ''`);
      expect(guide, key).toContain(`**${key}**`);
      expect(guide, key).toContain(body);
      for (const b of buttons) expect(guide).toContain(`«${b.title}» → \`${b.id}\``);
    }
  });
});

describe("apagado y TEST", () => {
  it("con todo apagado no sale nada, y al encenderlo no salen los avisos viejos", async () => {
    for (const flag of Object.keys(FLAGS)) vi.stubEnv(flag, "");
    await ask();
    await tick();
    for (const [k, v] of Object.entries(FLAGS)) vi.stubEnv(k, v);
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("en TEST no sale nada ni se decide nada, aunque enciendan todos los interruptores", async () => {
    await ask();
    const button = signDecision({ organizationId: ORG, requestId: String(request().id), version: 1, action: "approve", phone: OWNER_PHONE, expiresAt: new Date(NINE) });
    vi.stubEnv("REYMEN_ENV", "test");
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await handleInboundWhatsapp({ organizationId: ORG, from: OWNER_PHONE, button, now })).toEqual({ outcome: "ignored", reply: null });
    expect(visit().status).toBe("PENDING_APPROVAL");
  });

  it("cada interruptor es independiente", async () => {
    vi.stubEnv("WORKSHOP_WOLF_WHATSAPP_CUSTOMER_ENABLED", "false");
    await ask();
    await decide({ type: "approve" });
    await tick();
    expect(sent().filter((m) => m.audience === "customer")).toEqual([]);
  });
});

describe("aviso al dueño", () => {
  it("lleva los datos, el enlace a la ficha y un botón firmado por acción; una sola vez", async () => {
    await ask();
    await tick();
    await tick();
    expect(sent()).toHaveLength(1);
    const [{ to, templateKey, variables }] = sent();
    expect({ to, templateKey }).toEqual({ to: OWNER_PHONE, templateKey: "wolf_appt_owner_buttons_es" });
    expect(variables).toMatchObject({ 1: "Luis Prueba", 2: expect.stringMatching(/lunes, 7 de diciembre de 2026.*9:00/), 3: "Ruido · al frenar · Nissan · Sentra", 4: `https://app.example.test/portal/appointments/${visit().id}` });
    for (const n of ["5", "6", "7"]) expect(variables[n]).toMatch(/^rya1\..{60,}$/);
    expect(Math.max(...["5", "6", "7"].map((n) => variables[n].length))).toBeLessThanOrEqual(200);
    expect(outbox[0].url).toMatch(/\/webhook\/reymen-appointment-notice$/);
    expect(db.tables.appointmentNotice).toMatchObject([{ status: "SENT", audience: "owner", kind: "review", version: 1, attempts: 1 }]);
    expect(JSON.stringify([db.tables.auditLog, db.tables.appointmentNotice])).not.toMatch(/rya1|8110000001/);
  });

  it("sin permitir decidir por WhatsApp, solo lleva el enlace", async () => {
    vi.stubEnv("WORKSHOP_WOLF_WHATSAPP_DECISIONS_ENABLED", "false");
    db.tables.user[0].language = "en";
    await ask();
    await tick();
    expect(sent()[0].templateKey).toBe("wolf_appt_owner_link_en");
    expect(Object.keys(sent()[0].variables)).toEqual(["1", "2", "3", "4"]);
  });

  it("no sale si ya se respondió, si pasó un día, o si esa persona ya no puede autorizar", async () => {
    await ask();
    const [event] = db.tables.domainEvent;
    db.tables.user[0].role = "AGENT";
    await deliverAppointmentNotice(event as never, now);
    Object.assign(db.tables.user[0], { role: "OWNER", isActive: false });
    await deliverAppointmentNotice(event as never, now);
    db.tables.user[0].isActive = true;
    await deliverAppointmentNotice(event as never, new Date(now.getTime() + 25 * 3_600_000));
    await decide({ type: "reject" });
    await deliverAppointmentNotice(event as never, now);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ningún aviso sale dos veces", () => {
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const event = () => db.tables.domainEvent.find((e) => (e.payload as { kind: string }).kind === "approved") as never;
  const answers = (body: unknown, status = 200) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
  const notice = () => db.tables.appointmentNotice[0];
  const warnings = () => db.tables.message.filter((m) => String(m.externalId).startsWith("notice:"));
  beforeEach(async () => { await ask(); await decide({ type: "approve" }); });

  it.each([
    ["corte de conexión", () => fetchMock.mockRejectedValueOnce(new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }))],
    ["n8n que no escucha", () => fetchMock.mockRejectedValueOnce(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }))],
    ["tiempo agotado", () => fetchMock.mockRejectedValueOnce(new DOMException("The operation was aborted due to timeout", "TimeoutError"))],
    ["500 ambiguo de n8n", () => answers({}, 500)],
    ["502 del proxy", () => answers({}, 502)],
    ["504 del proxy", () => answers({}, 504)],
    ["Twilio sin respuesta", () => answers({ reply: "incierto" })],
    ["respuesta que no se entiende", () => answers({ ok: true })],
  ])("%s: queda incierto, se avisa al equipo una vez y no se repite", async (_name, fail) => {
    const unread = Number(db.tables.conversation[0].unreadCount);
    fail();
    await deliverAppointmentNotice(event(), now);
    await deliverAppointmentNotice(event(), later(5));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(notice()).toMatchObject({ status: "UNCERTAIN", audience: "customer" });
    expect(warnings()).toMatchObject([{ role: "SYSTEM", content: expect.stringContaining("No sabemos si") }]);
    expect(db.tables.conversation[0].unreadCount).toBe(unread + 1);
    expect(await requests.customerNoticeTrouble(ORG, { appointmentId: String(visit().id) }, now)).toMatchObject([{ trouble: "uncertain", name: "Luis Prueba" }]);
    expect(await requests.customerNoticeTrouble("org_otra", {}, now)).toEqual([]);
    expect((await requests.getAppointmentBellItems(ORG, now)).map((b) => b.label)).toEqual(["Aviso de cita sin confirmar"]);
  });

  it.each(["BAJA", "versión", "estado"])("descarta el aviso si cambia %s durante la reserva", async (change) => {
    const create = db.client.appointmentNotice.create;
    const spy = vi.spyOn(db.client.appointmentNotice, "create").mockImplementationOnce(async (args) => {
      const result = await create(args);
      if (change === "BAJA") db.tables.whatsappOptOut.push({ organizationId: ORG, phoneKey: "8123456789", liftedAt: null });
      if (change === "versión") request().version = Number(request().version) + 1;
      if (change === "estado") visit().status = "CANCELLED";
      return result;
    });
    await deliverAppointmentNotice(event(), now);
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.tables.appointmentNotice).toHaveLength(0);
  });

  it.each([["flujo apagado", {}, 404], ["rechazo de Twilio", { reply: "rechazado:21211" }, 200]])("%s: se reintenta con otra llave y sale una vez", async (_name, body, status) => {
    answers(body, status);
    await expect(deliverAppointmentNotice(event(), now)).rejects.toThrow("appointment_notice_rejected");
    expect(notice()).toMatchObject({ status: "REJECTED" });
    expect(await requests.customerNoticeTrouble(ORG, {}, now)).toMatchObject([{ trouble: "rejected" }]);
    await deliverAppointmentNotice(event(), later(1));
    await deliverAppointmentNotice(event(), later(2));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const keys = fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body).data.idempotencyKey as string);
    expect(keys[0]).toMatch(/:approved:1$/);
    expect(keys[1]).toMatch(/:approved:2$/);
    expect(notice()).toMatchObject({ status: "SENT", attempts: 2 });
    expect(await requests.customerNoticeTrouble(ORG, {}, now)).toEqual([]);
    expect(warnings()).toEqual([]);
  });

  it("se reserva antes de llamar: si el proceso muere a medio envío, no se manda otra vez", async () => {
    fetchMock.mockImplementationOnce(async () => { expect(notice()).toMatchObject({ status: "SENDING" }); return new Response('{"reply":"enviado"}'); });
    const save = vi.spyOn(db.client.appointmentNotice, "updateMany").mockRejectedValueOnce(new Error("se cayó la base"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await deliverAppointmentNotice(event(), now);
    save.mockRestore();
    await expect(deliverAppointmentNotice(event(), later(1))).rejects.toThrow("appointment_notice_in_progress");
    expect(await requests.customerNoticeTrouble(ORG, {}, later(3))).toMatchObject([{ trouble: "uncertain" }]);
    await deliverAppointmentNotice(event(), later(3));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(notice()).toMatchObject({ status: "UNCERTAIN" });
  });

  it("si la cita vuelve a cambiar, el problema del aviso anterior deja de mostrarse", async () => {
    answers({ reply: "incierto" });
    await deliverAppointmentNotice(event(), now);
    visit().status = "CANCELLED";
    await requests.noteStaffChange(db.client as never, { organizationId: ORG, appointmentId: String(visit().id), change: "status", userId: "u", now });
    expect(await requests.customerNoticeTrouble(ORG, {}, now)).toEqual([]);
  });
});

describe("aviso al cliente", () => {
  const toCustomer = () => sent().filter((m) => m.audience === "customer");
  const changed = (change: "time" | "status" = "status") => requests.noteStaffChange(db.client as never, { organizationId: ORG, appointmentId: String(visit().id), change, userId: "u", now });

  it("no sale si la cita ya no está como dice el texto, aunque la versión sea la misma", async () => {
    await ask();
    await decide({ type: "approve" });
    for (const status of ["SCHEDULED", "CANCELLED", "COMPLETED", "NO_SHOW"]) {
      visit().status = status;
      for (const event of db.tables.domainEvent) await deliverAppointmentNotice(event as never, now);
    }
    expect(toCustomer()).toEqual([]);
    visit().status = "CONFIRMED";
    await tick();
    expect(toCustomer().map((m) => m.templateKey)).toEqual(["wolf_appt_approved_es"]);
  });

  it("autorizada, con otra hora, rechazada, reprogramada, cancelada y programada; recibida, atendida y no asistió, no", async () => {
    await ask();
    await tick();
    expect(toCustomer()).toEqual([]);
    await decide({ type: "propose", startsAt: TEN });
    await tick();
    await decide({ type: "reject" }, 2);
    await tick();
    request().status = "APPROVED";
    visit().status = "CONFIRMED";
    await changed("time"); await tick();
    for (const status of ["CANCELLED", "SCHEDULED", "CONFIRMED", "COMPLETED", "NO_SHOW"]) { visit().status = status; await changed(); await tick(); }
    expect(toCustomer().map((m) => m.templateKey)).toEqual(["proposed", "rejected", "rescheduled", "cancelled", "scheduled", "approved"].map((k) => `wolf_appt_${k}_es`));
    expect(toCustomer()[0]).toMatchObject({ to: CLIENT, variables: { 1: expect.stringMatching(/10:00/) } });
  });

  it("sin permiso, o con BAJA después de escribirse el aviso, no sale", async () => {
    await ask({ whatsappConsent: false });
    await decide({ type: "approve" });
    await tick();
    expect(toCustomer()).toEqual([]);
    Object.assign(request(), { whatsappConsentAt: now, whatsappConsentPhone: CLIENT });
    visit().status = "CANCELLED";
    await changed();
    expect(await handleInboundWhatsapp({ organizationId: ORG, from: "whatsapp:+5218123456789", text: "Baja.", now })).toEqual({ outcome: "opted_out", reply: null });
    expect(revokeConsentByPhone).toHaveBeenCalledWith(expect.anything(), ORG, CLIENT);
    await tick();
    expect(toCustomer()).toEqual([]);
  });

  it("marcar la casilla otra vez no anula una BAJA; solo la levanta ALTA desde ese número", async () => {
    await applyWhatsappOpt(ORG, CLIENT, "out", now);
    // Otra persona, o la misma, pide una cita y marca la casilla con ese número.
    await ask();
    expect(request()).toMatchObject({ whatsappConsentPhone: CLIENT, whatsappRevokedAt: null });
    expect(await requests.getStaffRequest(ORG, String(visit().id))).toMatchObject({ whatsappAllowed: false });
    await decide({ type: "approve" });
    await tick();
    expect(toCustomer()).toEqual([]);
    for (const [from, text] of [["+528199990000", "ALTA"], [CLIENT, "Hola"], [CLIENT, "quiero darme de alta mañana"]]) await handleInboundWhatsapp({ organizationId: ORG, from, text, now });
    await handleInboundWhatsapp({ organizationId: "org_otra", from: CLIENT, text: "ALTA", now });
    await changed();
    await tick();
    expect(toCustomer()).toEqual([]);
    expect(await handleInboundWhatsapp({ organizationId: ORG, from: CLIENT, text: "Alta", now: new Date(now.getTime() + 1000) })).toEqual({ outcome: "opted_in", reply: null });
    await changed();
    await tick();
    expect(toCustomer()).toHaveLength(1);
  });

  it("una BAJA reprocesada tarde no pisa un ALTA posterior, ni al revés", async () => {
    const at = (minute: number) => new Date(now.getTime() + minute * 60_000).toISOString();
    const active = () => db.tables.whatsappOptOut.filter((o) => !o.liftedAt).length;
    await reprocessWhatsappOpt({ kind: "out", phone: CLIENT, at: at(1) }, ORG);
    await reprocessWhatsappOpt({ kind: "in", phone: CLIENT, at: at(3) }, ORG);
    await reprocessWhatsappOpt({ kind: "out", phone: CLIENT, at: at(2) }, ORG);
    expect(active()).toBe(0);
    await reprocessWhatsappOpt({ kind: "out", phone: CLIENT, at: at(5) }, ORG);
    await reprocessWhatsappOpt({ kind: "in", phone: CLIENT, at: at(4) }, ORG);
    expect(active()).toBe(1);
    expect(db.tables.whatsappOptOut).toHaveLength(1);
    await expect(reprocessWhatsappOpt({ kind: "out" }, ORG)).rejects.toThrow();
  });

  it("va al número autorizado para esa cita, aunque el contacto tenga otro", async () => {
    await ask();
    Object.assign(db.tables.lead[0], { name: "Ana Otra", phone: "+528199990000", phoneKey: "8199990000" });
    await decide({ type: "approve" });
    await tick();
    expect(toCustomer()).toMatchObject([{ to: CLIENT, templateKey: "wolf_appt_approved_es" }]);
  });

  it("si hubo dos cambios seguidos, sale solo el vigente", async () => {
    await ask({ lang: "en" });
    await decide({ type: "propose", startsAt: TEN });
    await decide({ type: "reject" }, 2);
    await tick();
    expect(toCustomer().map((m) => m.templateKey)).toEqual(["wolf_appt_rejected_en"]);
  });
});

// ── Nodos de n8n ─────────────────────────────────────────────────────────────

type Item = { json: Record<string, unknown> };
const flow = JSON.parse(readFileSync("n8n/workflows/reymen-inbox-whatsapp-twilio.json", "utf8")) as { active: boolean; settings: Record<string, unknown>; connections: Record<string, { main: { node: string }[][] }>; nodes: { name: string; position: [number, number]; onError?: string; parameters: { jsCode?: string; path?: string; dedupeValue?: string } }[] };
const CFG = {
  reymenUrl: "https://app.example.test", n8nUrl: "https://n8n.example.test", twilioAccountSid: "ACprueba", twilioAuthToken: TWILIO_TOKEN, secretoReymen: "",
  clientes: [{ nombre: "Wolf", whatsapp: "+528100000000", orgId: ORG, llave: KEY, dueno: "81 1000 0001", plantillasCitas: { wolf_appt_owner_buttons_es: `HX${"a".repeat(32)}` } as Record<string, string> }],
};
async function run(name: string, input: Item[], cfg: unknown = CFG, others: Record<string, Item[]> = {}): Promise<Item[]> {
  const code = flow.nodes.find((n) => n.name === name)!.parameters.jsCode!;
  const group = (items: Item[] | undefined) => ({ isExecuted: !!items, first: () => items![0], all: () => items! });
  const pick = (node: string) => group(node === "Configuración" ? [{ json: { cfg } }] : others[node]);
  return new Function("require", "$input", "$", "$env", `return (async function(){\n${code}\n})()`)(() => nodeCrypto, group(input), pick, {});
}
const twilioSign = (params: Record<string, string>, token = TWILIO_TOKEN) =>
  nodeCrypto.createHmac("sha1", token).update(`${CFG.n8nUrl}/webhook/reymen-twilio-entrante${Object.keys(params).sort().map((k) => k + params[k]).join("")}`).digest("base64");
let sid = 0;
const message = (extra: Record<string, string>) => ({ From: `whatsapp:${OWNER_PHONE}`, To: "whatsapp:+528100000000", Body: "Autorizar", NumMedia: "0", MessageSid: `SM${String(++sid).padStart(32, "0")}`, ...extra });
const arrive = (params: Record<string, string>, { signature = twilioSign(params), cfg = CFG as unknown } = {}) => {
  const input = [{ json: { cfg, req: { body: params, headers: { "x-twilio-signature": signature } } } }];
  // En el orden del flujo: primero la rama de control, después la bandeja.
  return (async () => [...(await run("Control → Reymen", input, cfg)), ...(await run("Entrante → Reymen", input, cfg))])();
};
type Delivery = { url: string; orgId: string; body: string; ts: string; sig: string; para: string };
const post = (d: Delivery, change: Partial<Delivery> = {}) => {
  const { orgId, ts, sig, body } = { ...d, ...change };
  return POST(new NextRequest(d.url, { method: "POST", body, headers: { "x-reymen-orgid": orgId, "x-reymen-timestamp": ts, "x-reymen-signature": sig } }));
};
const control = (items: Item[]) => items.map((i) => i.json as unknown as Delivery).filter((d) => d.url.endsWith("/workshop-whatsapp"));
const inbox = (items: Item[]) => items.map((i) => i.json as unknown as Delivery).filter((d) => d.url.endsWith("/conversations"));

describe("respuesta del dueño, de Twilio a Reymen", () => {
  let buttons: { approve: string; propose: string; reject: string };
  beforeEach(async () => {
    await ask();
    await tick();
    const { 5: approve, 6: propose, 7: reject } = sent()[0].variables;
    buttons = { approve, propose, reject };
  });
  const tap = async (button: string, extra: Record<string, string> = {}) => {
    const items = await arrive(message({ ButtonPayload: button, ...extra }));
    expect(inbox(items)).toEqual([]);
    return (await post(control(items)[0])).json() as Promise<{ outcome?: string; whatsappReply: string | null; duplicate?: boolean }>;
  };
  const untouched = () => expect([visit().status, request().status, request().version]).toEqual(["PENDING_APPROVAL", "PENDING", 1]);

  it("autorizar confirma la cita a nombre del dueño y le contesta", async () => {
    expect(await tap(buttons.approve)).toMatchObject({ outcome: "approved", whatsappReply: expect.stringContaining("la cita quedó confirmada") });
    expect(visit().status).toBe("CONFIRMED");
    expect(request()).toMatchObject({ status: "APPROVED", decidedById: "user_owner" });
    expect(db.tables.auditLog.map((a) => a.action)).toContain("appointment_request.decided_by_whatsapp");
    // No queda el teléfono, el texto ni la clave.
    expect(db.tables.webhookEvent.map((e) => e.payload)).toEqual([{ type: "button" }]);
  });

  it("rechazar rechaza; proponer otra hora solo manda a la app", async () => {
    expect(await tap(buttons.propose)).toMatchObject({ outcome: "propose", whatsappReply: expect.stringContaining(`/portal/appointments/${visit().id}`) });
    untouched();
    expect(await tap(buttons.reject)).toMatchObject({ outcome: "rejected" });
    expect(visit().status).toBe("CANCELLED");
  });

  it("firma de Twilio inválida, ausente o sin token configurado: no pasa de n8n", async () => {
    const params = message({ ButtonPayload: buttons.approve });
    await expect(arrive(params, { signature: twilioSign(params, "otro") })).rejects.toThrow("Firma de Twilio inválida");
    await expect(arrive(params, { signature: "" })).rejects.toThrow("Firma de Twilio inválida");
    await expect(arrive({ ...params, From: "whatsapp:+528110000001" , Body: "cambiado" }, { signature: twilioSign(params) })).rejects.toThrow("Firma de Twilio inválida");
    const items = await arrive(params, { cfg: { ...CFG, twilioAuthToken: "" } });
    expect([inbox(items).length, control(items).length]).toEqual([1, 0]);
    untouched();
  });

  it("Reymen exige la firma de la organización, reciente y sobre ese cuerpo", async () => {
    const [delivery] = control(await arrive(message({ ButtonPayload: buttons.approve })));
    const old = String(now.getTime() - 6 * 60_000);
    for (const change of [{ sig: "sha256=00" }, { sig: "" }, { orgId: "" }, { orgId: "org_otra" }, { body: delivery.body.replace("SM", "SX") }, { ts: old, sig: createWebhookSignature(delivery.body, KEY, old) }]) {
      expect((await post(delivery, change)).status).toBe(401);
    }
    for (const body of ["{", "[]", JSON.stringify({ from: OWNER_PHONE, messageSid: "SM00000000001" }), JSON.stringify({ from: OWNER_PHONE, messageSid: "SM00000000001", button: "x", userId: "otro" })]) {
      expect((await post(delivery, { body, sig: createWebhookSignature(body, KEY, delivery.ts) })).status).toBe(400);
    }
    untouched();
  });

  it("desde otro número no decide ni se le contesta, aunque le hayan reenviado un botón bueno", async () => {
    expect(await tap(buttons.approve, { From: "whatsapp:+528177770000" })).toMatchObject({ outcome: "unauthorized", whatsappReply: null });
    untouched();
  });

  it("el mismo mensaje repetido se ignora, y un segundo toque no decide otra vez", async () => {
    const [delivery] = control(await arrive(message({ ButtonPayload: buttons.approve })));
    expect((await (await post(delivery)).json()).outcome).toBe("approved");
    const later = String(now.getTime() + 1000);
    expect(await (await post(delivery, { ts: later, sig: createWebhookSignature(delivery.body, KEY, later) })).json()).toEqual({ success: true, duplicate: true, whatsappReply: null });
    const before = db.tables.message.length;
    expect(await tap(buttons.approve)).toMatchObject({ outcome: "repeated" });
    expect(await tap(buttons.reject)).toMatchObject({ outcome: "changed", whatsappReply: expect.stringContaining("No se hizo ningún cambio") });
    expect([visit().status, request().version, db.tables.message.length]).toEqual(["CONFIRMED", 2, before]);
  });

  it("un botón de una versión anterior no decide sobre la nueva", async () => {
    await decide({ type: "propose", startsAt: TEN });
    for (const button of [buttons.approve, buttons.reject]) expect(await tap(button)).toMatchObject({ outcome: "changed" });
    expect([request().status, request().version]).toEqual(["PROPOSED", 2]);
  });

  it("vence a las 24 horas, o antes si llega la hora de la cita", async () => {
    vi.setSystemTime(now.getTime() + 24 * 3_600_000);
    expect(await tap(buttons.approve)).toMatchObject({ outcome: "changed" });
    untouched();
    const soon = signDecision({ organizationId: ORG, requestId: String(request().id), version: 1, action: "approve", phone: OWNER_PHONE, expiresAt: new Date("2027-01-01T00:00:00Z") });
    vi.setSystemTime(new Date(NINE));
    expect(await tap(soon)).toMatchObject({ outcome: "changed" });
    untouched();
  });

  it("una clave alterada, de otra organización o con otro secreto no vale", async () => {
    const parts = buttons.reject.split(".");
    const base = { requestId: String(request().id), version: 1, action: "approve" as const, phone: OWNER_PHONE, expiresAt: new Date(NINE) };
    const other = signDecision({ ...base, organizationId: "org_otra" });
    vi.stubEnv("AUTH_SECRET", "otro-secreto");
    const forged = signDecision({ ...base, organizationId: ORG });
    vi.stubEnv("AUTH_SECRET", "secreto-de-la-app");
    for (const button of [[...parts.slice(0, 3), "a", ...parts.slice(4)].join("."), [...parts.slice(0, 2), "2", ...parts.slice(3)].join("."), other, forged, "rya1.x"]) {
      expect(await tap(button)).toEqual({ success: true, outcome: "invalid", whatsappReply: null });
    }
    expect(await handleInboundWhatsapp({ organizationId: "org_otra", from: OWNER_PHONE, button: buttons.approve, now })).toMatchObject({ outcome: "unauthorized" });
    untouched();
  });

  it("si le quitan el permiso, sus botones dejan de servir al instante", async () => {
    db.tables.user[0].role = "AGENT";
    expect(await tap(buttons.approve)).toMatchObject({ outcome: "unauthorized", whatsappReply: null });
    untouched();
  });

  it("texto libre del dueño: llega al Inbox, no decide nada y se le explica con el enlace", async () => {
    for (const Body of ["Autorizar", "sí, confírmala", "1"]) {
      const items = await arrive(message({ Body }));
      expect(inbox(items)).toHaveLength(1);
      expect(await (await post(control(items)[0])).json()).toMatchObject({ outcome: "text", whatsappReply: expect.stringMatching(/los mensajes escritos no deciden.*\/portal\/appointments$/) });
    }
    untouched();
    await decide({ type: "reject" });
    expect(await (await post(control(await arrive(message({ Body: "Buenos días" })))[0])).json()).toMatchObject({ outcome: "ignored", whatsappReply: null });
  });

  it("con las decisiones apagadas, un botón viejo no decide", async () => {
    vi.stubEnv("WORKSHOP_WOLF_WHATSAPP_DECISIONS_ENABLED", "false");
    expect(await tap(buttons.approve)).toMatchObject({ outcome: "ignored", whatsappReply: null });
    untouched();
  });
});

describe("flujo de n8n", () => {
  it("se entrega apagado y con el webhook que llama Reymen", () => {
    expect(flow.active).toBe(false);
    expect(flow.nodes.map((n) => n.parameters.path)).toContain("reymen-appointment-notice");
  });

  it("la BAJA se manda antes de guardar en el Inbox, y si falla no impide guardarlo pero se ve", async () => {
    const order = flow.connections["Responder a Twilio"].main[0].map((c) => c.node);
    expect(order).toEqual(["Control → Reymen", "Entrante → Reymen", "Revisar fallos"]);
    // n8n recorre las ramas de arriba hacia abajo según su lugar en el lienzo.
    const heights = order.map((name) => flow.nodes.find((n) => n.name === name)!.position[1]);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(new Set(heights).size).toBe(3);
    for (const name of ["Reymen: avisos de citas", "Twilio: responder al dueño"]) expect(flow.nodes.find((n) => n.name === name)!.onError).toBe("continueRegularOutput");
    const check = (items: Item[]) => run("Revisar fallos", [], CFG, { "Reymen: avisos de citas": items });
    expect(await check([{ json: { success: true } }])).toEqual([]);
    await expect(check([{ json: { error: { message: "503" } } }])).rejects.toThrow("Reymen: avisos de citas: 503");
  });

  it("una BAJA que falla al guardarse se reprocesa después, con su hora original", async () => {
    const [delivery] = control(await arrive(message({ From: `whatsapp:${CLIENT}`, Body: "BAJA" })));
    const broken = vi.spyOn(db.client.whatsappOptOut, "createMany").mockRejectedValueOnce(new Error("se cayó la base"));
    expect((await post(delivery)).status).toBe(503);
    broken.mockRestore();
    expect(db.tables.whatsappOptOut).toEqual([]);
    const [stored] = db.tables.webhookEvent;
    expect(stored).toMatchObject({ status: "FAILED", eventType: "whatsapp.opt", payload: { kind: "out", phone: CLIENT, at: now.toISOString() } });
    const { processWebhookEventPayload } = await import("@/lib/webhook-processors");
    await processWebhookEventPayload(String(stored.eventType), stored.payload, ORG);
    expect(db.tables.whatsappOptOut).toMatchObject([{ organizationId: ORG, phoneKey: "8123456789", optedOutAt: now, liftedAt: null }]);
    await expect(processWebhookEventPayload("whatsapp.control", { type: "button" }, ORG)).rejects.toThrow("no se reprocesa");
  });

  it("sin poder comprobar que viene de Twilio, se acepta una BAJA pero no un ALTA", async () => {
    const cfg = { ...CFG, twilioAuthToken: "" };
    for (const [Body, count] of [["BAJA", 1], ["ALTA", 0]] as const) expect(control(await arrive(message({ From: `whatsapp:${CLIENT}`, Body }), { cfg }))).toHaveLength(count);
  });

  it("el aviso usa la llave de Reymen para no mandarse dos veces, y dice si salió, se rechazó o no se sabe", async () => {
    const chain = ["Armar aviso de cita", "Una sola vez", "Twilio: enviar aviso", "Resultado del aviso"];
    chain.slice(0, -1).forEach((name, i) => expect(flow.connections[name].main[0].map((c) => c.node)).toEqual([chain[i + 1]]));
    expect(flow.nodes.find((n) => n.name === "Una sola vez")!.parameters.dedupeValue).toBe("={{ $json.idempotencyKey }}");
    const result = async (json: Record<string, unknown>) => (await run("Resultado del aviso", [{ json }]))[0].json.reply;
    expect(await result({ statusCode: 201, body: { sid: "SM1" } })).toBe("enviado");
    expect(await result({ statusCode: 201, body: '{"sid":"SM1"}' })).toBe("enviado");
    expect(await result({ statusCode: 400, body: { code: 21211 } })).toBe("rechazado:21211");
    for (const odd of [{ statusCode: 500, body: {} }, { statusCode: 408 }, { statusCode: 200, body: "<html>" }, { error: { message: "ECONNRESET" } }, {}]) expect(await result(odd)).toBe("incierto");
  });

  it("no guarda las ejecuciones correctas, porque muestran las claves", () => {
    expect(flow.settings).toMatchObject({ saveDataSuccessExecution: "none", saveDataErrorExecution: "all", saveManualExecutions: false, saveExecutionProgress: false });
  });

  it("un cliente normal entra al Inbox como siempre; su BAJA va también a Reymen", async () => {
    const hello = await arrive(message({ From: "whatsapp:+5218123456789", Body: "Hola" }));
    expect([inbox(hello).length, control(hello).length]).toEqual([1, 0]);
    expect(JSON.parse(inbox(hello)[0].body)).toMatchObject({ channel: "whatsapp", contactPhone: CLIENT, message: { role: "USER", content: "Hola" } });
    const bye = await arrive(message({ From: `whatsapp:${CLIENT}`, Body: " BAJA " }));
    expect([inbox(bye).length, control(bye).length]).toEqual([1, 1]);
    expect(await (await post(control(bye)[0])).json()).toMatchObject({ outcome: "opted_out", whatsappReply: null });
  });

  it("un negocio sin dueño recibe bajas y altas y conserva la bandeja", async () => {
    const cfg = { ...CFG, clientes: [{ nombre: "Otro", whatsapp: "+528100000000", orgId: "org_otra", llave: "otra-llave" }] };
    for (const Body of ["Hola", "BAJA", "ALTA", "START"]) {
      const items = await arrive(message({ Body }), { cfg });
      expect([inbox(items).length, control(items).length]).toEqual([1, Body === "Hola" ? 0 : 1]);
    }
  });

  it("arma la plantilla solo con la firma de Reymen, la plantilla configurada y el mismo dueño", async () => {
    vi.stubEnv("N8N_WEBHOOK_SECRET", "");
    const body = JSON.stringify({ organizationId: ORG, event: "appointment.notice", data: { idempotencyKey: "appt:1:v1:owner:review:1", to: OWNER_PHONE, audience: "owner", templateKey: "wolf_appt_owner_buttons_es", variables: { 1: "Luis & Ana" } } });
    const build = (secret: string, cfg: typeof CFG, raw = body) => {
      const ts = String(now.getTime());
      return run("Armar aviso de cita", [{ json: { cfg, req: { headers: { "x-reymen-timestamp": ts, "x-reymen-signature": createWebhookSignature(raw, secret, ts) }, body: JSON.parse(raw) } } }], cfg);
    };
    const cfg = { ...CFG, secretoReymen: "plataforma" };
    const [{ json }] = await build("plataforma", cfg);
    expect(json.idempotencyKey).toBe("appt:1:v1:owner:review:1");
    const form = new URLSearchParams(String(json.form));
    expect(Object.fromEntries(form)).toEqual({ From: "whatsapp:+528100000000", To: `whatsapp:${OWNER_PHONE}`, ContentSid: `HX${"a".repeat(32)}`, ContentVariables: '{"1":"Luis & Ana"}' });
    await expect(build("otro", cfg)).rejects.toThrow("Firma de Reymen inválida");
    await expect(build("plataforma", cfg, body.replace("buttons_es", "link_es"))).rejects.toThrow("Falta la plantilla wolf_appt_owner_link_es");
    await expect(build("plataforma", { ...cfg, clientes: [{ ...cfg.clientes[0], dueno: "+528199999999" }] })).rejects.toThrow("no es el mismo");
  });

  it("contesta solo lo que Reymen pide, a quien escribió", async () => {
    const origin = [{ json: { orgId: ORG, para: OWNER_PHONE } }, { json: { orgId: ORG, para: OWNER_PHONE } }];
    const items = await run("Respuesta → WhatsApp", [{ json: { conversationId: "c", aiMode: "suggest" } }, { json: { success: true, whatsappReply: "Listo: ok" } }], CFG, { "Control → Reymen": origin });
    expect(items).toHaveLength(1);
    expect(Object.fromEntries(new URLSearchParams(String(items[0].json.form)))).toEqual({ From: "whatsapp:+528100000000", To: `whatsapp:${OWNER_PHONE}`, Body: "Listo: ok" });
  });
});

it("los números de México coinciden aunque WhatsApp agregue un 1", () => {
  for (const raw of ["8123456789", "+52 81 2345 6789", "whatsapp:+5218123456789"]) expect(whatsappNumber(raw)).toBe(CLIENT);
  expect(whatsappNumber("+1 (210) 555-0100")).toBe("+12105550100");
  for (const raw of ["", "123", null, undefined]) expect(whatsappNumber(raw)).toBeNull();
});
