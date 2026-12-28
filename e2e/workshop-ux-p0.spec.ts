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
/** Acepta la ventana de confirmación de la app. */
const accept = (page: Page) => page.getByRole("alertdialog").locator("[data-confirm]").click();
/** Pierde la respuesta de una acción ya guardada. `lost` avisa cuando el corte terminó: recargar antes cortaría también la recarga. */
async function loseReply(page: Page, skip = 0) {
  let finish = () => {};
  const lost = new Promise<void>(resolve => { finish = resolve; });
  await page.route("**/portal/workshop**", async route => {
    if (!route.request().headers()["next-action"] || skip-- > 0) return route.continue();
    await route.fetch();
    await route.abort("failed");
    await page.unroute("**/portal/workshop**");
    finish();
  });
  return { lost };
}
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}
test("P0-02 · recuperar compra pagada tras perder respuesta", async ({page}) => {
  const part = await db.workshopPart.create({ data: { organizationId, sku: "UX-02", nombre: "Filtro UX", unidad: "pza", costoNeto: 10, precioVentaNeto: 20 } });
  await page.goto(root+"?tab=purchases&view=paid");
  await page.locator("input[name=proveedor]").fill("Proveedor UX");
  await page.getByLabel("Refacción", {exact:true}).selectOption(part.id);
  const reply = await loseReply(page, 1);
  await page.getByRole("button",{name:"Guardar compra"}).click();
  await accept(page);
  const where = {organizationId, proveedor:"Proveedor UX"};
  await expect.poll(() => db.workshopPurchase.count({where})).toBe(1);
  await reply.lost;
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
    await accept(page);
  };
  const balance = async () => (await db.workshopWorkOrder.findUniqueOrThrow({where:{id}})).saldo.toString();
  const reply = await loseReply(page);
  await pay();
  await expect.poll(balance).toBe("4200");
  await reply.lost;
  await page.reload();
  await card.getByRole("button",{name:"Registrar otro abono"}).click();
  await pay();
  await expect.poll(balance).toBe("4000");
  await fits(page);
});

async function fillDraft(page: Page, title: string, price: string) {
  await page.getByRole("button",{name:"Continuar"}).click();
  await page.locator("[name=servicioTitulo]").fill(title);
  await page.getByRole("button",{name:"Continuar"}).click();
  await page.getByLabel("Concepto",{exact:true}).fill(title);
  await page.getByLabel("Precio unitario neto",{exact:true}).fill(price);
}
test("P0-08 · la recarga recupera el único borrador manual", async ({page}) => {
  const vehicle = await db.workshopVehicle.findFirstOrThrow({where:{organizationId,placas:"TEST000"}});
  await page.goto(root+"/quotes/new?vehicleId="+vehicle.id);
  await fillDraft(page,"Servicio UX-08","100");
  const reply = await loseReply(page);
  await page.getByRole("button",{name:"Guardar borrador"}).click();
  await expect.poll(() => db.workshopQuote.count({where:{organizationId,servicioTitulo:"Servicio UX-08"}})).toBe(1);
  page.once("dialog",d=>d.accept()); // aviso del propio navegador al recargar con cambios
  await reply.lost;
  await page.reload();
  await expect(page.getByRole("link",{name:"Abrir cotización"})).toBeVisible();
  await page.getByRole("button",{name:"Crear otra cotización"}).click();
  await expect(page.getByRole("button",{name:"Continuar"})).toBeVisible();
  await fits(page);
});

test("P0-04 · dos personas cotizan una solicitud y la segunda conserva el precio", async ({page,browser}) => {
  const vehicle = await db.workshopVehicle.findFirstOrThrow({where:{organizationId,placas:"TEST000"}});
  const lead = await db.lead.create({data:{organizationId,name:"UX-04",phone:"+528110000099",source:"landing"}});
  const request = await db.workshopLeadRequest.create({data:{organizationId,vehicleId:vehicle.id,leadId:lead.id,requestKey:crypto.randomUUID(),marca:"Auto",modelo:"Prueba",anio:2020,servicioFalla:"Servicio UX-04"}});
  const other = await browser.newPage({baseURL:new URL(page.url()).origin,viewport:{width:390,height:844}});
  try {
    await login(other,"owner-dark");
    for (const tab of [page,other]) {
      await tab.goto(root+"/quotes/new?requestId="+request.id);
      await fillDraft(tab,"Servicio UX-04",tab===page?"100":"150");
    }
    await page.getByRole("button",{name:"Guardar borrador"}).click();
    await page.waitForURL(/quoteId=/);
    await other.getByRole("button",{name:"Guardar borrador"}).click();
    await expect(other.getByRole("link",{name:"Comparar en otra pestaña"})).toBeVisible();
    await expect(other.getByLabel("Precio unitario neto")).toHaveValue("150");
    expect(await db.workshopQuote.count({where:{requestId:request.id}})).toBe(1);
    await fits(other);
  } finally { await other.close(); }
});

async function makeOrder(folio: string, estado: "RECEPCION" | "DIAGNOSTICO") {
  const vehicle = await db.workshopVehicle.findFirstOrThrow({where:{organizationId,placas:"TEST000"}});
  const refs = {organizationId,vehicleId:vehicle.id,customerId:vehicle.customerId};
  const quote = await db.workshopQuote.create({data:{...refs,servicioTitulo:folio,estado:"CONVERTIDA"}});
  return db.workshopWorkOrder.create({data:{...refs,quoteId:quote.id,folio,estado,kilometrajeIngreso:100,
    nivelCombustible:"medio",fallaReportada:"Frenos",diagnostico:"Revisión inicial",saldo:0,checklistRecepcion:{danosPrevios:""}}});
}
test("P0-05 · combinar los cambios de recepción en dos pestañas", async ({page}) => {
  const order = await makeOrder("UX-05","RECEPCION");
  const tab = await page.context().newPage();
  const save = (p:Page) => p.getByRole("button",{name:"Guardar datos del vehículo"}).click();
  for (const p of [page,tab]) await p.goto(root+"?tab=orders&orderId="+order.id);
  await tab.getByLabel("Nivel de combustible").fill("lleno");
  await page.getByRole("main").getByText(/Checklist del vehículo/).click();
  await page.getByLabel("Daños previos").fill("Puerta");
  await save(page);
  await expect(page.getByText("Recepción guardada",{exact:true})).toBeVisible();
  await save(tab);
  await tab.getByRole("button",{name:/Traer lo guardado/}).click();
  await expect(tab.locator("input[name=danosPrevios]")).toHaveValue("Puerta");
  await expect(tab.getByLabel("Nivel de combustible")).toHaveValue("lleno");
  await save(tab);
  await expect.poll(async () => (await db.workshopWorkOrder.findUniqueOrThrow({where:{id:order.id}})).nivelCombustible).toBe("lleno");
  await fits(tab);
});

test("P0-06 · no iniciar reparación con un diagnóstico pendiente", async ({page}) => {
  const order = await makeOrder("UX-06","DIAGNOSTICO");
  await page.goto(root+"?tab=orders&orderId="+order.id);
  await page.getByLabel(/Qué encontraste/).fill("Corrección B");
  const start = page.getByRole("button",{name:"Iniciar reparación"});
  await expect(start).toBeDisabled();
  await page.getByRole("button",{name:"Guardar datos del vehículo"}).click();
  await expect(page.getByText("Recepción guardada",{exact:true})).toBeVisible();
  await start.click();
  await expect.poll(async () => db.workshopWorkOrder.findUniqueOrThrow({where:{id:order.id},select:{estado:true,diagnostico:true}}))
    .toEqual({estado:"EN_REPARACION",diagnostico:"Corrección B"});
});

test("P0-07 · localizar y comprar la pieza 201", async ({page}) => {
  await db.workshopPart.createMany({data:Array.from({length:201},(_,i)=>({organizationId,sku:"UX07-"+i,nombre:"ZZ "+String(i).padStart(3,"0"),unidad:"pza",costoNeto:10,precioVentaNeto:20}))});
  const part = await db.workshopPart.findFirstOrThrow({where:{organizationId,sku:"UX07-200"}});
  await page.goto(root+"?tab=purchases");
  await page.locator("input[name=proveedor]").fill("Proveedor 201");
  await page.getByLabel("Buscar por código o nombre").fill(part.sku);
  await page.getByRole("button",{name:"Buscar pieza"}).click();
  await page.getByLabel("Refacción",{exact:true}).selectOption(part.id);
  await page.getByRole("button",{name:"Guardar compra"}).click();
  await accept(page);
  await expect.poll(() => db.workshopInventoryMovement.count({where:{organizationId,partId:part.id}})).toBe(1);
  await fits(page);
});

test("P0-01 · completar placas y km en el mismo borrador", async ({page}) => {
  const customer = await db.customer.findFirstOrThrow({where:{organizationId}});
  const vehicle = await db.workshopVehicle.create({data:{organizationId,customerId:customer.id,marca:"Auto",modelo:"UX01"}});
  await page.goto(root+"/quotes/new?vehicleId="+vehicle.id);
  await fillDraft(page,"Servicio UX-01","100");
  await page.getByRole("button",{name:"Guardar borrador"}).click();
  await page.waitForURL(/quoteId=/);
  await page.locator("input[name=plates]").fill("UX0101");
  await page.locator("input[name=mileage]").fill("43987");
  await page.getByRole("button",{name:"Guardar identificación"}).click();
  await expect(page.locator("input[name=plates]")).toHaveCount(0);
  const preview = page.getByRole("button",{name:"Vista previa antes de emitir"});
  await preview.click();
  await page.getByRole("button",{name:"Volver sin emitir"}).click();
  expect(await db.workshopQuote.count({where:{vehicleId:vehicle.id,folio:{not:null}}})).toBe(0);
  await preview.click();
  await page.getByRole("button",{name:"Emitir folio"}).click();
  await expect(page.getByRole("link",{name:"Ver PDF"})).toBeVisible();
  expect(await db.workshopQuote.count({where:{vehicleId:vehicle.id,folio:{not:null}}})).toBe(1);
  await fits(page);
});

test("P1-19 · conciliar 51 movimientos de Caja por folio", async ({page}) => {
  const order = await db.workshopWorkOrder.findFirstOrThrow({where:{organizationId}});
  const concepto = "PruebaUX19-"+Date.now();
  await db.workshopCashMovement.createMany({data:Array.from({length:51},()=>({
    organizationId,workOrderId:order.id,concepto,tipo:"INGRESO" as const,metodo:"TARJETA" as const,monto:"1.21"}))});
  await page.goto(root+"?tab=cash&status=income&q="+concepto);
  await expect(page.getByRole("main").getByText("Ingresos · $61.71 MXN")).toBeVisible();
  const items=page.getByRole("listitem").filter({hasText:concepto});
  await expect(items).toHaveCount(50);
  await page.getByRole("link",{name:"Siguiente"}).click();
  await expect(items).toHaveCount(1);
  await expect(items).toContainText(order.folio);
  await fits(page);
});

test("P1-20 · revisar una compra pagada y volver sin egreso", async ({page}) => {
  const part = await db.workshopPart.create({data:{organizationId,sku:"UX-20",nombre:"AA Prueba UX20",unidad:"pza",costoNeto:10,precioVentaNeto:20}});
  await page.goto(root+"?tab=purchases&view=paid");
  await page.locator("input[name=proveedor]").fill("Revisión UX20");
  await page.getByLabel("Refacción",{exact:true}).selectOption(part.id);
  await page.getByLabel("Costo unitario neto").fill("100.03");
  await page.getByRole("button",{name:"Guardar compra"}).click();
  const ask=page.getByRole("alertdialog");
  await expect(ask).toContainText(/Efectivo[\s\S]*Subtotal\$100\.03 MXN[\s\S]*IVA\$16\.00 MXN[\s\S]*Total\$116\.03 MXN/);
  await fits(page);
  await ask.getByRole("button",{name:"Volver"}).click();
  await expect(page.getByRole("button",{name:"Guardar compra"})).toBeEnabled();
  expect(await db.workshopPurchase.count({where:{organizationId,proveedor:"Revisión UX20"}})).toBe(0);
});

for (const quote of [true,false]) test("B1 · dos pestañas con "+(quote?"cotizaciones":"compras")+" distintas", async ({page})=>{
  const tab=await page.context().newPage();
  const vehicle=await db.workshopVehicle.findFirstOrThrow({where:{organizationId,placas:"TEST000"}});
  if (!quote) await db.workshopPart.create({data:{organizationId,sku:"B1-UX",nombre:"AA Filtro B1",unidad:"pza",costoNeto:10,precioVentaNeto:20}});
  const path=quote?"/quotes/new?vehicleId="+vehicle.id:"?tab=purchases";
  const name=quote?"Guardar borrador":"Guardar compra";
  for (const [i,p] of [page,tab].entries()){
    await p.goto(root+path);
    if(quote) await fillDraft(p,"Prueba B1-"+i,"120");
    else {
      await p.locator("[name=proveedor]").fill("Prueba B1-"+i);
      await p.getByLabel("Refacción",{exact:true}).selectOption({index:1});
    }
  }
  const count=()=>quote?db.workshopQuote.count({where:{organizationId,servicioTitulo:{startsWith:"Prueba B1-"}}}):
    db.workshopPurchase.count({where:{organizationId,proveedor:{startsWith:"Prueba B1-"}}});
  await page.getByRole("button",{name}).click(); if(!quote) await accept(page);
  await expect.poll(count).toBe(1);
  await tab.getByRole("button",{name}).click(); if(!quote) await accept(tab);
  await expect(tab.getByRole("link",{name:"Abrir la guardada"})).toBeVisible();
  await expect(quote?tab.getByLabel("Concepto",{exact:true}):tab.locator("[name=proveedor]")).toHaveValue("Prueba B1-1");
  await tab.getByRole("button",{name:"Guardar esta como otra"}).click(); if(!quote) await accept(tab);
  await expect.poll(count).toBe(2);
  await tab.close();
});

test("B2 · identifica y busca dos autos iguales sin placas",async ({page})=>{
  const customer=await db.customer.findFirstOrThrow({where:{organizationId}});
  for (const id of ["UX-B2-A","UX-B2-B"])
    await db.workshopVehicle.create({data:{organizationId,customerId:customer.id,marca:"Nissan",modelo:"Versa",anio:2018,identificacionAlterna:id}});
  await page.goto(root+"/quotes/new");
  for (const id of ["UX-B2-A","UX-B2-B"]) await expect(page.locator("[name=vehicleId]")).toContainText("Sin placas · ID "+id);
  await page.goto(root+"?tab=vehicles&q=UX-B2-B");
  await expect(page.getByRole("main").getByText(/Sin placas · ID UX-B2-B/)).toBeVisible();
  await expect(page.getByRole("main").getByText(/Sin placas · ID UX-B2-A/)).toHaveCount(0);
  await fits(page);
});

test("M2 · ambas personas cambian los mismos km",async({page})=>{
  const order=await makeOrder("UX-M2","RECEPCION");
  const tab=await page.context().newPage();
  for (const p of [page,tab]) await p.goto(root+"?tab=orders&orderId="+order.id);
  for (const p of [page,tab]) {
    await p.getByLabel("Kilometraje de ingreso").fill(p===page?"150":"120");
    await p.getByRole("button",{name:"Guardar datos del vehículo"}).click();
    if (p===page) await expect(p.getByText("Recepción guardada",{exact:true})).toBeVisible();
  }
  const merge=tab.getByRole("button",{name:/Traer lo guardado/});
  await expect(merge).toBeDisabled();
  await tab.getByLabel(/Datos guardados · 150/).check();
  await merge.click();
  await expect(tab.getByLabel("Kilometraje de ingreso")).toHaveValue("150");
  await tab.close();
});

test("El mecánico prepara trabajo sin acceder a los precios y administración lo recibe",async({page,browser})=>{
  const tech=await browser.newPage({baseURL:new URL(page.url()).origin,viewport:{width:390,height:844}});
  try {
    await login(tech,"mechanic");
    await tech.goto(root+"?tab=orders");
    await tech.getByRole("main").getByText("Preparar cotización sin precios").click();
    await tech.getByLabel("Placas, VIN u otra identificación del auto").fill("TEST000");
    await tech.getByLabel("Trabajo solicitado").fill("Propuesta técnica UX");
    await tech.getByLabel("Descripción",{exact:true}).fill("Ajustar frenos");
    await tech.getByLabel("Unidad",{exact:true}).fill("hora");
    await expect(tech.locator("body")).not.toContainText(/Precio unitario|Costo unitario|Margen/);
    await fits(tech);
    await tech.getByRole("button",{name:"Enviar a revisión interna"}).click();
    await expect(tech.getByRole("status").filter({hasText:"Propuesta técnica UX"})).toBeVisible();
    await page.goto(root+"?tab=quotes");
    await page.getByRole("link",{name:/Propuesta técnica UX/}).click();
    await expect(page.getByRole("main").getByText("1 hora · Ajustar frenos")).toBeVisible();
    await fits(page);
  } finally {await tech.close();}
});

test("P2-22 · llegar al cliente 51 sin desbordar el ancho",async({page})=>{
  await db.customer.createMany({data:Array.from({length:51},(_,i)=>({
    organizationId,name:"Contacto UX22 "+i,phone:"81880000"+String(i).padStart(2,"0"),phoneKey:"81880000"+String(i).padStart(2,"0")
  }))});
  await page.goto(root+"?tab=contacts&q=UX22");
  const total = page.getByRole("main").getByText(/^\d+ . 51 clientes/);
  await expect(total).toHaveText(/^50 /);
  await fits(page);
  await page.getByRole("link",{name:"Siguiente"}).click();
  await expect(total).toHaveText(/^1 /);
  await fits(page);
});

test("P2-23 · deshacer y volver a mis cotizaciones con filtros",async({page})=>{
  const vehicle=await db.workshopVehicle.findFirstOrThrow({where:{organizationId,placas:"TEST000"}});
  await page.goto(root+"/quotes/new?vehicleId="+vehicle.id+"&origin="+encodeURIComponent(root+"?tab=quotes&view=mine&q=UX23"));
  await fillDraft(page,"UX23","180");
  await page.getByRole("button",{name:"Agregar línea"}).click();
  await page.getByRole("button",{name:"Quitar línea"}).first().click();
  await page.getByRole("button",{name:"Deshacer última eliminación"}).click();
  await expect(page.getByLabel("Concepto",{exact:true}).first()).toHaveValue("UX23");
  await page.getByRole("link",{name:"Volver a cotizaciones"}).click();
  await page.getByRole("alertdialog").getByRole("button",{name:"Volver"}).click();
  await expect(page.getByLabel("Concepto",{exact:true}).first()).toHaveValue("UX23");
  await page.getByRole("link",{name:"Volver a cotizaciones"}).click();
  await accept(page);
  await page.waitForURL(/view=mine&q=UX23/);
});

for (const quote of [true,false]) test("B1 · corregir el importe tras perder la respuesta de "+(quote?"cotización":"compra"),async({page})=>{
  const title="UX B1 pérdida";
  if (quote) {
    const vehicle=await db.workshopVehicle.findFirstOrThrow({where:{organizationId,placas:"TEST000"}});
    await page.goto(root+"/quotes/new?vehicleId="+vehicle.id);
    await fillDraft(page,title,"100");
  } else {
    const part=await db.workshopPart.create({data:{organizationId,sku:"B1-PERDIDA",nombre:"AA B1 pérdida",unidad:"pza",costoNeto:100,precioVentaNeto:200}});
    await page.goto(root+"?tab=purchases&view=paid");
    await page.locator("[name=proveedor]").fill(title);
    await page.getByLabel("Refacción",{exact:true}).selectOption(part.id);
  }
  const save=page.getByRole("button",{name:quote?"Guardar borrador":"Guardar compra"});
  await loseReply(page,quote?0:1);
  await save.click(); if(!quote) await accept(page);
  const count=()=>quote?db.workshopQuote.count({where:{organizationId,servicioTitulo:title}}):
    db.workshopPurchase.count({where:{organizationId,proveedor:title}});
  await expect.poll(count).toBe(1);
  const amount=page.getByLabel(quote?"Precio unitario neto":"Costo unitario neto",{exact:true});
  await amount.fill("101");
  await save.click(); if(!quote) await accept(page);
  await expect(page.getByRole("link",{name:"Abrir la guardada"})).toBeVisible();
  await expect(amount).toHaveValue("101");
  expect(await count()).toBe(1);
  await fits(page);
});

test("PANEL-01 · las cinco acciones caben en el teléfono y Atrás regresa al inicio",async({page})=>{
  await page.goto(root+"?tab=panel");
  const main = page.getByRole("main");
  for (const name of ["Recibir un auto","Cotizar","Autorizaciones","En el taller","Cobrar y entregar"]) {
    await main.getByRole("button",{name:new RegExp("^"+name)}).click();
    await expect(main.getByRole("heading",{name,exact:true})).toBeVisible();
    await fits(page);
    await page.goBack();
    await expect(main.getByRole("heading",{name:"¿Qué vas a hacer?"})).toBeVisible();
    await fits(page);
  }
  await main.getByRole("link",{name:"Ver ingresos y órdenes recientes"}).click();
  await expect(main.getByRole("heading",{name:"Ingresos y órdenes recientes"})).toBeVisible();
  await fits(page);
});
