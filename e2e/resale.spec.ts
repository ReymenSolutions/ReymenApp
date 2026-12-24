import { test, expect, devices } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import sharp from "sharp";
import { randomBytes } from "crypto";
import { mkdirSync, writeFileSync } from "fs";

/**
 * Reymen Reventa, flujo del piloto en tamaño de celular: alta en 3 pasos → precio con fuente → aprobar →
 * «Ya se vendió» → ganancia en el inicio. Costo y piso nunca aparecen en el texto para Marketplace.
 */
const prisma = new PrismaClient();
const TEST_EMAIL = `e2e-resale-${Date.now()}@example.com`;
const TEST_PASSWORD = "Reventa12345";
const STATE = "test-results/resale-auth.json";
mkdirSync("test-results", { recursive: true });
writeFileSync(STATE, JSON.stringify({ cookies: [], origins: [] }));

test.describe("Reymen Reventa (celular)", () => {
  test.describe.configure({ mode: "serial" });
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, storageState: STATE });
  let orgId = "";

  test.beforeAll(async ({ browser }) => {
    const org = await prisma.organization.create({ data: { name: `E2E Reventa ${Date.now()}`, slug: `e2e-reventa-${Date.now()}`, n8nWebhookSecret: randomBytes(32).toString("hex") } });
    orgId = org.id;
    await prisma.organizationModule.create({ data: { organizationId: org.id, module: "RESALE", status: "ACTIVE", source: "ADMIN_GRANTED" } });
    await prisma.resaleSettings.create({ data: { organizationId: org.id, minProfitMxn: 149, reservationHours: 24 } });
    await prisma.user.create({ data: { email: TEST_EMAIL, name: "E2E Reventa", role: "OWNER", organizationId: org.id, passwordHash: await bcrypt.hash(TEST_PASSWORD, 12) } });
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("/login");
    await page.fill('input[type="email"]', TEST_EMAIL);
    await page.fill('input[type="password"]', TEST_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 40_000, waitUntil: "commit" });
    await ctx.storageState({ path: STATE });
    await ctx.close();
  });

  test.afterAll(async () => {
    await prisma.resaleProduct.deleteMany({ where: { organizationId: orgId } });
    await prisma.resaleSale.deleteMany({ where: { organizationId: orgId } });
    await prisma.task.deleteMany({ where: { organizationId: orgId } });
    await prisma.auditLog.deleteMany({ where: { organizationId: orgId } });
    await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
    await prisma.$disconnect();
  });

  test("alta, precio, venta y ganancia", async ({ page }) => {
    test.setTimeout(90_000);
    // Alta guiada: una pregunta por pantalla hasta dejarla lista para publicar.
    await page.goto("/portal/reventa?v=agregar");
    // Foto pesada como las del iPhone (varios MB): el celular la reduce antes de subirla (< 1 MB al servidor).
    const raw = Buffer.alloc(2600 * 2000 * 3);
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) >>> 24;
    const bigPhoto = await sharp(raw, { raw: { width: 2600, height: 2000, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
    expect(bigPhoto.length).toBeGreaterThan(1_500_000);
    const uploads: number[] = [];
    page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/api/resale/products/")) uploads.push(r.postDataBuffer()?.length ?? 0); });
    await page.locator('input[type="file"]').setInputFiles({ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: bigPhoto });
    await page.getByPlaceholder("Ej. Bolsa Coach Nolita 19").fill("Bolsa Nolita 19");
    await page.getByRole("button", { name: /Agregar marca o color/ }).click();
    await page.getByPlaceholder("Marca").fill("Coach");
    // Cierre: la descripción se escribe una vez aquí y aparece en la ficha y en el texto de Marketplace.
    await page.getByLabel("Descripción para tus clientes (opcional)").fill("Bolsa café con correa cruzada, nueva con etiqueta.");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Nuevo con etiqueta" }).click();
    await page.getByPlaceholder("$0").fill("1500");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText("¿Cuántas tienes?")).toBeVisible();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByPlaceholder("$149").fill("149");
    await page.getByRole("button", { name: "Guardar y seguir" }).click();
    await expect(page.getByText("¿Cuánto cuesta nuevo en tienda?")).toBeVisible();
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toBeLessThan(1_000_000);

    // Precio de nueva escrito → sugerencia: techo 90% de $3,200 = $2,880 → $2,849; piso = 1,500 + 149.
    await expect(page.getByText("¿Cuánto cuesta nuevo en tienda?")).toBeVisible();
    await page.getByPlaceholder("$0").fill("3200");
    await page.getByRole("button", { name: "Ver precio sugerido" }).click();
    await expect(page.getByText("Te conviene publicarlo en")).toBeVisible();
    await expect(page.getByText("$2,849").first()).toBeVisible();
    await expect(page.getByText("$1,649").first()).toBeVisible();
    await page.getByRole("button", { name: "Usar este precio" }).click();

    // Paso final: descripción lista para publicar, sin costo ni piso.
    await expect(page.getByText("¡Listo para publicar!")).toBeVisible();
    await expect(page.getByText(/Precio: \$2,849/)).toBeVisible();
    expect(await page.locator("text=1,649").count()).toBe(0);
    await page.getByRole("link", { name: "Ver producto" }).click();
    await page.waitForURL(/\/portal\/reventa\/producto\//);
    await expect(page.getByText("Precio aprobado", { exact: true })).toBeVisible();
    await expect(page.getByTestId("product-description").filter({ visible: true }).first()).toHaveText("Bolsa café con correa cruzada, nueva con etiqueta.");
    await expect(page.locator("#marketplace").filter({ visible: true }).first()).toContainText("Bolsa café con correa cruzada, nueva con etiqueta");
    await expect(page.locator('img[src^="/api/resale/photos/"]')).toHaveCount(1);
    // Agregar 2 fotos más a la vez desde la ficha (producto ya creado).
    await page.locator('input[type="file"]').setInputFiles([
      { name: "a.jpg", mimeType: "image/jpeg", buffer: bigPhoto },
      { name: "b.jpg", mimeType: "image/jpeg", buffer: bigPhoto },
    ]);
    await expect(page.getByText("2 foto(s) agregada(s)")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('img[src^="/api/resale/photos/"]')).toHaveCount(3);

    // La descripción del alta quedó guardada en el producto (sigue ahí al recargar).
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("marketplace-copy-preview").filter({ visible: true })).toContainText("Bolsa café con correa cruzada");

    // El texto de Marketplace no trae costo ni piso.
    const listing = await page.locator("#marketplace").filter({ visible: true }).first().innerText();
    expect(listing).toContain("$2,849");
    expect(listing).not.toContain("1,649");
    expect(listing).not.toContain("1,500");

    // «Generar descripción»: el botón dice «con IA» o «(plantilla)» según haya llave de IA. Breve, con producto y precio.
    await page.getByRole("button", { name: /^Generar descripción (con IA|\(plantilla\))$/ }).click();
    const desc = page.getByTestId("marketplace-copy-preview").filter({ visible: true });
    await expect(desc).toContainText("$2,849");
    expect(await desc.innerText()).not.toMatch(/1,649|1,500/);
    await expect(page.getByRole("button", { name: "Generar otra descripción" })).toBeVisible();
    // Una nueva no reemplaza la guardada hasta que ella confirme.
    await expect(page.getByRole("button", { name: "Usar esta (reemplaza)" })).toBeVisible();

    // Interesado: nombre primero, «Agregar interesado»; oferta debajo del piso → alerta → «Ya le contesté».
    await page.locator("#inq-name").fill("Ana Prueba");
    await page.locator("#inq-phone").fill("81 9999 0013");
    await page.getByRole("button", { name: "Agregar interesado" }).click();
    await expect(page.getByText("Interesado agregado")).toBeVisible();
    // Ronda 13: al salir el aviso, la tarjeta ya está en pantalla (sin recargar) y el formulario quedó vacío.
    await expect(page.locator("#interesados").filter({ visible: true }).first().getByText("Ana Prueba", { exact: true })).toBeVisible({ timeout: 1_500 });
    await expect(page.locator("#inq-name")).toHaveValue("");
    await expect(page.locator("#inq-phone")).toHaveValue("");
    // Alta repetida con el mismo teléfono (otro formato): reutiliza la misma tarjeta y lo dice.
    await page.locator("#inq-name").fill("Ana Prueba");
    await page.locator("#inq-phone").fill("8199990013");
    await page.getByRole("button", { name: "Agregar interesado" }).click();
    await expect(page.getByText("Ya estaba registrada: usamos su misma tarjeta.")).toBeVisible();
    expect(await prisma.resaleInquiry.count({ where: { organizationId: orgId } })).toBe(1);
    await expect(page.locator("#interesados").filter({ visible: true }).first().getByText("Ana Prueba", { exact: true })).toBeVisible();
    await page.getByPlaceholder("Me ofreció $…").fill("1000");
    await page.getByRole("button", { name: "¿Qué le digo?" }).click();
    // La respuesta se trae a la vista con «Copia esta respuesta» y un botón visible.
    await expect(page.getByText(/^(Elige una respuesta y cópiala|Copia esta respuesta)$/).filter({ visible: true }).first()).toBeInViewport();
    const copyReply = page.getByRole("button", { name: "Copiar respuesta" }).filter({ visible: true }).first();
    await expect(copyReply).toBeVisible();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await copyReply.click();
    await expect(page.getByRole("button", { name: "Copiado ✓" }).filter({ visible: true }).first()).toBeVisible();
    // Oferta debajo del piso: trae contraoferta lista para copiar y no se pierde al recargar.
    await expect(page.locator("#interesados").filter({ visible: true }).first().getByText(/Te la puedo dejar en \$/).filter({ visible: true }).first()).toBeVisible();
    // Ronda 8: cada respuesta dice qué hace; debajo del piso: Contraofertar (recomendada) o Rechazar, nunca Aceptar.
    await expect(page.getByTestId("reply-contraoferta").filter({ visible: true }).first()).toContainText("Contraofertar");
    // Ronda 10: solo una principal a la vista; «Rechazar» queda plegado en «Otra opción».
    await expect(page.getByTestId("other-replies").filter({ visible: true }).first()).toContainText("Otra opción: decirle que no");
    await expect(page.getByTestId("reply-aceptar")).toHaveCount(0);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#interesados").filter({ visible: true }).first().getByText(/Te la puedo dejar en \$/).filter({ visible: true }).first()).toBeVisible();
    expect(await page.locator("#interesados").filter({ visible: true }).first().innerText()).not.toMatch(/1,649|1,500/);
    await page.getByRole("button", { name: "Ya le contesté" }).click();
    await expect(page.getByRole("button", { name: "Ya le contesté" })).toHaveCount(0);

    // Apartar para esta persona: abre una confirmación (no aparta de un toque), avisa que su oferta está debajo
    // del piso y propone el precio publicado; con un precio debajo del piso no deja confirmar.
    await page.getByRole("button", { name: "Apartar para esta persona" }).filter({ visible: true }).first().click();
    await expect(page.getByText("Confirmar apartado", { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(/Ofreció \$1,000, que está debajo de lo que aceptas/).filter({ visible: true }).first()).toBeVisible();
    const agreed = page.getByLabel("Precio acordado").filter({ visible: true }).first();
    await expect(agreed).toHaveValue("2849");
    await agreed.fill("1000");
    await expect(page.getByRole("button", { name: "Confirmar apartado" }).filter({ visible: true }).first()).toBeDisabled();
    await expect(page.getByText(/Ese precio está debajo de lo menos que aceptas/).filter({ visible: true }).first()).toBeVisible();
    await agreed.fill("2849");
    await page.getByLabel("Anticipo (opcional)").filter({ visible: true }).first().fill("500");
    await page.getByRole("button", { name: "Confirmar apartado" }).filter({ visible: true }).first().click();
    await expect(page.getByText(/Apartado para/).filter({ visible: true }).first()).toBeVisible();
    expect(await prisma.resaleInquiry.count({ where: { organizationId: orgId } })).toBe(1);

    // Venta desde el apartado: «Ya vino y pagó» → precio acordado → «¿Ya tienes el dinero?» → «Guardar venta».
    await page.getByRole("button", { name: "Ya vino y pagó" }).filter({ visible: true }).first().click();
    await expect(page.getByText(/1 pieza/).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(/Anticipo \$500 · Resta por cobrar/).filter({ visible: true }).first()).toBeVisible();
    // El formulario se abre a la vista (antes quedaba abajo, fuera de pantalla).
    await expect(page.getByText("¿En cuánto se vendió?")).toBeInViewport();
    await expect(page.getByText("tianguis, bazar o en persona")).toBeVisible();
    // «Guardar venta» espera a que ella diga si ya tiene el dinero (no viene marcado).
    await expect(page.getByRole("button", { name: "Guardar venta" })).toBeDisabled();
    await page.getByRole("button", { name: "Sí, ya lo tengo" }).click();
    await page.getByRole("button", { name: "Guardar venta" }).click();
    await expect(page.getByText("Venta guardada")).toBeVisible();
    await expect(page.getByText("Ganaste $1,349")).toBeVisible();

    // Ronda 6 — deshacer la venta: el precio aprobado sigue ($2,849) y «Cambiar precio» parte de ese, no de la
    // sugerencia; un precio intermedio viejo fuera de rango no se arrastra.
    await page.getByRole("button", { name: "Deshacer venta" }).click();
    await page.getByRole("button", { name: "Sí, deshacer" }).click();
    await expect(page.getByText("Venta deshecha: la pieza regresó a tu inventario")).toBeVisible();
    const priceBox = page.locator("#precio").filter({ visible: true }).first();
    await expect(priceBox.getByText("Precio aprobado", { exact: true })).toBeVisible();
    await expect(priceBox.getByText("$2,849").first()).toBeVisible();
    await priceBox.getByRole("button", { name: "Cambiar precio" }).click();
    await expect(page.getByTestId("current-approved-price").filter({ visible: true }).first()).toContainText("$2,849");
    await priceBox.getByRole("button", { name: "Cambiar precio" }).click();
    await expect(priceBox.getByLabel("Precio para publicar")).toHaveValue("2849");
    await priceBox.getByLabel("Precio para publicar").fill("1700");
    await expect(priceBox.getByLabel("Precio intermedio para regateo (opcional)")).toHaveValue("");
    await priceBox.getByRole("button", { name: "Atrás" }).click();
    await page.getByTestId("unsaved-changes").getByRole("button", { name: "Salir sin guardar" }).click();
    await expect(priceBox.getByText("Precio aprobado", { exact: true })).toBeVisible();

    // Apartado genérico con nombre con espacios y acentos: se guarda tal cual (banner y base).
    await page.getByRole("button", { name: "Apartar", exact: true }).filter({ visible: true }).first().click();
    const holdName = page.getByLabel("Nombre", { exact: true }).filter({ visible: true }).first();
    await holdName.click();
    await page.keyboard.type("PRUEBA R6 Lucía Fernández");
    await expect(holdName).toHaveValue("PRUEBA R6 Lucía Fernández");
    await page.getByRole("button", { name: "Confirmar apartado" }).filter({ visible: true }).first().click();
    await expect(page.getByText("Apartado para PRUEBA R6 Lucía Fernández").filter({ visible: true }).first()).toBeVisible();
    expect((await prisma.resaleReservation.findFirstOrThrow({ where: { organizationId: orgId, status: "ACTIVO" } })).contactName).toBe("PRUEBA R6 Lucía Fernández");
    await page.getByRole("button", { name: "Ya vino y pagó" }).filter({ visible: true }).first().click();
    await page.getByRole("button", { name: "Sí, ya lo tengo" }).click();
    await page.getByRole("button", { name: "Guardar venta" }).click();
    await expect(page.getByText("Venta guardada")).toBeVisible();
    await expect(page.getByText("Ganaste $1,349")).toBeVisible();
    // Producto agotado: sin piezas y sin botones de pausar/merma/borrar.
    await page.reload();
    await page.waitForLoadState("networkidle");
    // Ronda 13: desglose claro contra el total original.
    await expect(page.getByTestId("piece-breakdown").filter({ visible: true }).first()).toHaveText("0 disponibles · 1 vendida de 1");
    await page.getByText("Corregir datos", { exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByText(/Producto vendido: este precio queda como historial/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Agregar interesado" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Borrar producto" })).toHaveCount(0);
    // Barra inferior también en la ficha.
    await expect(page.getByRole("link", { name: "Interesados" })).toBeVisible();

    // Búsqueda de productos.
    await page.goto("/portal/reventa?v=productos");
    const search = page.getByPlaceholder("Buscar: nombre, marca, clave o quién preguntó");
    await search.fill("nolita");
    await page.getByRole("button", { name: "Buscar" }).click();
    await expect(page.getByText("Bolsa Nolita 19").first()).toBeVisible();
    // La miniatura de la lista muestra la foto (no el recuadro vacío).
    const thumb = page.locator('img[src*="/api/resale/photos/"]').first();
    await expect(thumb).toBeVisible();
    expect(await thumb.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    // Ronda 13: búsqueda natural por palabras en cualquier orden, sin acentos, y por quien preguntó.
    for (const q of ["19 bolsa", "BOLSA   nolita", "ana prueba"]) {
      await page.goto(`/portal/reventa?v=productos&q=${encodeURIComponent(q)}`);
      await expect(page.getByText("Bolsa Nolita 19").filter({ visible: true }).first()).toBeVisible();
    }
    await page.goto(`/portal/reventa?v=productos&q=${encodeURIComponent("19 cartera")}`);
    await expect(page.getByText("Bolsa Nolita 19").filter({ visible: true })).toHaveCount(0);

    // Ronda 10: la miniatura de Ventas es la foto real (no el recuadro).
    await page.goto("/portal/reventa?v=ventas");
    const saleThumb = page.locator('img[src*="/api/resale/photos/"]').filter({ visible: true }).first();
    await expect(saleThumb).toBeVisible();
    await expect.poll(() => saleThumb.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

    await page.goto("/portal/reventa");
    await expect(page.getByTestId("sales-profit")).toHaveText("$1,349");
    await page.screenshot({ path: "test-results/resale-home.png", fullPage: true });

    // Pestaña «Cómo usar».
    await page.getByRole("link", { name: "Cómo usar" }).click();
    await expect(page.getByRole("heading", { name: "Cómo usar Reventa" })).toBeVisible();
    await expect(page.getByText("4. Publicar en Marketplace")).toBeVisible();
  });

  test("ronda 8: oferta de $2,700, piso al editar y «Ya me lo compró» ligado a la compradora", async ({ page }) => {
    const p = await prisma.resaleProduct.create({ data: { organizationId: orgId, sku: "RV-E2E8", title: "Bolsa Coach R8", brand: "Coach", condition: "NUEVO_CON_ETIQUETA", quantityOnHand: 1, unitCost: 1800, minProfitMxn: 700, status: "DISPONIBLE" } });
    await prisma.resaleApprovedPrice.create({ data: { organizationId: orgId, productId: p.id, listPrice: 3200, floorPrice: 2500, negotiationSteps: ["2850"], isManual: true } });
    const maria = await prisma.resaleInquiry.create({ data: { organizationId: orgId, productId: p.id, contactName: "María R8", status: "INTERESADO" } });
    await prisma.resaleInquiry.create({ data: { organizationId: orgId, productId: p.id, contactName: "Ana R8", status: "INTERESADO" } });
    await page.goto(`/portal/reventa/producto/${p.id}`);
    // Oferta $2,700 (arriba del piso): Aceptar recomendada y Contraofertar; ningún rechazo.
    const card = page.locator("#interesados").filter({ visible: true }).first().locator("div.rounded-2xl.bg-slate-50").filter({ hasText: "María R8" }).first();
    await card.getByPlaceholder("Me ofreció $…").fill("2700");
    await card.getByRole("button", { name: "¿Qué le digo?" }).click();
    await expect(card.getByTestId("reply-aceptar")).toContainText("Aceptar · te conviene");
    await expect(card.getByTestId("accept-profit")).toContainText("Si aceptas, ganas $900");
    await expect(card.getByTestId("reply-aceptar")).toBeVisible();
    await expect(card.getByTestId("reply-contraoferta")).toBeHidden();
    // Ronda 13: antes de apartar, lenguaje condicional (no promete).
    await expect(card.getByTestId("reply-aceptar")).toContainText("Te la puedo dejar en $2,700. Si te interesa, dime cuándo puedes pasar");
    await expect(card.getByTestId("reply-aceptar")).not.toContainText("es para ti");
    await expect(card.getByTestId("reply-contraoferta")).toContainText("$2,850");
    await expect(card.getByText(/no me es posible/)).toHaveCount(0);
    // Corregir datos: ganancia mínima 700 → 900, el piso se ve en vivo y se recalcula al guardar.
    await page.getByText("Corregir datos", { exact: true }).filter({ visible: true }).first().click();
    await page.getByLabel("Ganancia mínima de esta pieza").filter({ visible: true }).first().fill("900");
    await expect(page.getByTestId("auto-floor-preview").filter({ visible: true }).first()).toContainText("Al guardar, el mínimo que aceptas pasa de $2,500 a $2,700");
    await page.getByRole("button", { name: "Guardar cambios" }).filter({ visible: true }).first().click();
    await expect(page.getByText(/El mínimo que aceptas pasó de \$2,500 a \$2,700/)).toBeVisible();
    await expect(page.locator("#precio").filter({ visible: true }).first().getByText("$2,700").first()).toBeVisible();
    // «Ya me lo compró» en la tarjeta de María: venta con ella elegida, su oferta precargada y aviso de Ana.
    await card.getByRole("button", { name: "Ya me lo compró" }).click();
    const sell = page.locator("#vender").filter({ visible: true }).first();
    await expect(sell.getByTestId("who-bought")).toBeVisible();
    await expect(sell.locator('input[inputmode="decimal"]').first()).toHaveValue("2700");
    await expect(sell.getByTestId("will-close")).toContainText("Ana R8");
    await expect(sell.getByTestId("will-close")).not.toContainText("María R8");
    await sell.getByRole("button", { name: "Efectivo" }).click();
    await sell.getByRole("button", { name: "Sí, ya lo tengo" }).click();
    await sell.getByRole("button", { name: "Guardar venta" }).click();
    await expect(page.getByText("Ganaste $900")).toBeVisible();
    const sale = await prisma.resaleSale.findFirstOrThrow({ where: { organizationId: orgId, items: { some: { productId: p.id } } } });
    expect(sale.inquiryId).toBe(maria.id);
    expect((await prisma.resaleInquiry.findUniqueOrThrow({ where: { id: maria.id } })).status).toBe("VENDIDO");
    // Cierre: sin recargar, al navegar con la barra de abajo, Ventas e Inicio ya muestran la venta nueva.
    await page.locator(`a[href="/portal/reventa?v=ventas"]`).filter({ visible: true }).first().click();
    await expect(page.getByText("Bolsa Coach R8").filter({ visible: true }).first()).toBeVisible();
    // (En desarrollo, el indicador de Next.js tapa la esquina; se toca el enlace directo.)
    await page.locator(`a[href="/portal/reventa?v=inicio"]`).filter({ visible: true }).first().evaluate((el: HTMLElement) => el.click());
    await expect(page.getByTestId("sales-profit")).toHaveText("$2,249");
  });

  test("ronda 14: oferta arriba del precio, dañada con deshacer y Marketplace con confirmación", async ({ page }) => {
    const p = await prisma.resaleProduct.create({ data: { organizationId: orgId, sku: "RV-E2E13", title: "Bolsa Kate R13", brand: "Kate Spade", condition: "NUEVO_CON_ETIQUETA", quantityOnHand: 3, unitCost: 700, minProfitMxn: 300, status: "DISPONIBLE" } });
    await prisma.resaleApprovedPrice.create({ data: { organizationId: orgId, productId: p.id, listPrice: 1250, floorPrice: 1000, negotiationSteps: [], isManual: true } });
    await prisma.resaleInquiry.create({ data: { organizationId: orgId, productId: p.id, contactName: "Rosa R13", status: "INTERESADO" } });
    await prisma.resaleChannelListing.create({ data: { organizationId: orgId, productId: p.id, channel: "FACEBOOK_MARKETPLACE", status: "ACTIVA", publishedPrice: 1250, needsManualUpdate: true } });
    await page.goto(`/portal/reventa/producto/${p.id}`);
    await expect(page.getByTestId("piece-breakdown").filter({ visible: true }).first()).toHaveText("3 disponibles de 3");

    // La oferta supera el publicado; se puede usar cualquiera de los dos importes.
    const card = page.locator("#interesados").filter({ visible: true }).first().locator("div.rounded-2xl.bg-slate-50").filter({ hasText: "Rosa R13" }).first();
    await card.getByPlaceholder("Me ofreció $…").fill("1400");
    const choice = card.getByTestId("above-list-offer");
    await expect(choice).toContainText("Te ofreció más que tu precio");
    await choice.getByRole("button", { name: "Publicado $1,250" }).click();
    await expect(card.getByTestId("accept-profit")).toContainText("ganas $550");
    await choice.getByRole("button", { name: "Aceptar $1,400" }).click();
    await card.getByRole("button", { name: "¿Qué le digo?" }).click();
    await expect(card.getByTestId("reply-aceptar")).toContainText("Gracias por tu oferta de $1,400. Sí, acepto ese monto.");
    await expect(card.getByTestId("accept-profit")).toContainText("ganas $700");

    // Se dañó 1: el desglose cambia al salir el aviso (sin recargar) y se puede deshacer.
    await page.getByText("Más acciones", { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole("button", { name: "Se dañó / perdió 1" }).filter({ visible: true }).first().click();
    await page.locator("#shrink-why").fill("se rompió el cierre");
    await page.getByRole("button", { name: "Descontar 1 pieza" }).click();
    await expect(page.getByText("Listo: se descontó 1 pieza")).toBeVisible();
    await expect(page.getByTestId("piece-breakdown").filter({ visible: true }).first()).toHaveText("2 disponibles · 1 dañada o perdida de 3", { timeout: 1_500 });
    const undo = page.getByTestId("undo-shrink").filter({ visible: true }).first();
    await undo.getByRole("button", { name: "¿Fue un error? Deshacer la última" }).click();
    await undo.getByRole("button", { name: "Sí, deshacer" }).click();
    await expect(page.getByText("Listo: la pieza regresó a tu inventario")).toBeVisible();
    await expect(page.getByTestId("piece-breakdown").filter({ visible: true }).first()).toHaveText("3 disponibles de 3", { timeout: 1_500 });
    await expect(page.getByTestId("undo-shrink")).toHaveCount(0);
    expect(await prisma.auditLog.count({ where: { organizationId: orgId, action: "resale.product.shrinkage_undo" } })).toBe(1);

    // Marketplace: «Ya la marqué vendida» existe y pide confirmar antes de quitar el pendiente.
    await page.getByRole("button", { name: "Ya la marqué vendida" }).filter({ visible: true }).first().click();
    const confirm = page.getByTestId("confirm-marked-sold").filter({ visible: true }).first();
    await expect(confirm).toContainText("¿Ya aparece como vendida en Facebook?");
    await confirm.getByRole("button", { name: "Todavía no" }).click();
    await expect(page.getByTestId("confirm-marked-sold")).toHaveCount(0);
    expect((await prisma.resaleChannelListing.findFirstOrThrow({ where: { productId: p.id } })).status).toBe("ACTIVA");
  });

  test("ronda 14: precio acordado en apartado y venta, devolución inmediata y contacto elegido", async ({ page }) => {
    const product = await prisma.resaleProduct.create({ data: { organizationId: orgId, sku: "RV-E2E14", title: "Bolsa R14", quantityOnHand: 2, identificationConfirmed: true, unitCost: 860, minProfitMxn: 275, status: "DISPONIBLE" } });
    await prisma.resaleApprovedPrice.create({ data: { organizationId: orgId, productId: product.id, listPrice: 1420, floorPrice: 1135, negotiationSteps: [], isManual: true } });
    await prisma.organizationModule.create({ data: { organizationId: orgId, module: "CRM", status: "ACTIVE", source: "ADMIN_GRANTED" } });
    await prisma.lead.create({ data: { organizationId: orgId, name: "Ana R13", phone: "+52 81 2222 3314", phoneKey: "8122223314", source: "reventa" } });
    await page.goto(`/portal/reventa/producto/${product.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByText("Corregir datos", { exact: true }).click();
    const title = page.getByLabel("Qué es", { exact: true });
    await expect(title).toBeVisible();
    await title.fill("");
    await title.pressSequentially("Bolsa R14 color café");
    await expect(title).toHaveValue("Bolsa R14 color café");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText("Bolsa R14 color café", { exact: true }).first()).toBeVisible();

    const inquiries = page.locator("#interesados").filter({ visible: true });
    await inquiries.getByLabel("Nombre de quien preguntó").pressSequentially("Ana María R14");
    await inquiries.getByLabel("Teléfono (opcional)").fill("(81) 2222-3314");
    await inquiries.getByRole("button", { name: "Agregar interesado" }).click();
    await expect(inquiries.getByRole("status")).toHaveText("Este teléfono ya es de Ana R13");
    await inquiries.getByRole("button", { name: "Actualizar nombre a Ana María R14" }).click();
    await expect(inquiries.getByRole("link", { name: "Ver contacto" })).toBeVisible();
    await expect(inquiries.getByText("Ana María R14", { exact: true })).toBeVisible();
    await expect(inquiries.getByRole("link", { name: "81 2222 3314" })).toBeVisible();

    await inquiries.getByRole("link", { name: "Ver contacto" }).click();
    await expect(page.getByRole("heading", { name: "Ana María R14" })).toBeVisible({ timeout: 55_000 });
    await page.getByRole("button", { name: "Editar nombre" }).click();
    const crmName = page.getByLabel("Nombre del contacto");
    await crmName.fill("");
    await crmName.pressSequentially("Ana María López R14");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Ana María López R14" })).toBeVisible();
    await page.getByRole("tab", { name: /Actividad/ }).click();
    const note = page.getByPlaceholder("Escribe una nota...");
    await note.focus();
    await page.keyboard.insertText("Entrega en  punto medio");
    await page.getByRole("button", { name: "Agregar nota" }).click();
    await expect(page.getByText("Entrega en punto medio", { exact: true })).toBeVisible();

    await page.goto(`/portal/reventa/producto/${product.id}`);
    await page.waitForLoadState("networkidle");
    await expect(inquiries.getByText("Ana María López R14", { exact: true })).toBeVisible();
    const marketplace = page.locator("#marketplace").filter({ visible: true });
    await marketplace.getByRole("button", { name: "Editar texto" }).click();
    const listingDescription = marketplace.getByLabel("Descripción");
    await listingDescription.fill("");
    await listingDescription.pressSequentially("Bolsa café con correa larga");
    await marketplace.getByRole("button", { name: "Guardar texto" }).click();
    await expect(marketplace.getByTestId("marketplace-copy-preview")).toContainText("Bolsa café con correa larga");

    await inquiries.getByPlaceholder("Me ofreció $…").fill("1500");
    await inquiries.getByRole("button", { name: "¿Qué le digo?" }).click();
    await expect(inquiries.getByTestId("reply-aceptar")).toContainText("Gracias por tu oferta de $1,500. Sí, acepto ese monto.");
    await expect(inquiries.getByTestId("accept-profit")).toContainText("$640");
    await inquiries.getByRole("button", { name: "Apartar para esta persona" }).click();
    const price = inquiries.getByLabel("Precio acordado");
    await expect(price).toHaveValue("1500");
    await price.fill("1490");
    await expect(inquiries.getByText("Ganarías $630", { exact: true })).toBeVisible();
    await price.fill("1500");
    await expect(inquiries.getByText(/debajo de lo que aceptas/)).toHaveCount(0);
    await inquiries.getByRole("button", { name: "Confirmar apartado" }).click();
    await expect(inquiries.getByText(/Sí, te la aparto en \$1,500/)).toBeVisible();

    const sell = page.locator("#vender").filter({ visible: true });
    await sell.getByRole("button", { name: "Ya vino y pagó" }).click();
    await expect(sell.locator('input[inputmode="decimal"]')).toHaveValue("1500");
    await sell.getByRole("button", { name: "Efectivo" }).click();
    await sell.getByRole("button", { name: "Sí, ya lo tengo" }).click();
    await sell.getByRole("button", { name: "Guardar venta" }).click();
    await expect(page.getByText("Ganaste $640", { exact: true })).toBeVisible();
    await expect(sell.getByText(/márcalo vendido/i)).toHaveCount(0);

    await page.locator('a[href="/portal/reventa?v=ventas"]').click();
    const salesTotals = page.getByTestId("sales-totals");
    await expect(salesTotals).toBeVisible();
    const before = Number((await salesTotals.innerText()).replace(/[^0-9.]/g, ""));
    const row = page.getByText("Bolsa R14 color café", { exact: true }).locator("../../..");
    await expect(row).toContainText("Ana María López R14");
    await row.getByRole("button", { name: "Deshacer venta" }).click();
    await row.getByRole("button", { name: "El cliente lo devolvió" }).click();
    await row.getByRole("button", { name: "Sí, deshacer" }).click();
    await expect(page.getByText("Venta deshecha; la pieza regresó al inventario", { exact: true })).toBeVisible();
    expect(Number((await salesTotals.innerText()).replace(/[^0-9.]/g, ""))).toBe(before - 1500);

    await page.goto(`/portal/reventa/producto/${product.id}`);
    await page.waitForLoadState("networkidle");
    const prices = page.locator("#precio").filter({ visible: true });
    await prices.getByRole("button", { name: "Cambiar precio", exact: true }).click();
    await prices.getByLabel("Mínimo que aceptas (solo tú lo ves)").fill("700");
    await prices.getByRole("checkbox", { name: /Sí, lo bajo/ }).check();
    await prices.getByRole("checkbox", { name: /precio no está verificado/ }).check();
    await prices.getByRole("button", { name: "Quiero venderla rápido" }).click();
    await prices.getByRole("button", { name: "Aprobar precio" }).click();
    await expect(page.getByText("Listo, precio guardado", { exact: true })).toBeVisible();
    await page.getByText("Corregir datos", { exact: true }).click();
    await expect(page.getByTestId("auto-floor-preview")).toContainText("$700");
    await expect(page.getByTestId("auto-floor-preview")).toContainText("$-160");
    await prices.getByText("Historial de precio y ganancia", { exact: true }).click();
    await expect(prices.getByTestId("price-history")).toContainText("Quiero venderla rápido");
    await expect(prices.getByTestId("price-history")).toContainText("$700");

    await page.locator('a[href="/portal/reventa?v=productos"]').first().click();
    await page.getByRole("searchbox", { name: "Buscar producto" }).or(page.getByRole("textbox", { name: "Buscar producto" })).fill("café r14");
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(page.getByRole("link", { name: /Bolsa R14 color café/ })).toContainText("2 disponibles de 2");
  });

  test("ronda 11: duplicado al guardar no crea nada y los espacios raros se guardan como espacio", async ({ page }) => {
    const title = "Bolsa PRUEBA R12 café";
    await page.goto("/portal/reventa?v=agregar");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Sin foto por ahora" }).click();
    await page.getByPlaceholder("Ej. Bolsa Coach Nolita 19").fill(title);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Nuevo con etiqueta" }).click();
    // Mientras ella sigue, el mismo producto se da de alta en otro lado: al guardar el servidor lo detecta.
    const other = await prisma.resaleProduct.create({ data: { organizationId: orgId, sku: "RV-E2E12", title, quantityOnHand: 1, unitCost: 620, status: "DISPONIBLE" } });
    await prisma.resaleApprovedPrice.create({ data: { organizationId: orgId, productId: other.id, listPrice: 1050, floorPrice: 800, isManual: true } });
    await page.getByPlaceholder("$0").fill("620");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByPlaceholder("$149").fill("180");
    await page.getByRole("button", { name: "Guardar y seguir" }).click();
    await expect(page.getByTestId("save-duplicate")).toContainText("Ya tienes un producto parecido");
    await expect(page.getByTestId("save-duplicate")).toContainText("RV-E2E12");
    expect(await prisma.resaleProduct.count({ where: { organizationId: orgId, title } })).toBe(1);
    await expect(page.getByTestId("save-duplicate")).toContainText("Precio $1,050 · mínimo $800");
    await expect(page.getByTestId("save-duplicate")).toContainText("Disponible · 1 pieza");
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
    // Cancelar no crea ID ni pierde el alta: sigue en el mismo paso con lo capturado.
    await expect(page.getByTestId("save-duplicate")).toHaveCount(0);
    await expect(page.getByPlaceholder("$149")).toHaveValue("180");
    expect(await prisma.resaleProduct.count({ where: { organizationId: orgId, title } })).toBe(1);
    // Recargar a mitad del alta no la pierde: ofrece continuar donde iba, con lo capturado.
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("draft-resume")).toContainText(title);
    await page.getByTestId("draft-resume").getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByPlaceholder("$149")).toHaveValue("180");
    expect(await prisma.resaleProduct.count({ where: { organizationId: orgId, title } })).toBe(1);

    // Interesada escrita con un espacio de ancho cero (como meten algunos teclados o herramientas): se ve y guarda bien.
    await page.goto(`/portal/reventa/producto/${other.id}`);
    const nameInput = page.locator("#inq-name").filter({ visible: true }).first();
    await nameInput.click();
    await page.keyboard.insertText("Ana\u200BMaría\u00A0PRUEBA R12");
    await page.getByRole("button", { name: "Agregar interesado" }).filter({ visible: true }).first().click();
    await expect(page.getByText("Interesado agregado")).toBeVisible();
    await expect(page.locator("#interesados").filter({ visible: true }).first().getByText("Ana María PRUEBA R12", { exact: true })).toBeVisible();
    expect((await prisma.resaleInquiry.findFirstOrThrow({ where: { productId: other.id } })).contactName).toBe("Ana María PRUEBA R12");
  });

  test("ronda 15: descripción, piso manual, resultado y vencimiento en móvil", async ({ page, context }, info) => {
    const item = await prisma.resaleProduct.create({ data: {
      organizationId: orgId, sku: "RV-E2E15", title: "Bolsa café R15", description: "Texto viejo con correa corta.",
      listingDescription: "Copia anterior. Precio: $1,200.", quantityOnHand: 3, unitCost: 900, minProfitMxn: 150, identificationConfirmed: true, status: "DISPONIBLE",
    } });
    await prisma.resaleApprovedPrice.create({ data: { organizationId: orgId, productId: item.id, listPrice: 1420, floorPrice: 1050, negotiationSteps: [], isManual: true } });
    const route = `/portal/reventa/producto/${item.id}`;
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(route);
    await page.waitForLoadState("networkidle");

    async function openProductEditor() {
      const summary = page.locator("summary").filter({ hasText: /^Corregir datos$/ });
      const details = summary.locator("..");
      await expect(async () => {
        if (await details.getAttribute("open") === null) {
          await summary.scrollIntoViewIfNeeded();
          await summary.click();
        }
        await expect(details).toHaveAttribute("open", "", { timeout: 1000 });
      }).toPass({ timeout: 12_000 });
    }

    const marketplace = page.locator("#marketplace").filter({ visible: true });
    const preview = marketplace.getByTestId("marketplace-copy-preview");
    const description = "Bolsa café con correa de 120 cm.\n\nEntrega en punto medio.";
    await openProductEditor();
    await page.getByLabel("Descripción", { exact: true }).fill(description);
    await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
    const saved = page.getByText("Guardado", { exact: true });
    await expect(saved).toBeVisible();
    await expect(preview).toContainText("Entrega en punto medio.");
    const banner = page.getByText("Ambiente de prueba · los cambios aquí no afectan a producción", { exact: true });
    // La franja solo existe cuando el servidor corre como TEST (REYMEN_ENV=test); en CI no aparece.
    if (await banner.count()) {
      const [toastBox, bannerBox] = await Promise.all([saved.boundingBox(), banner.boundingBox()]);
      expect(toastBox!.y + toastBox!.height).toBeLessThan(bannerBox!.y);
    }
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(preview).toHaveText(`${description}\nPrecio: $1,420\nPregunta por disponibilidad.`);
    await marketplace.getByRole("button", { name: "Copiar texto", exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await preview.textContent());
    await expect(preview).not.toContainText(/anterior|viejo|1,200|900|1,050/);
    await preview.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("01-marketplace-390px.png"), scale: "css" });

    const price = page.locator("#precio").filter({ visible: true });
    await price.getByRole("button", { name: "Cambiar precio", exact: true }).click();
    await price.getByLabel("Mínimo que aceptas (solo tú lo ves)").fill("1100");
    await price.getByRole("checkbox", { name: /precio no está verificado/ }).check();
    await price.getByRole("button", { name: "Aprobar precio" }).click();
    await expect(page.getByText("Listo, precio guardado", { exact: true })).toBeVisible();
    await openProductEditor();
    await expect(page.getByText("Mínimo puesto a mano", { exact: true })).toBeVisible();
    await expect(page.getByTestId("manual-floor-profit")).toHaveText("$200");
    await expect(page.getByTestId("auto-floor-preview")).toContainText("$1,100");
    await expect(page.getByLabel("Ganancia mínima de esta pieza")).toHaveCount(0);
    await page.getByTestId("manual-floor-profit").scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("02-piso-390px.png"), scale: "css" });

    const totals = async () => {
      const fields = ["sales-profit", "shrink-loss", "net-profit"];
      await expect(page.getByTestId(fields[0]).filter({ visible: true })).toBeVisible();
      return Promise.all(fields.map(async (field) => Number((await page.getByTestId(field).filter({ visible: true }).innerText()).replace("−", "-").replace(/[^0-9.-]/g, ""))));
    };
    const views = ["inicio", "ventas", "reportes"];
    const before = [];
    for (const view of views) {
      await page.goto(`/portal/reventa?v=${view}`);
      before.push(await totals());
    }
    await prisma.resaleSale.createMany({ data: [
      { organizationId: orgId, folio: "E2E15-A", idempotencyKey: "e2e15-sale-a", status: "CONFIRMADA", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", subtotal: 1420, total: 1420, costTotal: 900, grossProfit: 520 },
      { organizationId: orgId, folio: "E2E15-B", idempotencyKey: "e2e15-sale-b", status: "CANCELADA", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", subtotal: 1300, total: 1300, costTotal: 900, grossProfit: 400, cancelledAt: new Date(), cancelReason: "Devolución" },
    ] });
    const damaged = await prisma.resaleProduct.create({ data: { organizationId: orgId, sku: "RV-E2E15-D", title: "Pieza dañada R15", unitCost: 300, extraCosts: 50, quantityOnHand: 1, status: "PRECIO_PENDIENTE" } });
    await page.goto(`/portal/reventa/producto/${damaged.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByText("Más acciones", { exact: true }).click();
    await page.getByRole("button", { name: "Se dañó / perdió 1" }).click();
    await page.locator("#shrink-why").fill("Se rompió");
    await page.getByRole("button", { name: "Descontar 1 pieza" }).click();
    await expect(page.getByText("Listo: se descontó 1 pieza")).toBeVisible();
    for (const [i, view] of views.entries()) {
      await page.goto(`/portal/reventa?v=${view}`);
      expect(await totals()).toEqual(before[i].map((value, index) => value + [520, 350, 170][index]));
      await page.screenshot({ path: info.outputPath(`03-totales-${view}-390px.png`), scale: "css" });
    }

    await page.goto(route);
    await page.waitForLoadState("networkidle");
    const sell = page.locator("#vender").filter({ visible: true });
    // El botón «Solo prueba» solo existe cuando el servidor corre como TEST (REYMEN_ENV=test); en CI no aparece.
    const simulateButton = sell.getByRole("button", { name: /simular que se venció ya/ });
    let expiredHolds = 1;
    await sell.getByRole("button", { name: "Apartar", exact: true }).click();
    await sell.getByRole("button", { name: "Confirmar apartado" }).click();
    await expect(page.getByTestId("piece-breakdown").filter({ visible: true })).toContainText("1 apartada");
    if (await simulateButton.count()) {
      expiredHolds = 2;
      await simulateButton.click();
      await expect(page.getByText("Apartado vencido (simulado)", { exact: true })).toBeVisible();
      await expect(page.getByTestId("piece-breakdown").filter({ visible: true })).toHaveText("3 disponibles de 3");
      await page.getByTestId("piece-breakdown").filter({ visible: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("04-apartado-vencido-390px.png"), scale: "css" });
    }
    if (expiredHolds === 2) {
      await sell.getByRole("button", { name: "Apartar", exact: true }).click();
      await sell.getByRole("button", { name: "Confirmar apartado" }).click();
      await expect(page.getByTestId("piece-breakdown").filter({ visible: true })).toContainText("1 apartada");
    }
    const expiresAt = new Date(Date.now() + 500);
    await prisma.resaleReservation.updateMany({ where: { productId: item.id, status: "ACTIVO" }, data: { expiresAt } });
    await expect.poll(() => Date.now()).toBeGreaterThan(expiresAt.getTime());
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("piece-breakdown").filter({ visible: true })).toHaveText("3 disponibles de 3");
    expect(await prisma.resaleReservation.count({ where: { productId: item.id, status: "VENCIDO" } })).toBe(expiredHolds);
    await page.getByTestId("piece-breakdown").filter({ visible: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("04-apartado-vencido-por-fecha-390px.png"), scale: "css" });
  });

  test("ronda 17: cambios pendientes y respuestas vigentes", async ({ page }, info) => {
    test.setTimeout(90_000);
    const item = await prisma.resaleProduct.create({ data: { organizationId: orgId, sku: "R17-M", title: "Bolsa R17 móvil", description: "Descripción original", unitCost: 900, minProfitMxn: 150, quantityOnHand: 3, status: "DISPONIBLE", identificationConfirmed: true } });
    await prisma.resaleApprovedPrice.create({ data: { organizationId: orgId, productId: item.id, listPrice: 1420, floorPrice: 1050, negotiationSteps: [], isManual: true } });
    await prisma.resaleInquiry.create({ data: { organizationId: orgId, productId: item.id, contactName: "Ana R17" } });
    const route = `/portal/reventa/producto/${item.id}`;
    await page.goto(route); await page.waitForLoadState("networkidle");
    const details = page.locator("details").filter({ has: page.locator("summary").filter({ hasText: /^Corregir datos$/ }) }).filter({ visible: true });
    const open = async () => {
      await expect(async () => {
        if (await details.getAttribute("open") === null) await details.locator("summary").click();
        await expect(details).toHaveAttribute("open", "", { timeout: 800 });
      }).toPass({ timeout: 10_000 });
    };
    await open();
    await details.getByLabel("Descripción", { exact: true }).fill("Edición pendiente R17");
    await details.locator("summary").click();
    const dialog = page.getByTestId("unsaved-changes");
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: info.outputPath("01-salida-con-cambios-movil.png"), scale: "css" });
    await dialog.getByRole("button", { name: "Seguir editando" }).click();
    await expect(details.getByLabel("Descripción", { exact: true })).toHaveValue("Edición pendiente R17");
    await page.getByRole("link", { name: "Ventas", exact: true }).filter({ visible: true }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
    await page.waitForURL(/v=ventas/);
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: item.id } })).description).toBe("Edición pendiente R17");
    await page.goto(route); await page.waitForLoadState("networkidle");
    await open();
    await details.getByLabel("Piezas que tienes").fill("-1");
    await details.locator("summary").click();
    await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByText("Revisa los datos", { exact: true })).toBeVisible();
    await expect(details.getByLabel("Piezas que tienes")).toHaveValue("-1");
    await details.locator("summary").click();
    await dialog.getByRole("button", { name: "Salir sin guardar" }).click();
    await expect(details).not.toHaveAttribute("open", "");

    const price = page.locator("#precio").filter({ visible: true });
    await price.getByRole("button", { name: "Cambiar precio", exact: true }).click();
    await price.getByLabel("Mínimo que aceptas (solo tú lo ves)").fill("1100");
    await price.getByRole("button", { name: "Atrás", exact: true }).click();
    await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByText(/Revisa el precio, el mínimo que aceptas y las confirmaciones/)).toBeVisible();
    await price.getByRole("checkbox", { name: /precio no está verificado/ }).check();
    await price.getByRole("button", { name: "Atrás", exact: true }).click();
    await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(price.getByText(/Mínimo puesto a mano/)).toBeVisible();

    const inquiries = page.locator("#interesados").filter({ visible: true });
    await inquiries.getByPlaceholder("Me ofreció $…").fill("1500");
    await inquiries.getByRole("button", { name: "¿Qué le digo?" }).click();
    await expect(inquiries.getByTestId("reply-aceptar")).toContainText("$1,500");
    await inquiries.getByPlaceholder("Me ofreció $…").fill("1600");
    await expect(inquiries.getByRole("button", { name: "Copiar respuesta" })).toHaveCount(0);
    await expect(inquiries.getByTestId("reply-stale")).toBeVisible();
    await page.screenshot({ path: info.outputPath("02-respuesta-invalidada-movil.png"), scale: "css" });
    await inquiries.getByRole("button", { name: "¿Qué le digo?" }).click();
    await expect(inquiries.getByTestId("reply-aceptar")).toContainText("$1,600");
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await inquiries.getByRole("button", { name: "Copiar respuesta" }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("$1,600");
    await price.getByRole("button", { name: "Cambiar precio", exact: true }).click();
    await price.getByLabel("Mínimo que aceptas (solo tú lo ves)").fill("1200");
    await expect(inquiries.getByRole("button", { name: "Copiar respuesta" })).toHaveCount(0);
    await price.getByRole("checkbox", { name: /precio no está verificado/ }).check();
    await price.getByRole("button", { name: "Aprobar precio" }).click();
    await expect(price.getByText("$1,200", { exact: true }).first()).toBeVisible();
    await expect(inquiries.getByRole("button", { name: "Copiar respuesta" })).toHaveCount(0);
    await open();
    await details.getByLabel("Gastos extra por pieza").fill("2000");
    await expect(details.getByText(/Los gastos extra son mayores/)).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Seguir editando" }).click();
    await expect(details.getByLabel("Gastos extra por pieza")).toHaveValue("2000");
    page.once("dialog", (native) => native.dismiss());
    await page.reload({ timeout: 1500 }).catch(() => {});
    await expect(details.getByLabel("Gastos extra por pieza")).toHaveValue("2000");
  });

  test("ronda 17: dos pestañas desktop protegen descripción, dinero y stock", async ({ browser }, info) => {
    test.setTimeout(90_000);
    const ctx = await browser.newContext({ storageState: STATE, viewport: { width: 1440, height: 1000 } });
    // Playwright ya graba el primer reintento (on-first-retry).
    const manualTrace = info.retry !== 1;
    if (manualTrace) await ctx.tracing.start({ screenshots: true, snapshots: true });
    const a = await ctx.newPage();
    const b = await ctx.newPage();
    const item = await prisma.resaleProduct.create({ data: { organizationId: orgId, sku: "R17-D", title: "Bolsa R17 desktop", description: "Original", unitCost: 900, minProfitMxn: 150, quantityOnHand: 4, status: "DISPONIBLE", identificationConfirmed: true } });
    await prisma.resaleApprovedPrice.create({ data: { organizationId: orgId, productId: item.id, listPrice: 1420, floorPrice: 1050, negotiationSteps: [], isManual: true } });
    const route = `/portal/reventa/producto/${item.id}`;
    const edit = (p: typeof a) => p.locator("details").filter({ has: p.locator("summary").filter({ hasText: /^Corregir datos$/ }) }).filter({ visible: true });
    async function loadBoth() {
      await Promise.all([a.goto(route), b.goto(route)]);
      await Promise.all([a.waitForLoadState("networkidle"), b.waitForLoadState("networkidle")]);
      await Promise.all([edit(a).locator("summary").click(), edit(b).locator("summary").click()]);
    }
    await loadBoth();
    await edit(a).getByLabel("Descripción", { exact: true }).fill("Guardado por pestaña A");
    await edit(b).getByLabel("Descripción", { exact: true }).fill("Borrador en pestaña B");
    await edit(a).getByRole("button", { name: "Guardar cambios" }).click();
    await expect(a.getByTestId("product-description").filter({ visible: true })).toHaveText("Guardado por pestaña A");
    await edit(b).getByRole("button", { name: "Guardar cambios" }).click();
    const conflict = b.getByTestId("resale-conflict");
    await expect(conflict).toContainText("Guardado por pestaña A");
    await conflict.scrollIntoViewIfNeeded();
    await b.screenshot({ path: info.outputPath("03-desktop-pestana-B-conflicto-descripcion.png"), scale: "css" });
    await a.screenshot({ path: info.outputPath("03-desktop-pestana-A-guardada.png"), scale: "css" });
    await conflict.getByRole("button", { name: "Mantener mío", exact: true }).click();
    await conflict.getByRole("button", { name: "Confirmar guardar mi versión", exact: true }).click();
    await expect(b.getByTestId("product-description").filter({ visible: true })).toHaveText("Borrador en pestaña B");

    await loadBoth();
    await edit(a).getByLabel("Piezas que tienes").fill("3");
    await edit(b).getByLabel("Piezas que tienes").fill("2");
    await edit(a).getByRole("button", { name: "Guardar cambios" }).click();
    await expect(a.getByTestId("piece-breakdown").filter({ visible: true })).toContainText("3 disponibles");
    await edit(b).getByRole("button", { name: "Guardar cambios" }).click();
    await expect(conflict).toContainText("Piezas 3");
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: item.id } })).quantityOnHand).toBe(3);
    await conflict.scrollIntoViewIfNeeded();
    await b.screenshot({ path: info.outputPath("04-desktop-conflicto-stock.png"), scale: "css" });
    await conflict.getByRole("button", { name: "Ver nuevo", exact: true }).click();

    await expect(b.getByTestId("piece-breakdown").filter({ visible: true })).toHaveText("3 disponibles de 3");

    const price = (p: typeof a) => p.locator("#precio").filter({ visible: true });
    for (const p of [a,b]) {
      await price(p).getByRole("button", { name: "Cambiar precio", exact: true }).click();
      await price(p).getByRole("checkbox", { name: /precio no está verificado/ }).check();
    }
    await price(a).getByLabel("Precio para publicar").fill("1500");
    await price(a).getByLabel("Mínimo que aceptas (solo tú lo ves)").fill("1100");
    await price(b).getByLabel("Precio para publicar").fill("1600");
    await price(b).getByLabel("Mínimo que aceptas (solo tú lo ves)").fill("1200");
    await price(a).getByRole("button", { name: "Aprobar precio" }).click();
    await expect(price(a).getByText("$1,500", { exact: true }).first()).toBeVisible();
    await price(b).getByRole("button", { name: "Aprobar precio" }).click();
    await expect(conflict).toContainText("Precio $1,500 · Mínimo que aceptas $1,100");
    await conflict.scrollIntoViewIfNeeded();
    await b.screenshot({ path: info.outputPath("05-desktop-conflicto-precio-piso.png"), scale: "css" });
    await conflict.getByRole("button", { name: "Ver nuevo", exact: true }).click();
    await expect(price(b).getByText("$1,500", { exact: true }).first()).toBeVisible();
    if (manualTrace) await ctx.tracing.stop({ path: info.outputPath("dos-pestanas-desktop-trace.zip") });
    await ctx.close();
  });

  for (const view of ["escritorio", "móvil"] as const) {
    test(`ronda 19: Ver nuevo reutiliza la oferta guardada en ${view}`, async ({ browser }, info) => {
      test.setTimeout(90_000);
      const context = await browser.newContext({
        ...(view === "móvil" ? { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } : { viewport: { width: 1440, height: 1000 } }),
        storageState: STATE,
      });
      const manualTrace = info.retry !== 1;
      if (manualTrace) await context.tracing.start({ screenshots: true, snapshots: true });
      const [first, other] = await Promise.all([context.newPage(), context.newPage()]);
      const item = await prisma.resaleProduct.create({ data: {
        organizationId: orgId, sku: `R18-${view}`, title: "Bolsa R18", description: "Texto original de la bolsa",
        unitCost: 900, minProfitMxn: 150, quantityOnHand: 4, status: "DISPONIBLE", identificationConfirmed: true,
      } });
      await prisma.resaleApprovedPrice.create({ data: { organizationId: orgId, productId: item.id, listPrice: 1420, floorPrice: 1050, negotiationSteps: [], isManual: true } });
      await prisma.resaleInquiry.create({ data: { organizationId: orgId, productId: item.id, contactName: "Ana R18" } });
      const route = `/portal/reventa/producto/${item.id}`;
      await Promise.all([first.goto(route), other.goto(route)]);
      await Promise.all([first.waitForLoadState("networkidle"), other.waitForLoadState("networkidle")]);
      await other.evaluate(() => { document.body.dataset.reviewDocument = "original"; });

      const section = (tab: typeof first, id: string) => tab.locator(`#${id}`).filter({ visible: true });
      const price = (tab: typeof first) => section(tab, "precio");
      const editor = (tab: typeof first) => tab.locator("details").filter({ has: tab.locator("summary").filter({ hasText: /^Corregir datos$/ }) }).filter({ visible: true });
      const describe = (tab: typeof first) => editor(tab).getByLabel("Descripción", { exact: true });
      const pieces = (tab: typeof first) => editor(tab).getByLabel("Piezas que tienes");
      const list = (tab: typeof first) => price(tab).getByLabel("Precio para publicar");
      const floor = (tab: typeof first) => price(tab).getByLabel("Mínimo que aceptas (solo tú lo ves)");
      const approve = (tab: typeof first) => price(tab).getByRole("button", { name: "Aprobar precio" });
      const inquiries = section(other, "interesados");
      const buyer = inquiries.getByTestId("resale-inquiry").filter({ hasText: "Ana R18" });
      const copy = buyer.getByRole("button", { name: "Copiar respuesta" });
      const offer = buyer.getByPlaceholder("Me ofreció $…");
      const reply = buyer.getByRole("button", { name: "¿Qué le digo?", exact: true });
      const conflict = other.getByTestId("resale-conflict").filter({ visible: true });
      const updated = other.getByTestId("resale-reviewed").filter({ visible: true });

      async function changePrice(tab: typeof first, value: string, minimum: string) {
        await price(tab).getByRole("button", { name: "Cambiar precio", exact: true }).click();
        const custom = price(tab).getByRole("button", { name: "Cambiar precio", exact: true });
        if (await custom.isVisible()) await custom.click();
        await list(tab).fill(value);
        await floor(tab).fill(minimum);
        await price(tab).getByRole("checkbox", { name: /precio no está verificado/ }).check();
      }
      async function seeNew() {
        await conflict.getByRole("button", { name: "Ver nuevo", exact: true }).click();
        await expect(updated.getByRole("status")).toHaveText("Ya estás viendo lo nuevo");
        await expect(conflict).toHaveCount(0);
        await expect(other.locator("body")).toHaveAttribute("data-review-document", "original");
        await expect(other.getByTestId("unsaved-changes")).toHaveCount(0);
      }

      await offer.fill("1260");
      await reply.click();
      await expect(copy).toBeVisible();
      await expect(buyer.getByTestId("reply-aceptar")).toContainText("$1,260");
      await changePrice(first, "1500", "1300");
      await changePrice(other, "1600", "1200");
      await approve(first).click();
      await expect(price(first).getByText("$1,500", { exact: true })).toBeVisible();
      await approve(other).click();
      await expect(conflict).toContainText("Revisa el precio nuevo y el mínimo que aceptas.");
      await expect(conflict).toContainText("Precio $1,500 · Mínimo que aceptas $1,300");
      await seeNew();
      await expect(list(other)).toHaveValue("1500");
      await expect(floor(other)).toHaveValue("1300");
      await expect(section(other, "marketplace").getByTestId("marketplace-copy-preview")).toContainText("$1,500");
      await expect(copy).toHaveCount(0);
      await expect(buyer.getByTestId("reply-stale")).toHaveText("Presiona ¿Qué le digo? para actualizar");
      await expect(offer).toHaveValue("");
      await expect(reply).toBeEnabled();
      await price(other).scrollIntoViewIfNeeded();
      await other.screenshot({ path: info.outputPath("precio-y-piso-actualizados.png"), scale: "css" });
      await reply.click();
      await expect(buyer.getByTestId("reply-contraoferta")).toContainText("$1,400");
      await expect(buyer.getByTestId("reply-aceptar")).toHaveCount(0);
      await expect(prisma.resaleOffer.count({ where: { productId: item.id } })).resolves.toBe(1);
      await buyer.getByTestId("reply-contraoferta").scrollIntoViewIfNeeded();
      await other.screenshot({ path: info.outputPath("respuesta-sin-reteclear.png"), scale: "css" });
      await updated.getByRole("button", { name: "Cerrar aviso" }).click();
      await expect(updated).toHaveCount(0);

      await editor(first).locator("summary").click();
      await editor(other).locator("summary").click();
      await describe(first).fill("Descripción guardada en la primera pestaña");
      await pieces(first).fill("3");
      await describe(other).fill("Borrador de la segunda pestaña");
      await pieces(other).fill("2");
      await editor(first).getByRole("button", { name: "Guardar cambios" }).click();
      await expect(first.getByTestId("piece-breakdown").filter({ visible: true })).toContainText("3 disponibles");
      await editor(other).getByRole("button", { name: "Guardar cambios" }).click();
      await expect(conflict).toContainText("Piezas 3");
      await expect(conflict).toContainText("Cambió el inventario");
      await expect(conflict.getByRole("button", { name: "Mantener mío", exact: true })).toHaveCount(0);
      await seeNew();
      await expect(describe(other)).toHaveValue("Descripción guardada en la primera pestaña");
      await expect(pieces(other)).toHaveValue("3");
      await expect(other.getByTestId("product-description").filter({ visible: true })).toHaveText("Descripción guardada en la primera pestaña");
      await expect(other.getByTestId("piece-breakdown").filter({ visible: true })).toContainText("3 disponibles");
      await expect(section(other, "marketplace").getByTestId("marketplace-copy-preview")).toContainText("Descripción guardada en la primera pestaña");
      await expect(copy).toBeVisible();
      await pieces(other).scrollIntoViewIfNeeded();
      await other.screenshot({ path: info.outputPath("descripcion-y-stock-actualizados.png"), scale: "css" });
      await other.getByRole("link", { name: "Productos", exact: true }).filter({ visible: true }).first().click();
      await expect(other).toHaveURL(/v=productos/);
      await expect(other.getByTestId("unsaved-changes")).toHaveCount(0);
      await expect(other.getByText(/3 disponibles de 3/).filter({ visible: true }).first()).toBeVisible();

      await other.goto(route);
      await buyer.getByRole("button", { name: "Apartar en $1,400" }).click();
      await expect(buyer.getByLabel("Precio acordado")).toHaveValue("1400");
      await buyer.getByRole("button", { name: "Confirmar apartado" }).click();
      await expect(buyer.getByTestId("reply-respuesta")).toContainText("$1,400");
      await expect(reply).toBeEnabled();
      await reply.click();
      await expect(buyer.getByTestId("reply-respuesta")).toContainText("$1,400");
      const actions = other.getByTestId("more-actions").filter({ visible: true });
      await actions.locator("summary").click();
      await actions.getByRole("button", { name: "Se dañó / perdió 1" }).click();
      await actions.getByLabel("¿Qué pasó con la pieza?").fill("Se rompió el cierre");
      await actions.getByRole("button", { name: "Descontar 1 pieza" }).click();
      await expect(other.getByTestId("piece-breakdown").filter({ visible: true })).toContainText("1 disponible");
      await expect(copy).toBeVisible();
      await reply.click();
      await expect(buyer.getByTestId("reply-respuesta")).toContainText("$1,400");
      await expect(prisma.resaleOffer.count({ where: { productId: item.id } })).resolves.toBe(1);
      if (manualTrace) await context.tracing.stop({ path: info.outputPath("dos-pestanas.zip") });
      await context.close();
    });
  }

  test("ronda 16: dos pestañas revisan cambios antes de guardar y Reportes cuadra", async ({ page, context }, info) => {
    test.setTimeout(120_000);
    expect(page.viewportSize()).toEqual({ width: 390, height: 664 });
    const item = await prisma.resaleProduct.create({ data: {
      organizationId: orgId, sku: "RV-R16", title: "Bolsa Ronda 16", description: "Texto original de la bolsa.",
      status: "DISPONIBLE", quantityOnHand: 4, unitCost: 900, minProfitMxn: 150, identificationConfirmed: true,
    } });
    await prisma.resaleApprovedPrice.create({ data: {
      organizationId: orgId, productId: item.id, listPrice: 1180, floorPrice: 1050, negotiationSteps: [], isManual: true,
    } });
    const route = `/portal/reventa/producto/${item.id}`;
    const other = await context.newPage();
    await Promise.all([page.goto(route), other.goto(route)]);
    await Promise.all([page.waitForLoadState("networkidle"), other.waitForLoadState("networkidle")]);

    const editor = (target: typeof page) => target.locator("details").filter({ has: target.locator("summary").filter({ hasText: /^Corregir datos$/ }) });
    const openDetails = async (target: typeof page) => {
      await expect(async () => {
        if (await editor(target).getAttribute("open") === null) await editor(target).locator("summary").click();
        await expect(editor(target)).toHaveAttribute("open", "", { timeout: 1000 });
      }).toPass({ timeout: 10_000 });
    };
    const description = (target: typeof page) => editor(target).getByLabel("Descripción", { exact: true });
    const saveDetails = (target: typeof page) => editor(target).getByRole("button", { name: "Guardar cambios", exact: true }).click();
    await Promise.all([openDetails(page), openDetails(other)]);
    await description(page).fill("Texto nuevo guardado en pestaña A.");
    await editor(page).getByLabel("Marca", { exact: true }).fill("Marca conservada");
    await description(other).fill("Texto escrito en pestaña B.");
    await saveDetails(page);
    await expect(page.getByTestId("product-description").filter({ visible: true })).toHaveText("Texto nuevo guardado en pestaña A.");
    await saveDetails(other);
    const conflict = other.getByTestId("resale-conflict");
    await expect(conflict).toContainText("Esto cambió en otro lado. Revisa la descripción nueva.");
    await expect(conflict).toContainText("Texto nuevo guardado en pestaña A.");
    await expect(description(other)).toHaveValue("Texto escrito en pestaña B.");
    await conflict.scrollIntoViewIfNeeded();
    await other.screenshot({ path: info.outputPath("01-conflicto-dos-pestanas-390px.png"), scale: "css" });

    await conflict.getByRole("button", { name: "Mantener mío", exact: true }).click();
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: item.id } })).description).toBe("Texto nuevo guardado en pestaña A.");
    await openDetails(page);
    await description(page).fill("Otro cambio guardado tras el primer aviso.");
    await saveDetails(page);
    await expect(page.getByTestId("product-description").filter({ visible: true })).toHaveText("Otro cambio guardado tras el primer aviso.");
    await conflict.getByRole("button", { name: "Confirmar guardar mi versión", exact: true }).click();
    await expect(conflict).toContainText("Otro cambio guardado tras el primer aviso.");
    await conflict.getByRole("button", { name: "Mantener mío", exact: true }).click();
    await conflict.getByRole("button", { name: "Confirmar guardar mi versión", exact: true }).click();
    await expect(other.getByTestId("product-description").filter({ visible: true })).toHaveText("Texto escrito en pestaña B.");
    expect(await prisma.resaleProduct.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ brand: "Marca conservada", quantityOnHand: 4 });
    await expect(other.getByTestId("marketplace-copy-preview").filter({ visible: true })).toContainText("Texto escrito en pestaña B.");
    await expect(other.getByTestId("marketplace-copy-preview").filter({ visible: true })).toContainText("Precio: $1,180");

    const priceForm = (target: typeof page) => target.locator("#precio");
    const editPrice = async (target: typeof page, floor: string) => {
      await priceForm(target).getByRole("button", { name: "Cambiar precio", exact: true }).click();
      await priceForm(target).getByLabel("Mínimo que aceptas (solo tú lo ves)").fill(floor);
      await priceForm(target).getByRole("checkbox", { name: /precio no está verificado/ }).check();
    };
    await page.reload();
    await page.waitForLoadState("networkidle");
    await Promise.all([editPrice(page, "1100"), editPrice(other, "1150")]);
    const approve = (target: typeof page) => priceForm(target).getByRole("button", { name: "Aprobar precio", exact: true }).click();
    await approve(page);
    await expect(priceForm(page).getByText(/Mínimo puesto a mano/)).toBeVisible();
    await approve(other);
    await expect(conflict).toContainText("Mínimo que aceptas $1,100");
    await conflict.getByRole("button", { name: "Ver nuevo", exact: true }).click();
    await expect(priceForm(other).getByLabel("Mínimo que aceptas (solo tú lo ves)")).toHaveValue("1100");
    await expect(priceForm(other).getByText("$1,150", { exact: true })).toHaveCount(0);
    await other.close();

    const now = new Date();
    const yesterday = new Date(now.getTime() - 86_400_000);
    await prisma.resaleSale.createMany({ data: [
      { organizationId: orgId, folio: "R16-AYER", idempotencyKey: "r16-ayer", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", paymentStatus: "PAGADO", subtotal: 1000, total: 1000, costTotal: 700, grossProfit: 300, soldAt: yesterday },
      { organizationId: orgId, folio: "R16-DEV", idempotencyKey: "r16-dev", channel: "MERCADO_FISICO", paymentMethod: "EFECTIVO", paymentStatus: "PAGADO", subtotal: 1300, total: 1300, costTotal: 900, grossProfit: 400, soldAt: now, status: "CANCELADA", cancelledAt: now, cancelReason: "El cliente lo devolvió" },
    ] });
    await prisma.resaleMovement.create({ data: { organizationId: orgId, productId: item.id, type: "MERMA", onHandDelta: -1, lossAmount: 90, createdAt: now } });
    const totals = async () => {
      const ids = ["sales-profit", "shrink-loss", "resale-returns", "net-profit"];
      await expect(page.getByTestId(ids[0]).filter({ visible: true })).toBeVisible();
      return Promise.all(ids.map((id) => page.getByTestId(id).filter({ visible: true }).innerText()));
    };
    await page.goto("/portal/reventa?v=inicio");
    const today = await totals();
    await page.goto("/portal/reports?reventaPeriodo=hoy");
    await expect(page.getByRole("navigation", { name: "Periodo de Reventa" }).getByRole("link", { name: "Hoy", exact: true })).toHaveAttribute("aria-current", "true");
    expect(await totals()).toEqual(today);
    expect(Number(today[1].replace(/[^0-9.]/g, ""))).toBeGreaterThanOrEqual(90);
    expect(Number(today[2].replace(/[^0-9.]/g, ""))).toBeGreaterThanOrEqual(1300);
    const amount = (s: string) => Number(s.replace("−", "-").replace(/[$,]/g, ""));
    expect(amount(today[3])).toBe(amount(today[0]) - amount(today[1]));

    await page.goto("/portal/reventa?v=ventas");
    const week = await totals();
    expect(amount(week[0]) - amount(today[0])).toBeGreaterThanOrEqual(300);
    await page.goto("/portal/reports?reventaPeriodo=7");
    expect(await totals()).toEqual(week);
    await page.locator("#reventa").filter({ visible: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("02-reportes-reventa-390px.png"), scale: "css" });
  });

  test("ronda 15: gastos extra al dar de alta y dejar sin precio", async ({ page }, info) => {
    await page.goto("/portal/reventa?v=agregar");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Sin foto por ahora" }).click();
    await page.getByPlaceholder("Ej. Bolsa Coach Nolita 19").fill("Bolsa R15 pendiente de precio");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Nuevo con etiqueta" }).click();
    await page.getByPlaceholder("$0", { exact: true }).fill("900");
    await page.getByLabel("Gastos extra por pieza (opcional)").fill("50");
    await page.screenshot({ path: info.outputPath("05-gastos-en-alta-390px.png"), scale: "css" });
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Omitir", exact: true }).click();
    await page.getByRole("button", { name: "Dejar sin precio por ahora" }).click();
    await expect(page.getByText("Bolsa R15 pendiente de precio", { exact: true })).toBeVisible();
    const saved = await prisma.resaleProduct.findFirstOrThrow({ where: { organizationId: orgId, title: "Bolsa R15 pendiente de precio" }, include: { prices: true } });
    expect(saved.status).toBe("PRECIO_PENDIENTE");
    expect(saved.extraCosts.toString()).toBe("50");
    expect(saved.prices).toHaveLength(0);
    expect(await page.evaluate(() => localStorage.getItem("reventa-alta-borrador"))).toBeNull();
  });

  test("ronda 20: guarda la oferta sin precio, regenera y ofrece copia manual en español", async ({ page }, info) => {
    const item = await prisma.resaleProduct.create({ data: {
      organizationId: orgId, sku: "R20-PENDIENTE", title: "Bolsa R20 sin precio", unitCost: 900,
      minProfitMxn: 150, quantityOnHand: 1, status: "PRECIO_PENDIENTE", identificationConfirmed: true,
    } });
    await page.goto(`/portal/reventa/producto/${item.id}`);
    await page.waitForLoadState("networkidle");
    const inquiries = page.locator("#interesados").filter({ visible: true });
    await inquiries.getByLabel("Nombre de quien preguntó").fill("Ana R20");
    await inquiries.getByRole("button", { name: "Agregar interesado" }).click();
    const buyer = inquiries.getByTestId("resale-inquiry");
    const amount = buyer.getByPlaceholder("Me ofreció $…");
    const ask = buyer.getByRole("button", { name: "¿Qué le digo?" });
    await amount.fill("1260");
    await ask.click();
    const pending = buyer.getByTestId("reply-respuesta");
    await expect(pending).toContainText("Déjame confirmar el precio y te aviso.");
    await expect(pending).not.toContainText("no está disponible");
    await expect(prisma.resaleOffer.count({ where: { productId: item.id } })).resolves.toBe(1);
    await page.screenshot({ path: info.outputPath("oferta-guardada-sin-precio.png"), scale: "css" });

    const price = page.locator("#precio").filter({ visible: true });
    await price.getByPlaceholder("Precio $", { exact: true }).fill("3000");
    await price.getByRole("button", { name: "Calcular precio" }).click();
    const custom = price.getByRole("button", { name: "Cambiar precio", exact: true });
    await expect(custom.or(price.getByLabel("Precio para publicar"))).toBeVisible();
    if (await custom.isVisible()) await custom.click();
    await price.getByLabel("Precio para publicar").fill("1420");
    await price.getByLabel("Mínimo que aceptas (solo tú lo ves)").fill("1200");
    await price.getByRole("checkbox", { name: /precio no está verificado/ }).check();
    await price.getByRole("button", { name: "Aprobar precio" }).click();
    await expect(buyer.getByTestId("reply-stale")).toBeVisible();
    await expect(amount).toHaveValue("");
    await expect(ask).toBeEnabled();
    await ask.click();
    const accepted = buyer.getByTestId("reply-aceptar");
    await expect(accepted).toContainText("$1,260");
    await expect(prisma.resaleOffer.count({ where: { productId: item.id } })).resolves.toBe(1);

    await page.evaluate(() => {
      const denied = async () => { throw new DOMException("Clipboard write blocked", "NotAllowedError"); };
      Object.defineProperty(navigator.clipboard, "write", { value: denied });
      Object.defineProperty(navigator.clipboard, "writeText", { value: denied });
      document.execCommand = () => false;
    });
    await accepted.getByRole("button", { name: "Copiar respuesta" }).click();
    await expect(accepted.getByRole("status")).toHaveText("No se pudo copiar. Mantén presionado el texto para copiarlo");
    await expect(accepted.getByTestId("manual-copy-text")).toContainText("$1,260");
    await expect(accepted.getByTestId("manual-copy-text")).toHaveCSS("user-select", "text");
    await expect(page.getByText("Clipboard write blocked")).toHaveCount(0);
    await accepted.getByRole("status").scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("copia-manual-espanol.png"), scale: "css" });

    await page.evaluate(() => {
      document.execCommand = (command) => {
        const field = document.activeElement;
        if (command !== "copy" || !(field instanceof HTMLTextAreaElement)) return false;
        document.body.dataset.selectedForCopy = field.value.slice(field.selectionStart, field.selectionEnd);
        return true;
      };
    });
    await accepted.getByRole("button", { name: "Copiar respuesta" }).click();
    await expect(accepted.getByRole("button", { name: "Copiado ✓" })).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-selected-for-copy", /\$1,260/);
  });

  test("ronda 20: foto, nombre y costo iguales abren el modal antes de crear", async ({ page }, info) => {
    const jpeg = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#b08060" } }).jpeg().toBuffer();
    const route = "/portal/reventa?v=agregar";
    async function completeDraft(title: string, confirmTitle: boolean) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await page.locator('input[type="file"]').setInputFiles({ name: "bolsa-r20.jpg", mimeType: "image/jpeg", buffer: jpeg });
      await page.getByPlaceholder("Ej. Bolsa Coach Nolita 19").fill(title);
      await page.getByRole("button", { name: "Continuar", exact: true }).click();
      if (confirmTitle) await page.getByTestId("duplicate-warning").getByRole("button", { name: "Es otra pieza, crearla" }).click();
      await page.getByRole("button", { name: "Nuevo con etiqueta" }).click();
      await page.getByPlaceholder("$0", { exact: true }).fill("900");
      await page.getByRole("button", { name: "Continuar", exact: true }).click();
      await page.getByRole("button", { name: "Continuar", exact: true }).click();
      await page.getByRole("button", { name: "Omitir", exact: true }).click();
    }
    await completeDraft("Bolsa Café R20", false);
    await page.getByRole("button", { name: "Dejar sin precio por ahora" }).click();
    await expect(page).toHaveURL(/\/producto\//);
    const existing = await prisma.resaleProduct.findFirstOrThrow({ where: { organizationId: orgId, title: "Bolsa Café R20" } });
    // Simula una pieza anterior, sin huellas de alta, para probar la foto guardada.
    await prisma.resaleProduct.update({ where: { id: existing.id }, data: { initialPhotoHashes: [] } });
    await completeDraft("  bolsa  CAFÉ R20  ", true);
    const modal = page.getByRole("dialog", { name: "Coinciden la foto, el nombre y el costo" });
    await expect(modal).toBeVisible();
    await expect(modal.getByRole("link", { name: "Ver existente" })).toHaveAttribute("href", `/portal/reventa/producto/${existing.id}`);
    await expect(modal.getByRole("button", { name: "Es otra pieza", exact: true })).toBeInViewport();
    await expect(modal.getByRole("button", { name: "Cancelar" })).toBeInViewport();
    const count = () => prisma.resaleProduct.count({ where: { organizationId: orgId, title: { equals: "Bolsa Café R20", mode: "insensitive" } } });
    expect(await count()).toBe(1);
    await page.screenshot({ path: info.outputPath("modal-duplicado-exacto.png"), scale: "css" });
    await modal.getByRole("button", { name: "Cancelar" }).click();
    expect(await count()).toBe(1);
    await page.getByRole("button", { name: "Omitir", exact: true }).click();
    await modal.getByRole("button", { name: "Es otra pieza", exact: true }).click();
    await expect(page.getByRole("button", { name: "Dejar sin precio por ahora" })).toBeVisible();
    expect(await count()).toBe(2);
  });

  test("si la foto falla, el alta no avanza como si nada y se puede reintentar", async ({ page }) => {
    await prisma.resaleProduct.create({ data: { organizationId: orgId, sku: "RV-E2E-FOTO", title: "Bolsa candidata a duplicado", quantityOnHand: 1, unitCost: 500, status: "DISPONIBLE" } });
    const jpg = await sharp({ create: { width: 900, height: 700, channels: 3, background: "#b08060" } }).jpeg().toBuffer();
    let failNext = true;
    await page.route("**/api/resale/products/*/photos", (route) => {
      if (failNext) { failNext = false; return route.fulfill({ status: 500, body: "" }); }
      return route.continue();
    });
    await page.goto("/portal/reventa?v=agregar");
    await page.waitForLoadState("networkidle"); // la página ya hidratada recibe el archivo
    await page.locator('input[type="file"]').setInputFiles({ name: "foto-prueba-bolsa.jpg", mimeType: "image/jpeg", buffer: jpg });
    // Vista previa inmediata en el paso siguiente.
    await expect(page.locator('img[src^="blob:"]')).toBeVisible({ timeout: 15_000 });
    // Ronda 9: un nombre igual a otro producto (con otras mayúsculas y espacios) avisa posible duplicado.
    await page.getByPlaceholder("Ej. Bolsa Coach Nolita 19").fill("bolsa  CANDIDATA A DUPLICADO");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByTestId("duplicate-warning")).toContainText("Ya tienes un producto con este nombre");
    await page.getByPlaceholder("Ej. Bolsa Coach Nolita 19").fill("Bolsa prueba foto");
    await expect(page.getByTestId("duplicate-warning")).toHaveCount(0);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Nuevo con etiqueta" }).click();
    await page.getByPlaceholder("$0").fill("500");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Omitir" }).click();
    await expect(page.getByText("La foto no se guardó")).toBeVisible();
    await expect(page.getByText("¿Cuánto cuesta nuevo en tienda?")).toHaveCount(0);
    await page.getByRole("button", { name: "Reintentar subir foto" }).click();
    await expect(page.getByText("¿Cuánto cuesta nuevo en tienda?")).toBeVisible();
    // Ronda 9: «Omitir: pongo mi precio» → Atrás regresa al precio de tienda (antes quedaba un paso en blanco).
    await page.getByRole("button", { name: "Omitir: pongo mi precio" }).click();
    await expect(page.getByText("¿En cuánto la quieres publicar?")).toBeVisible();
    await expect(page.getByTestId("wizard-auto-floor")).toContainText("$649");
    // Ronda 10: la ganancia mínima se edita aquí y el piso automático se mueve con ella.
    await page.getByLabel("Ganancia mínima de esta pieza").fill("250");
    await expect(page.getByTestId("wizard-auto-floor")).toContainText("$750");
    await expect(page.getByTestId("wizard-floor-profit")).toContainText("En lo menos que aceptas ganas $250");
    await page.getByPlaceholder("$0").first().fill("1600");
    await page.getByRole("button", { name: "Atrás" }).click();
    await expect(page.getByText("¿Cuánto cuesta nuevo en tienda?")).toBeVisible();
    // Atrás y volver: el precio capturado sigue ahí.
    await page.getByRole("button", { name: "Omitir: pongo mi precio" }).click();
    await expect(page.getByPlaceholder("$0").first()).toHaveValue("1600");
    await expect(page.getByRole("button", { name: "Guardar precio" })).toBeEnabled();
    await page.getByRole("button", { name: "Atrás" }).click();
    await expect(page.getByText("¿Cuánto cuesta nuevo en tienda?")).toBeVisible();
    expect(await prisma.resaleProductPhoto.count({ where: { organizationId: orgId, product: { title: "Bolsa prueba foto" } } })).toBe(1);
    expect(await prisma.resaleProduct.count({ where: { organizationId: orgId, title: "Bolsa prueba foto" } })).toBe(1);

    // Borrar producto: la confirmación aparece a la vista y el producto sale de la lista.
    const prod = await prisma.resaleProduct.findFirstOrThrow({ where: { organizationId: orgId, title: "Bolsa prueba foto" } });
    await page.goto(`/portal/reventa/producto/${prod.id}`);
    await page.waitForLoadState("networkidle");
    // Ronda 8: borrar vive en «Más acciones» (no en «Corregir datos») y dice qué pasa.
    await page.getByText("Más acciones", { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole("button", { name: "Borrar producto" }).click();
    await expect(page.getByText(/No se puede deshacer desde la app/).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("¿Seguro que quieres borrar este producto?")).toBeInViewport();
    await page.getByRole("button", { name: "Sí, borrar" }).click();
    await page.waitForURL(/v=productos/);
    expect((await prisma.resaleProduct.findUniqueOrThrow({ where: { id: prod.id } })).deletedAt).not.toBeNull();
    await page.goto("/portal/reventa?v=agregar");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("draft-resume")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("reventa-alta-borrador"))).toBeNull();
    await page.addInitScript((id) => {
      if (sessionStorage.getItem("stale-draft-fixture")) return;
      sessionStorage.setItem("stale-draft-fixture", "1");
      localStorage.setItem("reventa-alta-borrador", JSON.stringify({ at: Date.now(), productId: id, title: "Borrador de otra pestaña" }));
    }, prod.id);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("El producto del borrador ya no está en tu inventario. Se limpió el borrador.")).toBeVisible();
    await expect(page.getByTestId("draft-resume")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("reventa-alta-borrador"))).toBeNull();
  });
});
