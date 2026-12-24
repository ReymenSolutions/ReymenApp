import { describe, expect, it, vi } from "vitest";
import { modulesForVertical } from "./vertical";
import { firstNameOf } from "./portal-home";

const findFirst = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { message: { findFirst } } }));
const { getWhatsappConnection } = await import("./whatsapp-connection");

describe("lo que ve un taller", () => {
  it("oculta otros giros solo a los talleres", () => {
    expect(modulesForVertical("Taller mecánico", ["CRM", "WORKSHOP", "REALTY", "FOOD_OPS"])).toEqual(["CRM", "WORKSHOP"]);
    expect(modulesForVertical("other", ["CRM", "WORKSHOP", "REALTY"])).toEqual(["CRM", "WORKSHOP"]);
    expect(modulesForVertical("Restaurante", ["CRM", "FOOD_OPS"])).toEqual(["CRM", "FOOD_OPS"]);
    expect(modulesForVertical("Inmobiliaria", ["CRM", "REALTY"])).toEqual(["CRM", "REALTY"]);
  });
  it("no saluda con el nombre del negocio", () => {
    expect(firstNameOf("Taller Wolf", "Taller Wolf")).toBeNull();
    expect(firstNameOf("Ricardo Pérez", "Taller Wolf")).toBe("Ricardo");
  });
  it("WhatsApp está conectado solo si de verdad ha entrado un mensaje", async () => {
    findFirst.mockResolvedValue(null);
    expect((await getWhatsappConnection("org", null)).state).toBe("disconnected");
    expect((await getWhatsappConnection("org", "8110000000")).state).toBe("unverified");
    findFirst.mockResolvedValue({ createdAt: new Date() });
    expect((await getWhatsappConnection("org", null)).state).toBe("connected");
  });
});
