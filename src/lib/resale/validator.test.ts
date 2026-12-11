import { describe, expect, it } from "vitest";
import { extractAmounts, validateCustomerMessage, type ValidationContext } from "./validator";

const ctx: ValidationContext = {
  productStatus: "DISPONIBLE",
  available: 1,
  approved: { listPrice: 2999, floorPrice: 2899, steps: [2949] },
  unitCost: 2750,
};

describe("extractAmounts", () => {
  it("reconoce formatos comunes", () => {
    expect(extractAmounts("Está en $2,999")).toEqual([2999]);
    expect(extractAmounts("te la dejo en 2,949 pesos")).toEqual([2949]);
    expect(extractAmounts("2 mil 900 y es tuya")).toEqual([2900]);
    expect(extractAmounts("dos mil")).toEqual([2000]);
    expect(extractAmounts("2.9k")).toEqual([2900]);
    expect(extractAmounts("$2,999.00")).toEqual([2999]);
    expect(extractAmounts("talla 7, quedan 2")).toEqual([]);
  });
});

describe("validateCustomerMessage", () => {
  it("acepta publicado y escalón aprobados", () => {
    expect(validateCustomerMessage("Hola, sí está disponible en $2,999.", ctx).ok).toBe(true);
    expect(validateCustomerMessage("Te la puedo dejar en $2,949.", ctx).ok).toBe(true);
  });

  it("bloquea montos fuera de la escalera", () => {
    const r = validateCustomerMessage("Te la dejo en 2,500", ctx);
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain("MONTO_NO_PERMITIDO");
  });

  it("nunca deja salir costo ni piso", () => {
    expect(validateCustomerMessage("A mí me costó $2,750", ctx).reasons).toContain("MENCIONA_COSTO");
    expect(validateCustomerMessage("Lo menos son $2,899", ctx).reasons).toContain("MENCIONA_PISO");
    expect(validateCustomerMessage("Mi precio piso es ese", ctx).reasons).toContain("MENCIONA_PISO");
    expect(validateCustomerMessage("Casi no le gano nada", ctx).reasons).toContain("MENCIONA_GANANCIA");
  });

  it("acepta la oferta del cliente si es ≥ piso (aunque sea el piso)", () => {
    expect(validateCustomerMessage("Va, en $2,899 es tuya.", { ...ctx, customerOffer: 2899 }).ok).toBe(true);
    expect(validateCustomerMessage("Va, en $2,800 es tuya.", { ...ctx, customerOffer: 2800 }).ok).toBe(false);
  });

  it("no ofrece productos no disponibles ni sin precio", () => {
    expect(validateCustomerMessage("Sí, en $2,999", { ...ctx, productStatus: "APARTADO" }).reasons).toContain("PRODUCTO_NO_DISPONIBLE");
    expect(validateCustomerMessage("Sí, en $2,999", { ...ctx, approved: null }).reasons).toContain("SIN_PRECIO_APROBADO");
  });

  it("bloquea promesas y códigos", () => {
    for (const msg of ["Autenticidad garantizada", "Envío gratis", "Entrega inmediata", "Te la aparto sin límite", "Pago confirmado, gracias", "Pásame el código de verificación"]) {
      expect(validateCustomerMessage(msg, ctx).ok, msg).toBe(false);
    }
    expect(validateCustomerMessage("Te la aparto hasta mañana", ctx).ok).toBe(false);
    expect(validateCustomerMessage("Queda apartada hasta mañana a las 6 pm", { ...ctx, productStatus: "DISPONIBLE", allowReservationTalk: true }).ok).toBe(true);
  });
});
