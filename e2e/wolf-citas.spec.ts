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

type Request = { id: string; version: number; status: string; startsAt: string; timezone: string; inReview: boolean };
type Body = Record<string, unknown>;

/** Servidor simulado: guarda una solicitud y aplica la regla de versiones. `taken` simula que ganaron el horario. */
async function shop(context: BrowserContext, { enabled = true, lang = "es" } = {}) {
  const state = { request: null as Request | null, slots: [NINE, TEN], taken: false, lost: false, sent: [] as Body[], errors: [] as string[] };
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.origin !== SITE) return route.abort();
    if (url.pathname === "/api/public/chat") return json(200, { reply: "Elige día y horario en el formulario.", handoff: false, topic: "appointment" });
    if (url.pathname === "/api/workshop/public/arrival-slots") return json(200, { timezone: "America/Monterrey", today: new Date().toISOString().slice(0, 10), maxDate: "2099-01-01", slots: url.searchParams.get("date") ? state.slots : [] });
    if (url.pathname === "/api/workshop/public/appointment-requests") {
      if (!enabled) return json(404, { error: "unavailable" });
      const body = route.request().postDataJSON() as Body;
      if (body.action !== "status") state.sent.push(body);
      if (body.action === "create") {
        if (state.taken) { state.taken = false; state.slots = [TEN]; return json(409, { error: "slot_unavailable" }); }
        state.request ??= { id: "r1", version: 1, status: "pending", startsAt: String(body.startsAt), timezone: "America/Monterrey", inReview: false };
        if (state.lost) { state.lost = false; return route.abort(); }
        return json(200, { request: state.request, contactVersion: 1 });
      }
      if (body.action === "answer") {
        if (body.version !== state.request!.version) return json(409, { error: "stale" });
        Object.assign(state.request!, { version: state.request!.version + 1, status: body.accept ? "confirmed" : "withdrawn" });
      }
      return json(200, { request: state.request });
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
      await expect(page.locator("#chat-b-whatsapp")).not.toBeChecked();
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
  await expect(page.locator("#chat-log .msg.bot").last()).toContainText("cambió");
});

test("con las citas del chat apagadas no aparece el botón y el chat sigue igual", async ({ context }) => {
  const { state, visit } = await shop(context, { enabled: false });
  const page = await visit();
  await page.locator("#chat-input").fill("Quiero una cita");
  await page.locator("#chat-input").press("Enter");
  await expect(page.locator("#chat-log .msg.bot").last()).toContainText("Elige día");
  await expect(page.locator("#chat-book")).toBeHidden();
  await expect(page.locator("#chat-booking")).toBeHidden();
  expect(state.errors).toEqual([]);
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
