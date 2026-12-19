import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { assertFiscalDisposable, FISCAL_BROWSER_ORG as organizationId, FISCAL_BROWSER_PASSWORD, seedFiscalBrowser } from "../scripts/fixtures/workshop-fiscal-e2e";

test.skip(process.env.FISCAL_E2E_DISPOSABLE !== "true", "Solo con base local desechable");
test.use({ viewport: { width: 390, height: 844 } });
test.setTimeout(90000);
const db = new PrismaClient();
const root = "/portal/workshop";
test.beforeAll(async () => {
  assertFiscalDisposable();
  if (!await db.organization.findUnique({ where: { id: organizationId } })) await seedFiscalBrowser();
});
test.afterAll(() => db.$disconnect());
async function login(page: Page, account = "owner-light") {
  await page.goto("/login");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(page.url()).hostname);
  await page.locator("input[type=email]").fill(account + "@fiscal.invalid");
  await page.locator("input[type=password]").fill(FISCAL_BROWSER_PASSWORD);
  await page.locator("button[type=submit]").click();
  await page.waitForURL(url => url.pathname.startsWith("/portal"));
}
test.beforeEach(async ({page}) => {
  assertFiscalDisposable();
  await db.rateLimitHit.deleteMany({where:{key:{startsWith:"login:"}}});
  await login(page);
});
async function loseReply(page: Page) {
  await page.route("**/portal/workshop**", async route => {
    if (!route.request().headers()["next-action"]) return route.continue();
    await route.fetch();
    await route.abort("failed");
    await page.unroute("**/portal/workshop**");
  });
}
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}
test("P0-02 · recuperar compra pagada tras perder respuesta", async ({page}) => {
  const part = await db.workshopPart.create({ data: { organizationId, sku: "UX-02", nombre: "Filtro UX", unidad: "pza", costoNeto: 10, precioVentaNeto: 20 } });
  await page.goto(root+"?tab=purchases&view=paid");
  await page.locator("input[name=proveedor]").fill("Proveedor UX");
  await page.getByLabel("Refacción", {exact:true}).selectOption(part.id);
  await loseReply(page);
  await page.getByRole("button",{name:"Guardar compra"}).click();
  const where = {organizationId, proveedor:"Proveedor UX"};
  await expect.poll(() => db.workshopPurchase.count({where})).toBe(1);
  await page.reload();
  await expect(page.getByRole("button",{name:"Registrar otra compra"})).toBeVisible();
  const purchase = await db.workshopPurchase.findFirstOrThrow({where,include:{cashMovements:true,inventoryMovements:true}});
  expect(purchase.cashMovements).toHaveLength(1);
  expect(purchase.inventoryMovements).toHaveLength(1);
  await fits(page);
});

test("P0-03 · recuperar abono y registrar otro deliberadamente", async ({page}) => {
  const id = "cfiscalbrowserorderunpaid";
  await page.goto(root+"?tab=orders&orderId="+id);
  const card = page.locator("#order-"+id);
  const pay = async () => {
    await card.getByLabel("Monto del pago").fill("200");
    await card.getByRole("button",{name:"Registrar pago",exact:true}).click();
  };
  const balance = async () => (await db.workshopWorkOrder.findUniqueOrThrow({where:{id}})).saldo.toString();
  await loseReply(page);
  await pay();
  await expect.poll(balance).toBe("4200");
  await page.reload();
  await card.getByRole("button",{name:"Registrar otro abono"}).click();
  await pay();
  await expect.poll(balance).toBe("4000");
  await fits(page);
});
