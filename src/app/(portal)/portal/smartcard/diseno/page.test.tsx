// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "u", organizationId: "o", role: "OWNER" } }) }));
vi.mock("@/lib/i18n-server", () => ({ getServerLang: async () => "es" }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, redirect: () => { throw new Error("NEXT_REDIRECT"); } }));

const { default: Page } = await import("./page");

describe("galería del diseño de SmartCard", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("no existe fuera del ambiente de prueba", async () => {
    vi.stubEnv("REYMEN_ENV", "");
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("en prueba muestra las 4 variantes con el perfil ficticio", async () => {
    vi.stubEnv("REYMEN_ENV", "test");
    const html = renderToStaticMarkup(await Page());
    for (const name of ["Minimal · claro morado", "Dark · oscuro cyan", "Corporate · claro azul", "Real Estate · claro beige"]) expect(html).toContain(name);
    expect((html.match(/Nombre de Ejemplo/g) || []).length).toBe(4);
    expect(html).toContain("Plantilla personalizada · Taller Wolf");
    expect(html).toContain("Cómo llegar");
  });
});
