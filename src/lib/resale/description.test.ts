import { describe, expect, it } from "vitest";
import { templateDescription, type DescriptionFacts } from "./description";
import { extractAmounts, validateCustomerMessage } from "./validator";

const f: DescriptionFacts = { title: "Bolsa Nolita 19", brand: "Coach", variant: "Negra", condition: "NUEVO_CON_ETIQUETA", description: null, accessories: "correa larga", defects: null, authenticityVerified: false, listPrice: "2999" };
const ctx = { productStatus: "DISPONIBLE", available: 1, approved: { listPrice: 2999, floorPrice: 2899, steps: [] }, unitCost: 2750 };

describe("templateDescription", () => {
  it("cada variante es breve, menciona producto y precio, y pasa el validador", () => {
    for (let i = 0; i < 4; i++) {
      const t = templateDescription(f, i);
      expect(t.length).toBeLessThanOrEqual(420);
      expect(t).toContain("Coach Bolsa Nolita 19 Negra");
      expect(t).toContain("$2,999");
      expect(extractAmounts(t)).toEqual([2999]);
      expect(validateCustomerMessage(t, ctx).ok, t).toBe(true);
      expect(t).not.toMatch(/original|garantiz|envío|2,899|2,750/i);
    }
  });

  it("las variantes cambian la redacción", () => {
    expect(new Set([0, 1, 2, 3].map((i) => templateDescription(f, i))).size).toBe(4);
  });

  it("incluye accesorios y defectos cuando existen", () => {
    const t = templateDescription({ ...f, defects: "raspón en una esquina" });
    expect(t).toContain("Incluye correa larga.");
    expect(t).toContain("Detalle: raspón en una esquina.");
  });
});
