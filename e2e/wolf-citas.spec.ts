import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

// Cita desde el chat de tallerwolf.com con la API simulada; los archivos del sitio salen del repositorio. Para correrlo solo:
//   E2E_BASE_URL=https://wolf.test npx playwright test e2e/wolf-citas.spec.ts
const ROOT = path.resolve(__dirname, "../sites/taller-wolf/v8");
const SITE = "https://wolf.test";
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2" };
const TOMORROW = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
const NINE = `${TOMORROW}T15:00:00.000Z`, TEN = `${TOMORROW}T16:00:00.000Z`;

type Request = { id: string; version: number; status: string; startsAt: string; timezone: string; inReview: boolean; moved?: boolean };
type Body = Record<string, unknown>;

/** Servidor simulado: guarda una solicitud y aplica la regla de versiones. `taken` simula que ganaron el horario. */
async function shop(context: BrowserContext, { enabled = true, lang = "es" } = {}) {
  const state = { enabled, whatsappNotices: undefined as boolean | undefined, topic: "appointment_form", down: false, request: null as Request | null, slots: [NINE, TEN], taken: false, lost: false, sent: [] as Body[], chats: [] as Body[], asked: [] as Body[], errors: [] as string[] };
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.origin !== SITE) return route.abort();
    if (url.pathname === "/api/public/chat") { state.chats.push(route.request().postDataJSON()); return json(200, { reply: "Texto aprobado sobre citas.", handoff: false, topic: state.topic }); }
    if (url.pathname === "/api/public/leads") { state.chats.push(route.request().postDataJSON()); return json(200, { success: true, version: 1 }); }
    if (url.pathname === "/api/workshop/public/arrival-slots") return json(200, { timezone: "America/Monterrey", today: new Date().toISOString().slice(0, 10), maxDate: "2099-01-01", slots: url.searchParams.get("date") ? state.slots : [] });
    if (url.pathname === "/api/workshop/public/appointment-requests") {
      if (state.down) return route.abort();
      const body = route.request().postDataJSON() as Body;
      const view = () => state.request && { ...state.request, live: ["pending", "proposed", "scheduled", "confirmed"].includes(state.request.status) };
      (body.action === "status" ? state.asked : state.sent).push(body);
      if (body.action === "create") {
        if (state.taken) { state.taken = false; state.slots = [TEN]; return json(409, { error: "slot_unavailable" }); }
        state.request ??= { id: "r1", version: 1, status: "pending", startsAt: String(body.startsAt), timezone: "America/Monterrey", inReview: false };
        if (state.lost) { state.lost = false; return route.abort(); }
        return json(200, { request: view(), contactVersion: 1 });
      }
      if (body.action === "answer") {
        if (body.version !== state.request!.version) return json(409, { error: "stale" });
        Object.assign(state.request!, { version: state.request!.version + 1, status: body.accept ? "confirmed" : "withdrawn" });
      }
      return json(200, { enabled: state.enabled, whatsappNotices: state.whatsappNotices, request: view() });
    }
    try {
      return await route.fulfill({ contentType: TYPES[path.extname(url.pathname)] ?? "application/octet-stream", body: await readFile(path.join(ROOT, path.normalize(url.pathname))) });
    } catch {
      return route.fulfill({ status: 404, body: "" });
    }
  });
  await context.addInitScript((l) => { localStorage.setItem("tw-consent", "essential"); if (!localStorage.getItem("tw-lang")) localStorage.setItem("tw-lang", l); }, lang);
  const visit = async () => {
    const page = await context.newPage();
    page.on("pageerror", (e) => state.errors.push(e.message));
    await page.goto(`${SITE}/servicios.html`);
    await page.locator("#chat-fab").click();
    return page;
  };
  return { state, visit };
}
const card = (page: Page) => page.locator("#chat-appt");
async function fill(page: Page, time = NINE) {
  await page.locator("#chat-b-date").fill(TOMORROW);
  await page.locator("#chat-b-time").selectOption(time);
  await page.locator("#chat-b-name").fill("Luis Prueba");
  await page.locator("#chat-b-phone").fill("81 2345 6789");
  await page.locator("#chat-b-consent").check();
}
const submit = (page: Page) => page.locator("#chat-booking").getByRole("button", { name: /Pedir cita|Request/ }).click();

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`cita desde el chat a ${viewport.width} px`, () => {
    test.use({ viewport });

    test("pide, espera al taller, recibe otra hora y la acepta; nunca dice confirmada antes", async ({ context }) => {
      const { state, visit } = await shop(context);
      const page = await visit();
      await page.locator("#chat-input").fill("¿Me dan servicio el finde?");
      await page.locator("#chat-input").press("Enter");
      await expect(page.locator("#chat-booking-title")).toBeFocused();
      await submit(page);
      await expect(page.locator("#chat-b-time-error")).not.toBeEmpty();
      await expect(page.locator("#chat-b-consent-error")).not.toBeEmpty();
      expect(state.sent).toHaveLength(0);
      // Nadie envía esos avisos todavía: no se ofrece la casilla y se dice dónde sale la respuesta.
      await expect(page.locator("#chat-booking input[type=checkbox]:visible")).toHaveCount(1);
      await expect(page.locator("#chat-booking")).toContainText("Por ahora no mandamos avisos por WhatsApp");
      await expect(page.locator("#chat-booking")).toContainText("La respuesta sale en este chat");
      await fill(page);
      await submit(page);

      await expect(card(page)).toContainText("falta que el taller la autorice");
      await expect(card(page)).not.toContainText("Tu cita está confirmada");
      expect(state.sent[0]).toMatchObject({ action: "create", startsAt: NINE, consent: true, whatsappConsent: false, contactVersion: 0, requestKey: expect.stringMatching(/^[a-f0-9]{32}$/) });
      await expect(page.locator("#chat-book")).toBeHidden();

      state.request!.inReview = true;
      await page.locator("#chat-close").click();
      await page.locator("#chat-fab").click();
      await expect(card(page)).toContainText("está en revisión");

      Object.assign(state.request!, { version: 2, status: "proposed", startsAt: TEN });
      await page.locator("#chat-close").click();
      await page.locator("#chat-fab").click();
      await expect(card(page)).toContainText("10:00");
      await expect(card(page)).not.toContainText("..");
      await expect(card(page)).not.toContainText("Tu cita está confirmada");
      await card(page).getByRole("button", { name: "Aceptar esta hora" }).dblclick();
      await expect(card(page)).toContainText("Tu cita está confirmada");
      expect(state.sent.filter((b) => b.action === "answer")).toEqual([{ action: "answer", sessionId: state.sent[0].sessionId, requestId: "r1", version: 2, accept: true }]);

      const box = (await page.locator("#chat-panel").boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      expect(state.errors).toEqual([]);
    });
  });
}

test("si cierra la pestaña, al volver ve la respuesta", async ({ context }) => {
  const { state, visit } = await shop(context);
  const page = await visit();
  await page.locator("#chat-book").click();
  await fill(page);
  await submit(page);
  await expect(card(page)).toBeVisible();
  await page.close();
  Object.assign(state.request!, { version: 2, status: "confirmed" });
  const back = await visit();
  await expect(card(back)).toContainText("Tu cita está confirmada");
  await expect(card(back).getByRole("button")).toHaveCount(0);
});

test("otra persona en el mismo navegador: ve la cita guardada, pero conversa y deja sus datos en una sesión nueva", async ({ context }) => {
  const { state, visit } = await shop(context);
  const page = await visit();
  await page.locator("#chat-book").click();
  await fill(page);
  await submit(page);
  await expect(card(page)).toBeVisible();
  const first = state.sent[0].sessionId;
  await page.close();
  Object.assign(state.request!, { version: 2, status: "proposed", startsAt: TEN });

  const back = await visit();
  await expect(card(back)).toContainText("10:00");
  expect(state.asked.at(-1)!.sessionId).toBe(first);
  await back.locator("#chat-input").fill("Quiero una cita");
  await back.locator("#chat-input").press("Enter");
  // No se le manda a un formulario que no puede abrir.
  await expect(back.locator("#chat-alert")).toContainText("ya hay una cita en pie");
  await expect(back.locator("#chat-alert").getByRole("link", { name: "Ir a Agendar cita" })).toBeVisible();
  await back.locator("#chat-alert").getByRole("button", { name: "Llamar o dejar datos" }).click();
  await back.locator("#chat-name").fill("Ana Otra");
  await back.locator("#chat-phone").fill("81 9999 0000");
  await back.locator("#chat-consent").check();
  await back.locator("#chat-contact").locator('button[type="submit"]').click();
  await expect.poll(() => state.chats.length).toBe(2);
  expect(new Set(state.chats.map((b) => b.sessionId)).size).toBe(1);
  expect(state.chats[0].sessionId).not.toBe(first);
  expect(state.chats[1]).toMatchObject({ name: "Ana Otra", contactVersion: 0 });
  // Cambiar de página no las mezcla, y la cita se responde con la sesión que la pidió.
  await back.reload();
  await back.locator("#chat-fab").click();
  await card(back).getByRole("button", { name: "Aceptar esta hora" }).click();
  await expect(card(back)).toContainText("Tu cita está confirmada");
  expect(state.sent.at(-1)).toMatchObject({ action: "answer", sessionId: first });
  expect(state.errors).toEqual([]);
});

test("reactivada como Programada: lo dice sin llamarla confirmada", async ({ context }) => {
  const { state, visit } = await shop(context);
  state.request = { id: "r1", version: 4, status: "scheduled", startsAt: NINE, timezone: "America/Monterrey", inReview: false };
  const page = await visit();
  await expect(card(page)).toContainText("Tu cita está programada");
  await expect(card(page)).toContainText("Todavía no está confirmada");
  await expect(page.locator("#chat-book")).toBeHidden();
});

test("si ganaron el horario lo dice, conserva los datos y deja elegir otro", async ({ context }) => {
  const { state, visit } = await shop(context);
  const page = await visit();
  await page.locator("#chat-book").click();
  await fill(page);
  state.taken = true;
  await submit(page);
  await expect(page.locator("#chat-booking-status")).toContainText("acaba de ocuparse");
  await expect(page.locator("#chat-b-name")).toHaveValue("Luis Prueba");
  await expect(page.locator(`#chat-b-time option[value="${NINE}"]`)).toHaveCount(0);
  await page.locator("#chat-b-time").selectOption(TEN);
  await submit(page);
  await expect(card(page)).toContainText("10:00");
});

test("si se pierde la respuesta, reintentar usa la misma llave y no pide dos citas", async ({ context }) => {
  const { state, visit } = await shop(context);
  const page = await visit();
  await page.locator("#chat-book").click();
  await fill(page);
  state.lost = true;
  await submit(page);
  await expect(page.locator("#chat-booking-status")).toContainText("No pudimos confirmar el envío");
  await submit(page);
  await expect(card(page)).toBeVisible();
  expect(new Set(state.sent.map((b) => b.requestKey)).size).toBe(1);
});

test("cancelar pide confirmarlo; si el taller se adelantó, muestra cómo quedó", async ({ context }) => {
  const { state, visit } = await shop(context);
  const page = await visit();
  await page.locator("#chat-book").click();
  await fill(page);
  await submit(page);
  await card(page).getByRole("button", { name: "Cancelar solicitud" }).click();
  expect(state.sent.filter((b) => b.action === "answer")).toHaveLength(0);
  Object.assign(state.request!, { version: 2, status: "confirmed" });
  await card(page).getByRole("button", { name: "Sí, cancelar" }).click();
  await expect(card(page)).toContainText("Tu cita está confirmada");
  await expect(page.locator("#chat-log")).toContainText("La solicitud cambió mientras respondías");
  await expect(page.locator("#chat-log .msg.bot").last()).toContainText("Tu cita está confirmada");
});

test("si el taller la cambia lo ve arriba y en la conversación, una vez; «no asistió» no dice que la cancelaron", async ({ context }) => {
  const { state, visit } = await shop(context);
  state.request = { id: "r1", version: 2, status: "confirmed", startsAt: NINE, timezone: "America/Monterrey", inReview: false };
  const page = await visit();
  await expect(card(page)).toContainText("Tu cita está confirmada");
  const reopen = async () => { await page.locator("#chat-close").click(); await page.locator("#chat-fab").click(); };
  Object.assign(state.request, { version: 3, startsAt: TEN, moved: true });
  await reopen();
  const moved = page.locator("#chat-log .msg.bot").filter({ hasText: "El taller cambió tu cita" });
  await expect(card(page)).toContainText("El taller cambió tu cita");
  await expect(moved).toHaveCount(1);
  await reopen();
  await page.reload();
  await page.locator("#chat-fab").click();
  await expect(card(page)).toContainText("10:00");
  await expect(moved).toHaveCount(1);
  Object.assign(state.request, { status: "no_show", moved: false });
  await reopen();
  await expect(card(page)).toContainText("no llegaste a tu cita");
  await expect(card(page)).not.toContainText("canceló");
});

test("con una cita confirmada no ofrece pedir otra; al preguntar por citas remite a su estado", async ({ context }) => {
  const { state, visit } = await shop(context);
  state.request = { id: "r1", version: 2, status: "confirmed", startsAt: NINE, timezone: "America/Monterrey", inReview: false };
  state.topic = "appointment_status";
  const page = await visit();
  await expect(card(page)).toContainText("Tu cita está confirmada");
  await expect(page.locator("#chat-book")).toBeHidden();
  await page.locator("#chat-input").fill("Quiero otra cita");
  await page.locator("#chat-input").press("Enter");
  await expect(card(page)).toBeFocused();
  await expect(page.locator("#chat-booking")).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("tw-appt"))).toContain("until");
});

test("si no se puede consultar el estado, ofrece Agendar cita o WhatsApp; al volver el servicio abre el formulario", async ({ context }) => {
  const { state, visit } = await shop(context);
  state.down = true;
  const page = await visit();
  await page.locator("#chat-input").fill("Quiero una cita");
  await page.locator("#chat-input").press("Enter");
  const alert = page.locator("#chat-alert");
  await expect(alert).toContainText("No pudimos abrir el formulario");
  await expect(alert.getByRole("link", { name: "Ir a Agendar cita" })).toHaveAttribute("href", "agendar.html");
  await expect(alert.getByRole("button", { name: "Llamar o dejar datos" })).toBeVisible();
  state.down = false;
  await page.locator("#chat-input").fill("Quiero una cita");
  await page.locator("#chat-input").press("Enter");
  await expect(page.locator("#chat-booking")).toBeVisible();
  await expect(alert).toBeHidden();
});

test("con las citas del chat apagadas no se piden nuevas, pero la abierta se puede responder", async ({ context }) => {
  const { state, visit } = await shop(context, { enabled: false });
  state.topic = "appointment";
  const page = await visit();
  await page.locator("#chat-input").fill("Quiero una cita");
  await page.locator("#chat-input").press("Enter");
  await expect(page.locator("#chat-log .msg.bot").last()).toContainText("Texto aprobado");
  await expect(page.locator("#chat-book")).toBeHidden();
  await expect(page.locator("#chat-booking")).toBeHidden();
  await expect(page.locator("#chat-alert")).toBeHidden();

  state.request = { id: "r1", version: 2, status: "proposed", startsAt: TEN, timezone: "America/Monterrey", inReview: false };
  await page.locator("#chat-close").click();
  await page.locator("#chat-fab").click();
  await card(page).getByRole("button", { name: "Aceptar esta hora" }).click();
  await expect(card(page)).toContainText("Tu cita está confirmada");
  expect(state.errors).toEqual([]);
});

test("con los avisos encendidos ofrece el permiso sin marcarlo, y solo viaja si la persona lo marca", async ({ context }) => {
  const { state, visit } = await shop(context);
  state.whatsappNotices = true;
  const page = await visit();
  await page.locator("#chat-book").click();
  await expect(page.locator("#chat-b-nowa")).toBeHidden();
  const permission = page.getByRole("checkbox", { name: /avisos de esta cita/ });
  await expect(permission).toBeVisible();
  await expect(permission).not.toBeChecked();
  await fill(page);
  state.taken = true;
  await submit(page);
  await expect(page.locator("#chat-booking-status")).toContainText("acaba de ocuparse");
  await permission.check();
  await page.locator("#chat-b-time").selectOption(TEN);
  await submit(page);
  await expect(card(page)).toBeVisible();
  expect(state.sent.map((b) => b.whatsappConsent)).toEqual([false, true]);
});

test("en inglés", async ({ context }) => {
  const { visit } = await shop(context, { lang: "en" });
  const page = await visit();
  await page.getByRole("button", { name: "Request an appointment" }).click();
  await expect(page.getByRole("form", { name: "Request your appointment" })).toBeVisible();
  await fill(page);
  await submit(page);
  await expect(card(page)).toContainText("the shop still has to approve it");
  await expect(card(page).getByRole("button", { name: "Cancel request" })).toBeVisible();
});
