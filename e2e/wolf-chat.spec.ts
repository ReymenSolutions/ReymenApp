import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";

// Chat de tallerwolf.com con la API simulada. Los archivos del sitio se sirven desde el repositorio, así que no necesita
// servidor, base de datos ni clave de IA. Para correrlo solo:
//   E2E_BASE_URL=https://wolf.test npx playwright test e2e/wolf-chat.spec.ts
const ROOT = path.resolve(__dirname, "../sites/taller-wolf/v8");
const SITE = "https://wolf.test";
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2" };

type Sent = Record<string, unknown>;
type Reply = { status?: number; body?: unknown } | "abort";

async function openSite(page: Page, api: { chat?: (body: Sent) => Reply | Promise<Reply>; leads?: (body: Sent) => Reply }, file = "servicios.html") {
  const sent = { chat: [] as Sent[], leads: [] as Sent[] };
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const answer = async (route: Route, kind: "chat" | "leads") => {
    const body = route.request().postDataJSON() as Sent;
    sent[kind].push(body);
    const reply = (await api[kind]?.(body)) ?? { status: 500 };
    if (reply === "abort") return route.abort();
    return route.fulfill({ status: reply.status ?? 200, contentType: "application/json", body: JSON.stringify(reply.body ?? {}) });
  };
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== SITE) return route.abort();
    if (url.pathname === "/api/public/chat") return answer(route, "chat");
    if (url.pathname === "/api/public/leads") return answer(route, "leads");
    try {
      const body = await readFile(path.join(ROOT, path.normalize(url.pathname)));
      return await route.fulfill({ contentType: TYPES[path.extname(url.pathname)] ?? "application/octet-stream", body });
    } catch {
      return route.fulfill({ status: 404, body: "" });
    }
  });
  await page.addInitScript(() => localStorage.setItem("tw-consent", "essential"));
  await page.goto(`${SITE}/${file}`);
  return { sent, errors };
}

const lastBot = (page: Page) => page.locator("#chat-log .msg.bot").last();
const openChat = async (page: Page) => {
  await page.locator("#chat-fab").click();
  await expect(page.getByRole("dialog", { name: "Asistente Wolf" })).toBeVisible();
};
const say = async (page: Page, text: string) => {
  await page.getByRole("textbox", { name: "Mensaje", exact: true }).fill(text);
  await page.locator("#chat-input").press("Enter");
};
const fillContact = async (page: Page) => {
  await page.locator("#chat-name").fill("Luis Prueba");
  await page.locator("#chat-phone").fill("81 2345 6789");
  await page.locator("#chat-consent").check();
};

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`chat de Taller Wolf a ${viewport.width} px`, () => {
    test.use({ viewport });

    test("conversa, no interpreta HTML del servidor y conserva la charla al cambiar de página", async ({ page }) => {
      const html = '<img src=x onerror="window.__xss=1"><b>Hola</b>';
      const { sent, errors } = await openSite(page, { chat: () => ({ body: { reply: html, handoff: false } }) });
      await openChat(page);
      await expect(page.locator("#chat-foot")).toContainText("Aviso de privacidad");
      await expect(page.locator("#chat-notice")).toHaveText("Ninguna cita está confirmada hasta que el taller la confirme.");
      await say(page, "¿Qué horario tienen?");
      await expect(lastBot(page)).toContainText(html);
      await expect(page.locator("#chat-log img, #chat-log b")).toHaveCount(0);
      expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
      expect(sent.chat).toEqual([{ message: "¿Qué horario tienen?", lang: "es", sessionId: expect.stringMatching(/^[a-f0-9]{32}$/), messageId: expect.stringMatching(/^[a-f0-9]{32}$/) }]);

      const box = (await page.locator("#chat-panel").boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

      await page.goto(`${SITE}/ubicacion.html`);
      await openChat(page);
      await expect(page.locator("#chat-log")).toContainText("¿Qué horario tienen?");
      await say(page, "Gracias");
      await expect.poll(() => sent.chat.length).toBe(2);
      expect(sent.chat[1].sessionId).toBe(sent.chat[0].sessionId);
      expect(sent.chat[1].messageId).not.toBe(sent.chat[0].messageId);
      expect(errors).toEqual([]);
    });

    test("si pasa a una persona, pide el WhatsApp y lo envía ligado a la conversación", async ({ page }) => {
      let version = 0;
      const { sent } = await openSite(page, { chat: () => ({ body: { reply: null, handoff: true, notice: "x" } }), leads: () => ({ body: { success: true, version: ++version } }) });
      await openChat(page);
      await say(page, "Quiero hablar con una persona");
      const form = page.getByRole("form", { name: "Llama o deja tus datos" });
      await expect(form).toBeVisible();
      await expect(page.locator("#chat-contact-title")).toBeFocused();
      await form.getByRole("button", { name: "Enviar datos" }).click();
      await expect(page.locator("#chat-name")).toBeFocused();
      await expect(page.locator("#chat-phone-error")).not.toBeEmpty();
      await expect(page.locator("#chat-consent-error")).not.toBeEmpty();
      expect(sent.leads).toHaveLength(0);

      await fillContact(page);
      await form.getByRole("button", { name: "Enviar datos" }).click();
      await expect(page.locator("#chat-contact")).toBeHidden();
      await expect(lastBot(page)).toContainText("Recibimos tus datos");
      expect(sent.leads).toEqual([{ name: "Luis Prueba", contact: "81 2345 6789", consent: true, source: "webchat", website: "", sessionId: sent.chat[0].sessionId, operationId: expect.stringMatching(/^[a-f0-9]{32}$/), contactVersion: 0 }]);

      // Corregir el teléfono es otra operación, sobre la versión que devolvió el servidor.
      await page.locator("#chat-person").click();
      await fillContact(page);
      await page.locator("#chat-phone").fill("81 9999 0000");
      await form.getByRole("button", { name: "Enviar datos" }).click();
      await expect.poll(() => sent.leads.length).toBe(2);
      expect(sent.leads[1]).toMatchObject({ contact: "81 9999 0000", contactVersion: 1 });
      expect(sent.leads[1].operationId).not.toBe(sent.leads[0].operationId);

      await say(page, "Es un Civic");
      await expect(lastBot(page)).toContainText("Tu mensaje llegó al taller");
      await expect(page.locator("#chat-contact")).toBeHidden();
    });

    test("con la IA apagada conserva el mensaje y lo manda con el WhatsApp", async ({ page }) => {
      let attempts = 0;
      const { sent } = await openSite(page, { chat: () => ({ status: 503 }), leads: () => (++attempts === 1 ? "abort" : { body: { success: true, version: 1 } }) });
      await openChat(page);
      await say(page, "Mi auto no arranca");
      await expect(lastBot(page)).toContainText("no está disponible");
      await expect(page.locator("#chat-message")).toHaveValue("Mi auto no arranca");
      await fillContact(page);
      await page.getByRole("button", { name: "Enviar datos" }).click();
      await expect(page.locator("#chat-contact-status")).toContainText("Tus datos siguen aquí");
      await expect(page.locator("#chat-phone")).toHaveValue("81 2345 6789");
      await page.getByRole("button", { name: "Enviar datos" }).click();
      await expect(lastBot(page)).toContainText("Recibimos tus datos");
      expect(sent.leads[1]).toEqual(sent.leads[0]);
      expect(sent.leads[1].message).toBe("Mi auto no arranca");
      expect(sent.leads[1].messageId).toBe(sent.chat[0].messageId);
      await expect(page.locator("#chat-input")).toHaveValue("");
    });
  });
}

test("red caída y límite: avisa, conserva lo escrito y permite reintentar", async ({ page }) => {
  const replies: Reply[] = ["abort", { status: 429 }, { body: { reply: "Aquí estamos.", handoff: false } }];
  const { sent } = await openSite(page, { chat: () => replies.shift()! });
  await openChat(page);
  await say(page, "Hola, ¿siguen abiertos?");
  await expect(page.locator("#chat-alert")).toContainText("No pudimos confirmar el envío");
  await expect(page.locator("#chat-input")).toHaveValue("Hola, ¿siguen abiertos?");
  await page.locator("#chat-input").press("Enter");
  await expect(page.locator("#chat-alert")).toContainText("límite de mensajes");
  await expect(page.locator("#chat-input")).toHaveValue("Hola, ¿siguen abiertos?");
  await page.locator("#chat-input").press("Enter");
  await expect(lastBot(page)).toContainText("Aquí estamos.");
  await expect(page.locator("#chat-alert")).toBeHidden();
  await expect(page.locator("#chat-log .msg.me")).toHaveCount(1);
  expect(sent.chat).toHaveLength(3);
  // Los tres intentos son el mismo mensaje para el servidor.
  expect(new Set(sent.chat.map((m) => m.messageId)).size).toBe(1);
});

for (const [name, body] of [["sin versión", { success: true }], ["con una versión que no es entera", { success: true, version: "2" }]] as const) {
  test(`si el servidor responde ${name}, no se muestra éxito y los datos siguen ahí`, async ({ page }) => {
    await openSite(page, { leads: () => ({ body }) });
    await openChat(page);
    await page.locator("#chat-person").click();
    await fillContact(page);
    await page.getByRole("button", { name: "Enviar datos" }).click();
    await expect(page.locator("#chat-contact-status")).toContainText("No pudimos confirmar el envío");
    await expect(page.locator("#chat-phone")).toHaveValue("81 2345 6789");
    await expect(page.locator("#chat-log")).not.toContainText("Recibimos tus datos");
  });
}

test("si el servidor redirige el envío, no lo sigue: avisa y conserva el mensaje", async ({ page }) => {
  await openSite(page, {});
  let followed = false;
  await page.route("**/login", (route) => { followed = true; return route.fulfill({ status: 200, body: "{}" }); });
  await page.route("**/api/public/chat", (route) => route.fulfill({ status: 307, headers: { location: `${SITE}/login` } }));
  await openChat(page);
  await say(page, "Mi auto no arranca");
  await expect(page.locator("#chat-alert")).toContainText("No pudimos confirmar el envío");
  await expect(page.locator("#chat-input")).toHaveValue("Mi auto no arranca");
  expect(followed).toBe(false);
});

test("un doble Enter no manda el mensaje dos veces", async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const { sent } = await openSite(page, { chat: async () => { await gate; return { body: { reply: "Listo.", handoff: false } }; } });
  await openChat(page);
  await say(page, "Hola");
  await page.locator("#chat-input").press("Enter");
  await expect(page.locator("#chat-log .typing")).toBeVisible();
  release();
  await expect(lastBot(page)).toContainText("Listo.");
  expect(sent.chat).toHaveLength(1);
});

test("se usa solo con teclado y Escape devuelve el foco al botón", async ({ page }) => {
  await openSite(page, { chat: () => ({ body: { reply: "Con gusto.", handoff: false } }) });
  const fab = page.locator("#chat-fab");
  await fab.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#chat-input")).toBeFocused();
  await expect(fab).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.type("Hola");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("log", { name: "Conversación" })).toContainText("Con gusto.");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("#chat-person")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#chat-name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#chat-panel")).toBeHidden();
  await expect(fab).toBeFocused();
  await expect(fab).toHaveAttribute("aria-expanded", "false");
});

test("en inglés traduce la ventana, los avisos y el formulario", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tw-lang", "en"));
  await openSite(page, { chat: () => ({ body: { reply: null, handoff: true } }) });
  await page.getByRole("button", { name: "Open chat" }).click();
  await expect(page.getByRole("dialog", { name: "Wolf Assistant" })).toBeVisible();
  await page.getByRole("button", { name: "Hours" }).click();
  await expect(lastBot(page)).toContainText("Call the shop");
  // Sigue a la vista también con el formulario abierto.
  await expect(page.locator("#chat-notice")).toBeInViewport();
  await expect(page.locator("#chat-notice")).toHaveText("No appointment is confirmed until the shop confirms it.");
  await page.getByRole("button", { name: "Send details" }).click();
  await expect(page.locator("#chat-phone-error")).toContainText("10 to 15 digits");
  await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-lang-toggle]")!.click());
  await expect(page.locator("#chat-phone-error")).toContainText("10 a 15 dígitos");
  await expect(lastBot(page)).toContainText("Llama al taller");
});

test("todas las páginas tienen un solo chat", async ({ page }) => {
  const { errors } = await openSite(page, {});
  for (const file of ["index", "servicios", "proceso", "garantia", "ubicacion", "cotizar", "agendar", "privacidad", "terminos", "cookies"]) {
    await page.goto(`${SITE}/${file}.html`);
    await expect(page.locator("#chat-fab"), file).toHaveCount(1);
    await expect(page.locator(".chat-panel"), file).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

test("dos pestañas: la atrasada ve el conflicto, no un éxito, y al confirmar sí se guarda; la recarga conserva la versión", async ({ context }) => {
  // Servidor simulado con la misma regla que el real.
  const current = { version: 0, phone: "" };
  const leads = (body: Sent): Reply => {
    if (body.contactVersion !== current.version) return { status: 409, body: { error: "Contact changed", version: current.version, phoneEnding: current.phone.slice(-4) } };
    Object.assign(current, { version: current.version + 1, phone: String(body.contact).replace(/\D/g, "") });
    return { body: { success: true, version: current.version } };
  };
  const leave = async (page: Page, phone: string) => {
    if (await page.locator("#chat-panel").isHidden()) await openChat(page);
    if (await page.locator("#chat-contact").isHidden()) await page.locator("#chat-person").click();
    await page.locator("#chat-name").fill("Luis Prueba");
    await page.locator("#chat-phone").fill(phone);
    await page.locator("#chat-consent").check();
    await page.getByRole("button", { name: "Enviar datos" }).click();
  };
  const first = await context.newPage();
  await openSite(first, { leads });
  await leave(first, "81 1111 0001");
  await expect(lastBot(first)).toContainText("Recibimos tus datos");

  // «Duplicar pestaña» copia la sesión.
  const copy = await first.evaluate(() => sessionStorage.getItem("tw-chat")!);
  const second = await context.newPage();
  await second.addInitScript((state) => { if (!sessionStorage.getItem("tw-chat")) sessionStorage.setItem("tw-chat", state); }, copy);
  await openSite(second, { leads });
  await leave(second, "81 2222 0002");
  await expect.poll(() => current).toEqual({ version: 2, phone: "8122220002" });

  const thanks = await first.locator("#chat-log .msg.bot").count();
  await leave(first, "81 3333 0003");
  await expect(first.locator("#chat-contact-status")).toContainText("terminado en 0002");
  await expect(first.locator("#chat-phone")).toHaveValue("81 3333 0003");
  await expect(first.locator("#chat-log .msg.bot")).toHaveCount(thanks);
  expect(current.phone).toBe("8122220002");
  await first.getByRole("button", { name: "Enviar datos" }).click();
  await expect.poll(() => current).toEqual({ version: 3, phone: "8133330003" });
  // La versión nueva se guarda al llegar la respuesta: recargar antes sería otro caso.
  await expect(first.locator("#chat-contact")).toBeHidden();

  await first.reload();
  await leave(first, "81 4444 0004");
  await expect.poll(() => current).toEqual({ version: 4, phone: "8144440004" });
});

for (const [width, height] of [[390, 530], [1024, 480]]) {
  test(`temas, acciones y contacto a ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openSite(page, { chat: () => ({ body: { topic: "hours_location", reply: "Horario y ubicación" } }) });
    await openChat(page);
    const buttons = page.locator("#chat-quick button, #chat-person");
    await expect(buttons).toHaveText(["Servicios", "Horario", "Ubicación", "Cotizar", "Agendar cita", "Garantía", "Hablar con una persona"]);
    await expect.poll(() => buttons.evaluateAll(nodes => nodes.every(n => n.getBoundingClientRect().height >= 48))).toBe(true);
    await page.locator("#chat-quick button").nth(2).click();
    await expect(lastBot(page).getByText("Cómo llegar")).toHaveAttribute("href", /^https:\/\/www.google.com\/maps/);
    await expect(lastBot(page).getByText("Llamar al taller")).toHaveAttribute("href", "tel:+528711079931");
    await expect(page.locator("#chat-input")).toBeInViewport({ ratio: 1 });
    await page.locator("#chat-person").click();
    await expect(page.locator("#chat-scroll")).toBeHidden();
    await expect(page.locator("#chat-contact a[href^='tel:']")).toBeInViewport();
    await page.locator("#chat-message").scrollIntoViewIfNeeded();
    await expect(page.locator("#chat-message")).toBeInViewport({ ratio: 1 });
  });
}
