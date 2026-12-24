// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestUser, fakeSession } from "@/test/helpers";

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const { simulateResaleHoldExpiry } = await import("./resale");
const inv = await import("@/lib/resale/inventory");

/** Ronda 13: simular vencimiento solo existe en el ambiente de prueba y deja todo como un vencimiento real. */
describe("simulateResaleHoldExpiry", () => {
  let orgId = "";
  let userId = "";
  beforeAll(async () => {
    orgId = (await createTestOrg("Simular vencido")).id;
    userId = (await createTestUser(orgId, "OWNER", "sim")).id;
    await prisma.organizationModule.create({ data: { organizationId: orgId, module: "RESALE", status: "ACTIVE", source: "ADMIN_GRANTED" } });
    authMock.mockResolvedValue(fakeSession({ id: userId, role: "OWNER", organizationId: orgId }));
  });
  afterAll(async () => {
    delete process.env.REYMEN_ENV;
    await prisma.resaleProduct.deleteMany({ where: { organizationId: orgId } });
    await cleanupOrg(orgId);
  });

  it("fuera de prueba no hace nada; en prueba vence el apartado y libera la pieza", async () => {
    const a = { orgId, userId };
    const p = await inv.createProduct(a, { title: "Bolsa vence", quantity: 1, unitCost: "900", minProfitMxn: "100", identificationConfirmed: true });
    await inv.approvePrice(a, p.id, { listPrice: "1250", floorPrice: "1000", confirmedManual: true });
    const h = await inv.reserveProduct(a, { productId: p.id, agreedPrice: "1250", contactName: "Lupe", idempotencyKey: "k_simulate_01" });
    const { version } = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id }, select: { version: true } });
    delete process.env.REYMEN_ENV;
    await expect(simulateResaleHoldExpiry(h.reservation.id, p.id, version)).rejects.toThrow(/ambiente de prueba/);
    process.env.REYMEN_ENV = "test";
    await expect(simulateResaleHoldExpiry(h.reservation.id, p.id, version - 1)).resolves.toMatchObject({ conflict: { kind: "product", version } });
    await simulateResaleHoldExpiry(h.reservation.id, p.id, version);
    expect((await prisma.resaleReservation.findUniqueOrThrow({ where: { id: h.reservation.id } })).status).toBe("VENCIDO");
    const prod = await prisma.resaleProduct.findUniqueOrThrow({ where: { id: p.id } });
    expect([prod.quantityReserved, prod.status]).toEqual([0, "DISPONIBLE"]);
  });
});
