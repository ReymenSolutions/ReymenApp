import { describe, expect, it } from "vitest";
import { charmDown, checkApproval, dec, ladderBetween, profitAt, suggestPrice, type PricingInput } from "./pricing";

const now = new Date("2026-12-11T12:00:00Z");
const settings = { minProfitMxn: 149, evidenceDaysFashion: 14, evidenceDaysStable: 30 };

// Spec §6.5: Coach Nolita 19, costo $2,750, precio nuevo informado por Reynol ≈ $3,200.
const coach: PricingInput = {
  unitCost: 2750,
  condition: "NUEVO_CON_ETIQUETA",
  categoryKind: "MODA_MARCA",
  identificationConfirmed: true,
  identificationConfidence: null,
  evidence: [{ sourceType: "USUARIO", observedPrice: 3200, condition: "NUEVO_CON_ETIQUETA", observedAt: new Date("2026-12-10T12:00:00Z"), isSoldPrice: false }],
  settings,
  now,
};

describe("charmDown", () => {
  it("baja a terminación 49/99 sin subir el valor", () => {
    expect(charmDown(dec(2880)).toNumber()).toBe(2849);
    expect(charmDown(dec(3000)).toNumber()).toBe(2999);
    expect(charmDown(dec(2999)).toNumber()).toBe(2999);
    expect(charmDown(dec(455)).toNumber()).toBe(449);
    expect(charmDown(dec(7)).toNumber()).toBe(7);
  });
});

describe("suggestPrice — Coach Nolita 19", () => {
  const r = suggestPrice(coach);

  it("sugerencia válida en un toque: publicado $2,999 y piso $2,899 (publicado >= piso >= costo + mínimo)", () => {
    expect(r.newPriceReference?.toNumber()).toBe(3200);
    expect(r.marketCeiling?.toNumber()).toBe(2880);
    expect(r.profitableFloor?.toNumber()).toBe(2899);
    expect(r.suggestedListPrice?.toNumber()).toBe(2999);
    expect(r.suggestedFloorPrice?.toNumber()).toBe(2899);
    expect(r.suggestedListPrice!.gte(r.suggestedFloorPrice!)).toBe(true);
    expect(r.suggestedListPrice!.lte(r.newPriceReference!)).toBe(true);
    expect(r.negotiationSteps.map((d) => d.toNumber())).toEqual([2949]);
  });

  it("explica que para ganar el mínimo publica arriba del típico de reventa", () => {
    expect(r.flags).toContain("MARGEN_INSUFICIENTE");
    expect(r.flags).toContain("MARGEN_DELGADO");
  });

  it("revisión 11-dic: ganancia mínima $150 → $2,999 / $2,900, nunca piso mayor que publicado", () => {
    const x = suggestPrice({ ...coach, settings: { ...settings, minProfitMxn: 150 } });
    expect(x.suggestedListPrice?.toNumber()).toBe(2999);
    expect(x.suggestedFloorPrice?.toNumber()).toBe(2900);
  });

  it("revisión 11-dic: sérum costo $199, nueva $349, mínimo $150 → $349 / $349 (no $309 / $349)", () => {
    const x = suggestPrice({ ...coach, unitCost: 199, categoryKind: "ESTABLE", settings: { ...settings, minProfitMxn: 150 }, evidence: [{ ...coach.evidence[0], sourceType: "TIENDA_OFICIAL", observedPrice: 349 }] });
    expect(x.suggestedListPrice?.toNumber()).toBe(349);
    expect(x.suggestedFloorPrice?.toNumber()).toBe(349);
    expect(x.suggestedListPrice!.gte(x.suggestedFloorPrice!)).toBe(true);
  });

  it("si ni a precio de nueva alcanza el mínimo, no sugiere y lo explica", () => {
    const x = suggestPrice({ ...coach, unitCost: 3150, settings: { ...settings, minProfitMxn: 150 } });
    expect(x.suggestedListPrice).toBeNull();
    expect(x.flags).toContain("SIN_MARGEN_POSIBLE");
  });

  it("propiedad: en cualquier combinación, si hay sugerencia cumple publicado >= piso >= costo + mínimo y <= nueva", () => {
    for (const cost of [50, 75, 199, 900, 1500, 2750, 3000]) {
      for (const min of [0, 40, 150, 500]) {
        for (const nueva of [130, 349, 1200, 3200, 3450]) {
          const x = suggestPrice({ ...coach, unitCost: cost, settings: { ...settings, minProfitMxn: min }, evidence: [{ ...coach.evidence[0], sourceType: "TIENDA_OFICIAL", observedPrice: nueva }] });
          if (!x.suggestedListPrice) continue;
          expect(x.suggestedFloorPrice, `${cost}/${min}/${nueva}`).not.toBeNull();
          expect(x.suggestedListPrice.gte(x.suggestedFloorPrice!), `${cost}/${min}/${nueva}`).toBe(true);
          expect(x.suggestedFloorPrice!.gte(cost + min), `${cost}/${min}/${nueva}`).toBe(true);
          expect(x.suggestedListPrice.lte(nueva), `${cost}/${min}/${nueva}`).toBe(true);
        }
      }
    }
  });

  it("con solo el precio informado por la usuaria la confianza es MEDIA (por confirmar)", () => {
    expect(r.confidence).toBe("MEDIA");
    expect(r.verified).toBe(false);
  });

  it("rechaza $3,899 por superar el precio nuevo comparable, aun con motivo (solo pasa con escasez documentada)", () => {
    const c = checkApproval({ listPrice: 3899, floorPrice: 3800, overrideReason: "Así la quiero", confirmedManual: true }, r);
    expect(c.ok).toBe(false);
    expect(c.blocking).toContain("ARRIBA_DEL_PRECIO_NUEVO");
    expect(checkApproval({ listPrice: 3899, floorPrice: 3800, scarcityNote: "Agotada en tienda oficial y Liverpool", confirmedManual: true }, r).ok).toBe(true);
  });

  it("permite $2,999 / $2,899 (arriba del techo, motivo opcional) con confirmación", () => {
    expect(checkApproval({ listPrice: 2999, floorPrice: 2899, confirmedManual: true }, r).ok).toBe(true);
    expect(checkApproval({ listPrice: 2999, floorPrice: 2899, overrideReason: "x" }, r).ok).toBe(false); // MEDIA: falta confirmar
    const c = checkApproval({ listPrice: 2999, floorPrice: 2899, steps: [2949], overrideReason: "Precio nuevo confirmado en tienda; margen mínimo", confirmedManual: true }, r);
    expect(c.ok).toBe(true);
    expect(c.overridable).toEqual(["ARRIBA_DEL_TECHO"]);
    expect(profitAt(2999, 2750).toNumber()).toBe(249);
    expect(profitAt(2899, 2750).toNumber()).toBe(149);
    expect(ladderBetween(dec(2999), dec(2899)).map((d) => d.toNumber())).toEqual([2949]);
  });
});

describe("suggestPrice — reglas de evidencia", () => {
  it("sin evidencia: INSUFICIENTE y sin sugerencia", () => {
    const r = suggestPrice({ ...coach, evidence: [] });
    expect(r.confidence).toBe("INSUFICIENTE");
    expect(r.suggestedListPrice).toBeNull();
    expect(r.flags).toContain("SIN_EVIDENCIA");
  });

  it("variante no confirmada: INSUFICIENTE", () => {
    const r = suggestPrice({ ...coach, identificationConfirmed: false, identificationConfidence: 0.6 });
    expect(r.confidence).toBe("INSUFICIENTE");
    expect(r.flags).toContain("VARIANTE_NO_IDENTIFICADA");
  });

  it("evidencia vencida (moda > 14 días) no se usa", () => {
    const r = suggestPrice({ ...coach, evidence: [{ ...coach.evidence[0], observedAt: new Date("2026-11-01T00:00:00Z") }] });
    expect(r.flags).toContain("EVIDENCIA_VENCIDA");
    expect(r.suggestedListPrice).toBeNull();
  });

  it("mayoreo o réplica no cuentan como comparable equivalente", () => {
    const r = suggestPrice({ ...coach, evidence: [{ ...coach.evidence[0], differences: ["REPLICA"] }] });
    expect(r.flags).toContain("EVIDENCIA_NO_EQUIVALENTE");
    expect(r.newPriceReference).toBeNull();
  });

  it("precio tachado se ignora si hay precio vigente", () => {
    const r = suggestPrice({
      ...coach,
      evidence: [
        { ...coach.evidence[0], sourceType: "TIENDA_OFICIAL", observedPrice: 4500, differences: ["PRECIO_TACHADO"] },
        { ...coach.evidence[0], sourceType: "TIENDA_OFICIAL", observedPrice: 3200 },
      ],
    });
    expect(r.newPriceReference?.toNumber()).toBe(3200);
    expect(r.confidence).toBe("ALTA");
  });

  it("sin ganancia mínima el piso es el costo (nunca vender con pérdida)", () => {
    const r = suggestPrice({ ...coach, unitCost: 1500, settings: { ...settings, minProfitMxn: null } });
    expect(r.profitableFloor?.toNumber()).toBe(1500);
    expect(r.suggestedListPrice?.toNumber()).toBe(2849);
    expect(r.suggestedFloorPrice?.toNumber()).toBe(1500);
  });

  it("ganancia mínima por producto distinta: jabón de $75 a $130 y bolsa de $2,750 a $2,999", () => {
    const soap = suggestPrice({ ...coach, unitCost: 75, categoryKind: "ESTABLE", settings: { ...settings, minProfitMxn: 40 }, evidence: [{ ...coach.evidence[0], sourceType: "TIENDA_OFICIAL", observedPrice: 150 }] });
    expect(soap.suggestedListPrice?.toNumber()).toBe(129);
    expect(soap.suggestedFloorPrice?.toNumber()).toBe(115);
    const bag = suggestPrice({ ...coach, settings: { ...settings, minProfitMxn: 149 }, evidence: [{ ...coach.evidence[0], sourceType: "TIENDA_OFICIAL", observedPrice: 3450 }] });
    expect(bag.suggestedListPrice?.toNumber()).toBe(3099);
    expect(bag.suggestedFloorPrice?.toNumber()).toBe(2899);
  });

  it("un precio de nueva absurdo frente al costo se marca y no se sugiere (ej. 32 en vez de 3,200)", () => {
    const r = suggestPrice({ ...coach, evidence: [{ ...coach.evidence[0], sourceType: "TIENDA_OFICIAL", observedPrice: 32 }] });
    expect(r.flags).toContain("PRECIO_SOSPECHOSO");
    expect(r.confidence).toBe("BAJA");
    expect(r.suggestedListPrice).toBeNull();
  });

  it("con margen suficiente sugiere publicado, piso y escalón", () => {
    const r = suggestPrice({ ...coach, unitCost: 1500, evidence: [{ ...coach.evidence[0], sourceType: "TIENDA_OFICIAL" }] });
    expect(r.suggestedListPrice?.toNumber()).toBe(2849);
    expect(r.suggestedFloorPrice?.toNumber()).toBe(1649);
    expect(r.negotiationSteps.map((d) => d.toNumber())).toEqual([2249]);
    expect(r.flags).not.toContain("MARGEN_DELGADO");
  });

  it("vendidos en Marketplace limitan el techo", () => {
    const r = suggestPrice({
      ...coach,
      condition: "USADO_EXCELENTE",
      unitCost: 1000,
      evidence: [
        { ...coach.evidence[0], sourceType: "TIENDA_OFICIAL" },
        { sourceType: "MARKETPLACE_VENDIDO", observedPrice: 2000, condition: "USADO_EXCELENTE", observedAt: now, isSoldPrice: true },
        { sourceType: "MARKETPLACE_VENDIDO", observedPrice: 2100, condition: "USADO_EXCELENTE", observedAt: now, isSoldPrice: true },
      ],
    });
    // techo por estado 0.7 × 3200 = 2240; máximo vendido 2100 → techo 2100
    expect(r.marketCeiling?.toNumber()).toBe(2100);
    expect(r.suggestedListPrice?.toNumber()).toBe(2099);
  });

  it("precio manual exige confirmación explícita", () => {
    const r = suggestPrice({ ...coach, unitCost: 100, evidence: [] });
    expect(checkApproval({ listPrice: 500, floorPrice: 400 }, r).ok).toBe(false);
    const c = checkApproval({ listPrice: 500, floorPrice: 400, confirmedManual: true }, r);
    expect(c.ok).toBe(true);
    expect(c.manual).toBe(true);
  });

  it("piso mayor que publicado nunca se aprueba", () => {
    const r = suggestPrice(coach);
    expect(checkApproval({ listPrice: 2500, floorPrice: 2600, overrideReason: "x" }, r).blocking).toContain("PISO_MAYOR_QUE_PUBLICADO");
  });
});
