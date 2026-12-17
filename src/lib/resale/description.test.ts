import { describe, expect, it } from "vitest";
import { templateDescription, type DescriptionFacts } from "./description";
import { buildListingText } from "./marketplace";
import { extractAmounts } from "./validator";

const f: DescriptionFacts = { title: "Bolsa Nolita 19", brand: "Coach", model: null, variant: "Negra", condition: "NUEVO_CON_ETIQUETA", description: "Bolsa café.\n\nTiene correa larga.", accessories: null, defects: null, authenticityVerified: false };

describe("templateDescription", () => {
  it("conserva el cuerpo y deja que el texto de Marketplace agregue el precio actual", () => {
    for (let i = 0; i < 4; i++) {
      const description = templateDescription(f, i);
      expect(description).toContain(f.description);
      expect(extractAmounts(description)).toEqual([]);
      const listing = buildListingText({ ...f, description }, "2999");
      expect(listing.title).toBe("Coach Bolsa Nolita 19 Negra");
      expect(extractAmounts(listing.description)).toEqual([2999]);
    }
  });

  it("las variantes cambian la redacción", () => {
    expect(new Set([0, 1, 2, 3].map((i) => templateDescription(f, i))).size).toBe(4);
  });
  it("reemplaza el cierre generado anteriormente", () => {
    const first = templateDescription(f);
    const second = templateDescription({ ...f, description: first }, 1);
    expect(second).toContain(f.description);
    expect(second).not.toContain("Escríbeme si quieres más fotos.");
    expect(second).toContain("Mándame mensaje si tienes alguna pregunta.");
  });

});
