// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg } from "@/test/helpers";
import { loadPanelBoard } from "./panel-board";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const now = new Date();
const hours = (n: number) => new Date(now.getTime() - n * 3_600_000);

describe("panel del taller", () => {
  let orgA: { id: string }, orgB: { id: string };
  let userId: string, serial = 0;

  async function car(organizationId: string, placas: string, createdAt = hours(1)) {
    const phoneKey = "81" + String(++serial).padStart(8, "0");
    const customer = await prisma.customer.create({ data: { organizationId, name: "Cliente " + placas, phone: "+52" + phoneKey, phoneKey } });
    return prisma.workshopVehicle.create({ data: { organizationId, customerId: customer.id, marca: "Nissan", modelo: "Versa", anio: 2020, placas, createdAt } });
  }
  async function quote(organizationId: string, placas: string, estado: "ENVIADA" | "CONVERTIDA", enviadaEn = hours(2)) {
    const v = await car(organizationId, placas);
    return prisma.workshopQuote.create({ data: { organizationId, customerId: v.customerId, vehicleId: v.id, folio: "Q-" + placas, servicioTitulo: "Frenos", estado, subtotalNeto: 100, iva: 16, total: 116, creadoPorId: userId, enviadaEn } });
  }
  async function order(organizationId: string, placas: string, estado: "RECEPCION" | "LISTA_PARA_ENTREGA" | "ENTREGADA", saldo: number) {
    const q = await quote(organizationId, placas, "CONVERTIDA");
    return prisma.workshopWorkOrder.create({ data: { organizationId, folio: "O-" + placas, quoteId: q.id, customerId: q.customerId, vehicleId: q.vehicleId, estado, saldo, kilometrajeIngreso: 100, listaEn: estado === "RECEPCION" ? null : hours(3) } });
  }

  beforeAll(async () => {
    orgA = await createTestOrg("Panel A"); orgB = await createTestOrg("Panel B");
    for (const o of [orgA, orgB]) await prisma.organizationModule.create({ data: { organizationId: o.id, module: "WORKSHOP", status: "ACTIVE", source: "ADMIN_GRANTED" } });
    userId = (await prisma.user.create({ data: { organizationId: orgA.id, email: `panel-${orgA.id}@test.local`, name: "Dueño", passwordHash: "x", role: "OWNER" } })).id;
    auth.mockResolvedValue({ user: { id: userId, organizationId: orgA.id, role: "OWNER" } });
    await car(orgA.id, "NUEVO1"); await car(orgA.id, "VIEJO1", hours(24 * 31));
    await quote(orgA.id, "ENVIA1", "ENVIADA"); await quote(orgA.id, "VENCE1", "ENVIADA", hours(24 * 14));
    await order(orgA.id, "RECEP1", "RECEPCION", 116); await order(orgA.id, "LISTA1", "LISTA_PARA_ENTREGA", 116); await order(orgA.id, "CERRA1", "ENTREGADA", 0);
    await car(orgB.id, "AJENO1"); await order(orgB.id, "AJENO2", "LISTA_PARA_ENTREGA", 116);
  });

  afterAll(async () => {
    for (const o of [orgA, orgB].filter(Boolean)) {
      const where = { organizationId: o.id };
      await prisma.workshopWorkOrder.deleteMany({ where }); await prisma.workshopQuote.deleteMany({ where });
      await prisma.workshopVehicle.deleteMany({ where }); await prisma.organizationModule.deleteMany({ where: { ...where, module: "WORKSHOP" } });
      await prisma.customer.deleteMany({ where }); await cleanupOrg(o.id);
    }
  });

  it("pone cada auto en un solo lugar y no mezcla talleres", async () => {
    const board = await loadPanelBoard(prisma, orgA.id, "America/Monterrey", now, true);
    expect(board.quote.rows.map((r) => r.plate)).toEqual(["NUEVO1"]);
    expect(board.approve.rows.map((r) => r.plate)).toEqual(["VENCE1", "ENVIA1"]);
    expect(board.approve.expiring).toBe(1);
    expect(board.shop.rows.map((r) => [r.plate, r.stage, r.missing])).toEqual([["RECEP1", 0, "intake"]]);
    expect(board.collect.rows.map((r) => [r.plate, r.balance])).toEqual([["LISTA1", "116.00"]]);
    expect([board.quote.count, board.approve.count, board.shop.count, board.collect.count]).toEqual([1, 2, 1, 1]);
    expect(JSON.stringify(board)).not.toContain("AJENO");
  });

  it("la búsqueda de recepción solo encuentra autos propios y avisa si ya hay orden abierta", async () => {
    const { searchWorkshopVehicles } = await import("@/actions/workshop");
    expect(await searchWorkshopVehicles("AJENO")).toEqual([]);
    expect(await searchWorkshopVehicles("nue-vo1")).toMatchObject([{ plate: "NUEVO1", orderId: null }]);
    expect((await searchWorkshopVehicles("RECEP1"))[0].orderId).toBeTruthy();
    expect((await searchWorkshopVehicles("CERRA1"))[0].orderId).toBeNull();
  });
});
