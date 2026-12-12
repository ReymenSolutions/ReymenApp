import { describe, expect, it } from "vitest";
import { looksLikeJunk, validCheckedOn, validExplanation, validSource } from "./evidence";

describe("evidencia de «más caro que nuevo»", () => {
  it("rechaza texto basura repetido aunque sea largo", () => {
    for (const junk of ["aaaaaaaaaaaaaaaaaaaa", "asdasdasdasdasdasd", "xxxxx xxxxx xxxxx xxxxx", "jjjjjjjjjjjjjjjjjjjjjjjj", "123123123123123", "qwqwqwqwqwqwqwqwqw"]) {
      expect(looksLikeJunk(junk), junk).toBe(true);
      expect(validExplanation(junk), junk).toBe(false);
      expect(validSource(junk), junk).toBe(false);
    }
    expect(validExplanation("agotado agotado agotado agotado agotado")).toBe(false);
  });
  it("acepta fuentes y explicaciones reales", () => {
    expect(validSource("Sephora en línea")).toBe(true);
    expect(validSource("Liverpool")).toBe(true);
    expect(validSource("https://mx.coach.com/bolsa-nolita-19/p")).toBe(true);
    expect(validSource("https://localhost/x")).toBe(false);
    expect(validExplanation("Está agotado en todas las tiendas de Monterrey")).toBe(true);
    expect(validExplanation("Ya no está en la tienda oficial en este color")).toBe(true);
  });
  it("la fecha debe existir, no ser futura y tener a lo más 30 días", () => {
    const now = new Date("2026-12-11T18:00:00Z");
    expect(validCheckedOn("2026-12-11", now)).toBe(true);
    expect(validCheckedOn("2026-11-15", now)).toBe(true);
    expect(validCheckedOn("2026-10-01", now)).toBe(false);
    expect(validCheckedOn("2026-12-25", now)).toBe(false);
    expect(validCheckedOn("2026-02-30", now)).toBe(false);
  });
});
