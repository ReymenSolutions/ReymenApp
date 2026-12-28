// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { cleanupOrg, createTestOrg, createTestUser, fakeSession } from "@/test/helpers";

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const { updateLeadName } = await import("./leads");
const { createNote } = await import("./notes");

/** Cierre Reventa: editar el nombre del contacto y escribir notas conserva espacios y acentos. */
describe("Contacto: editar nombre y notas con espacios", () => {
  let orgA = "";
  let orgB = "";
  let userA = "";
  let userB = "";
  let leadId = "";
  beforeAll(async () => {
    orgA = (await createTestOrg("Renombrar A")).id;
    orgB = (await createTestOrg("Renombrar B")).id;
    userA = (await createTestUser(orgA, "OWNER", "ren-a")).id;
    userB = (await createTestUser(orgB, "OWNER", "ren-b")).id;
    leadId = (await prisma.lead.create({ data: { organizationId: orgA, name: "AnaMaríaPRUEBA", source: "reventa" } })).id;
    const p = await prisma.resaleProduct.create({ data: { organizationId: orgA, sku: "RV-REN", title: "Bolsa", quantityOnHand: 1 } });
    await prisma.resaleInquiry.create({ data: { organizationId: orgA, productId: p.id, leadId, contactName: "AnaMaríaPRUEBA" } });
  });
  afterAll(async () => {
    await prisma.resaleProduct.deleteMany({ where: { organizationId: orgA } });
    await cleanupOrg(orgA);
    await cleanupOrg(orgB);
  });

  it("corrige el nombre con espacios y acentos (también en sus tarjetas de Reventa) y queda auditado", async () => {
    authMock.mockResolvedValue(fakeSession({ id: userA, role: "OWNER", organizationId: orgA }));
    await updateLeadName(leadId, "  Ana​María   PRUEBA R12 ");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).name).toBe("Ana María PRUEBA R12");
    expect((await prisma.resaleInquiry.findFirstOrThrow({ where: { leadId } })).contactName).toBe("Ana María PRUEBA R12");
    expect(await prisma.auditLog.count({ where: { organizationId: orgA, action: "lead.rename", resourceId: leadId } })).toBe(1);
  });

  it("las notas conservan espacios internos, acentos y saltos de línea", async () => {
    authMock.mockResolvedValue(fakeSession({ id: userA, role: "OWNER", organizationId: orgA }));
    const r = await createNote({ leadId, content: "Quiere la bolsa café.\nPasa el sábado  en la tarde" });
    expect((await prisma.note.findUniqueOrThrow({ where: { id: r.noteId } })).content).toBe("Quiere la bolsa café.\nPasa el sábado en la tarde");
  });

  it("otra tienda no puede renombrar el contacto", async () => {
    authMock.mockResolvedValue(fakeSession({ id: userB, role: "OWNER", organizationId: orgB }));
    await expect(updateLeadName(leadId, "Hackeado")).rejects.toThrow(/no encontrado/i);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).name).toBe("Ana María PRUEBA R12");
  });
});
