// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg } from "@/test/helpers";

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));
const { GET, DELETE } = await import("./route");

/** Cierre Reventa: una tienda nunca ve ni borra fotos de otra, aunque tenga el ID. */
describe("/api/resale/photos/[id] — aislamiento entre tiendas", () => {
  let orgA = "";
  let orgB = "";
  let photoId = "";
  beforeAll(async () => {
    orgA = (await createTestOrg("Fotos A")).id;
    orgB = (await createTestOrg("Fotos B")).id;
    for (const o of [orgA, orgB]) await prisma.organizationModule.create({ data: { organizationId: o, module: "RESALE", status: "ACTIVE", source: "ADMIN_GRANTED" } });
    const p = await prisma.resaleProduct.create({ data: { organizationId: orgA, sku: "RV-FOTO", title: "Foto privada", quantityOnHand: 1 } });
    const jpg = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#a07050" } }).jpeg().toBuffer();
    photoId = (await prisma.resaleProductPhoto.create({ data: { organizationId: orgA, productId: p.id, contentType: "image/jpeg", bytes: jpg, isCover: true } })).id;
  });
  afterAll(async () => {
    await prisma.resaleProduct.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await cleanupOrg(orgA);
    await cleanupOrg(orgB);
  });
  const params = () => ({ params: Promise.resolve({ id: photoId }) });

  it("la dueña ve su foto y su miniatura", async () => {
    authMock.mockResolvedValue({ user: { id: "u-a", organizationId: orgA, role: "OWNER" } });
    expect((await GET(new Request(`http://x/api/resale/photos/${photoId}`), params())).status).toBe(200);
    const thumb = await GET(new Request(`http://x/api/resale/photos/${photoId}?size=thumb`), params());
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get("Content-Type")).toBe("image/jpeg");
  });

  it("otra tienda recibe 404 (ni foto ni miniatura en caché) y no puede borrarla", async () => {
    authMock.mockResolvedValue({ user: { id: "u-b", organizationId: orgB, role: "OWNER" } });
    expect((await GET(new Request(`http://x/api/resale/photos/${photoId}`), params())).status).toBe(404);
    expect((await GET(new Request(`http://x/api/resale/photos/${photoId}?size=thumb`), params())).status).toBe(404);
    const del = await DELETE(new Request(`http://localhost/api/resale/photos/${photoId}`, { method: "DELETE", headers: { origin: "http://localhost", host: "localhost" } }), params());
    expect([403, 404]).toContain(del.status);
    expect(await prisma.resaleProductPhoto.count({ where: { id: photoId } })).toBe(1);
  });

  it("sin sesión: 401", async () => {
    authMock.mockResolvedValue(null);
    expect((await GET(new Request(`http://x/api/resale/photos/${photoId}`), params())).status).toBe(401);
  });
});
