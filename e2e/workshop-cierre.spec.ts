import { officialHolidays } from "../src/lib/workshop/holidays";
import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { assertFiscalDisposable, FISCAL_BROWSER_ORG as organizationId, FISCAL_BROWSER_PASSWORD, seedFiscalBrowser } from "../scripts/fixtures/workshop-fiscal-e2e";

// Recorrido de un taller en un celular de 390 px, con la misma base desechable que workshop-ux-p0.
test.skip(process.env.FISCAL_E2E_DISPOSABLE !== "true", "Solo con base local desechable");
test.use({ viewport: { width: 390, height: 844 }, actionTimeout: 15000 });
test.setTimeout(120000);
const db = new PrismaClient();
const shots = process.env.CIERRE_SHOTS;
let serviceId = "";

test.beforeAll(async () => {
  assertFiscalDisposable();
  if (!await db.organization.findUnique({ where: { id: organizationId } })) await seedFiscalBrowser();
  await db.organization.update({ where: { id: organizationId }, data: { timezone: "America/Monterrey" } });
  await db.organizationModule.createMany({ data: (["REALTY", "LOYALTY", "NFC_QR", "AI_WHATSAPP"] as const).map((module) => ({ organizationId, module })), skipDuplicates: true });
  serviceId = (await db.service.create({ data: { organizationId, name: "Recepción", durationMinutes: 30, bufferMinutes: 0 } })).id;
  if (!await db.availabilityRule.count({ where: { organizationId } })) await db.availabilityRule.createMany({ data: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ organizationId, dayOfWeek, startMinute: 540, endMinute: 1140 })) });
});
test.afterAll(() => db.$disconnect());
test.beforeEach(async () => { await db.rateLimitHit.deleteMany({ where: { key: { startsWith: "login:" } } }); });

async function submitLogin(page: Page, password: string) {
  await page.goto("/login");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(page.url()).hostname);
  await page.locator("input[type=email]").fill("owner-light@fiscal.invalid");
  await page.locator("input[type=password]").fill(password);
  await page.locator("button[type=submit]").click();
}
async function login(page: Page) {
  await submitLogin(page, FISCAL_BROWSER_PASSWORD);
  await page.waitForURL((url) => url.pathname.startsWith("/portal"));
}
async function fits(page: Page, name: string) {
  await page.waitForLoadState("networkidle").catch(() => {});
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1).catch(() => null), { message: `${name} se sale de la pantalla` }).toBe(true);
}

test("contraseña equivocada: el aviso se queda en pantalla", async ({ page }) => {
  await submitLogin(page, "incorrecta");
  await expect(page.locator("form [role=alert], main [role=alert]").first()).toBeVisible();
  await page.waitForTimeout(6000);
  await expect(page.locator("form [role=alert], main [role=alert]").first()).toBeVisible();
  await fits(page, "login");
});

test("contacto → cliente → auto → cotización, sin volver a capturar", async ({ page }) => {
  await login(page);
  const lead = await db.lead.create({ data: { organizationId, name: "Contacto Móvil", phone: "+528110000077", phoneKey: "8110000077" } });
  await page.goto("/portal/workshop?tab=contacts");
  await fits(page, "contactos");
  await page.goto(`/portal/leads/${lead.id}`);
  await page.getByRole("button", { name: /Convertir/ }).click();
  await page.waitForURL(/tab=vehicles&customerId=/);
  const customers = await db.customer.findMany({ where: { organizationId, phoneKey: "8110000077" } });
  expect(customers).toHaveLength(1);
  expect(customers[0].leadId).toBe(lead.id);
  const form = page.locator("#new-vehicle");
  await expect(form.locator("select").first()).toHaveValue(customers[0].id);
  await form.locator("[name=marca]").fill("Nissan");
  await form.locator("[name=modelo]").fill("Versa");
  await form.locator("[name=anio]").fill("2020");
  await form.locator("[name=placas]").fill("MOV0077");
  await fits(page, "auto-nuevo");
  await form.getByRole("button", { name: "Guardar vehículo" }).click();
  await expect.poll(() => db.workshopVehicle.count({ where: { organizationId, customerId: customers[0].id, placas: "MOV0077" } })).toBe(1);
  await page.goto("/portal/workshop/quotes/new");
  await expect(page.locator("body")).toContainText("MOV0077");
  await fits(page, "cotizacion-nueva");
});

test("cita interna con horarios reales", async ({ page }) => {
  await login(page);
  await page.goto("/portal/appointments");
  await page.getByRole("button", { name: "Nueva cita" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("select").nth(0).selectOption({ index: 2 });
  await dialog.locator("select").nth(1).selectOption({ index: 2 });
  await dialog.locator("select").nth(2).selectOption(serviceId);
  const day = new Date(Date.now() + 4 * 86_400_000);
  // Ni fin de semana ni festivo: esos días el taller no da horarios.
  while ([0, 6].includes(day.getUTCDay()) || officialHolidays(day.getUTCFullYear()).includes(day.toISOString().slice(0, 10))) day.setUTCDate(day.getUTCDate() + 1);
  await dialog.getByLabel("Fecha").fill(day.toISOString().slice(0, 10));
  await dialog.locator("fieldset button").first().click();
  await fits(page, "cita-nueva");
  await dialog.getByRole("button", { name: "Guardar cita" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => db.appointment.count({ where: { organizationId, serviceId, source: "manual", leadId: { not: null } } })).toBe(1);
  await fits(page, "citas");
  await page.reload();
  const appointment = await db.appointment.findFirstOrThrow({ where: { organizationId, serviceId }, include: { lead: true } });
  await expect(page.locator("main").getByText(appointment.lead!.name!).first()).toBeVisible();
  // «Datos incompletos» existe como opción del filtro; en la cita no debe salir.
  await expect(page.getByText(/Datos incompletos/).and(page.locator(":not(option)"))).toHaveCount(0);
});

test("servicio con precio aparece al cotizar", async ({ page }) => {
  await login(page);
  await page.goto("/portal/workshop?tab=settings");
  await page.getByRole("main").getByText("Agregar servicio").click();
  const form = page.locator("details form");
  await form.locator("[name=nameEs]").fill("PRUEBA Afinación");
  await form.locator("[name=nameEn]").fill("TEST Tune-up");
  await form.locator("[name=precioVentaNeto]").fill("1500");
  await form.locator("[name=duracionMin]").fill("90");
  await form.getByRole("button", { name: "Guardar" }).click();
  await expect.poll(async () => (await db.workshopService.findFirst({ where: { organizationId, nameEs: "PRUEBA Afinación" } }))?.duracionMin).toBe(90);
  await page.goto("/portal/workshop/quotes/new");
  await page.locator("select[name=vehicleId]").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  const service = page.locator("select").filter({ has: page.locator("option", { hasText: "PRUEBA Afinación · $1,500.00 MXN" }) });
  await service.selectOption({ label: "PRUEBA Afinación · $1,500.00 MXN" });
  await expect(page.locator("input[name=servicioTitulo]")).toHaveValue("PRUEBA Afinación");
});

test("todas las pestañas caben en 390 px, sin avisos de «no listo» ni otros giros", async ({ page }) => {
  await login(page);
  await fits(page, "inicio");
  for (const tab of ["panel", "quotes", "orders", "vehicles", "contacts", "inventory", "purchases", "cash", "guide", "settings"]) {
    await page.goto(`/portal/workshop?tab=${tab}`);
    await expect(page.locator("main")).not.toContainText(/no está listo|todavía no está|próximamente/i);
    await fits(page, `tab-${tab}`);
  }
  for (const path of ["dashboard", "leads", "conversations", "ai-channels", "loyalty", "smartcard", "settings"]) {
    await page.goto(`/portal/${path}`);
    expect(new URL(page.url()).pathname).toBe(`/portal/${path}`);
    await expect(page.locator("main")).not.toContainText(/restaurante|bienes raíces|recámaras/i);
    await fits(page, `modulo-${path}`);
  }
});
