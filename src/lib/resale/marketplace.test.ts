import { describe, expect, it } from "vitest";
import { buildListingText, parseMarketplaceUrl } from "./marketplace";

describe("parseMarketplaceUrl", () => {
  it("acepta enlaces de Marketplace y normaliza", () => {
    expect(parseMarketplaceUrl("https://www.facebook.com/marketplace/item/1234567890/?ref=share")).toEqual({ externalId: "1234567890", url: "https://www.facebook.com/marketplace/item/1234567890/" });
    expect(parseMarketplaceUrl("https://m.facebook.com/marketplace/item/98765432101")?.externalId).toBe("98765432101");
  });
  it("rechaza otros dominios y rutas", () => {
    expect(parseMarketplaceUrl("https://evil.com/marketplace/item/1234567890")).toBeNull();
    expect(parseMarketplaceUrl("https://facebook.com.evil.com/marketplace/item/1234567890")).toBeNull();
    expect(parseMarketplaceUrl("http://www.facebook.com/marketplace/item/1234567890")).toBeNull();
    expect(parseMarketplaceUrl("https://www.facebook.com/profile.php?id=1")).toBeNull();
  });
});

describe("buildListingText", () => {
  it("usa solo datos confirmados y precio publicado", () => {
    const t = buildListingText({ title: "Bolsa Nolita 19", brand: "Coach", model: null, variant: "Negra", condition: "NUEVO_CON_ETIQUETA", description: null, defects: null, accessories: "Correa" }, "2999");
    expect(t.title).toBe("Coach Bolsa Nolita 19 Negra");
    expect(t.description).toContain("Nuevo con etiqueta");
    expect(t.description).toContain("$2,999");
    expect(t.description).not.toMatch(/piso|costo|ganancia|original|envío/i);
  });
  it("omits private amounts from free-text fields and keeps the published price", () => {
    const listing = buildListingText({ title: "Bolsa", brand: null, model: null, variant: null, condition: "DESCONOCIDO", description: "Me costó $900. Piso $1,100.", defects: "Cierre desgastado.", accessories: null }, "1420");
    expect(listing).toMatchObject({ omitted: true, description: "Detalles: Cierre desgastado.\nPrecio: $1,420\nPregunta por disponibilidad." });
  });

  it("conserva medidas de tres dígitos y excluye montos marcados", () => {
    const item = { title: "Bolsa", brand: null, model: null, variant: null, condition: "DESCONOCIDO", description: "Correa ajustable de 120 cm.", defects: null, accessories: "Precio anterior $ 900" };
    const listing = buildListingText(item, "1420");
    expect(listing.description).toBe("Correa ajustable de 120 cm.\nPrecio: $1,420\nPregunta por disponibilidad.");
    expect(listing.omitted).toBe(true);
  });

});
