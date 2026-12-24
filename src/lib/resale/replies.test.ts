import { describe, expect, it } from "vitest";
import { dec } from "./pricing";
import { draftReplies } from "./replies";
import { validateCustomerMessage } from "./validator";

const approved = { listPrice: dec(2999), floorPrice: dec(2899), steps: [dec(2949)] };
const base = { title: "Coach Nolita 19", approved, available: 1 };
const ctx = { productStatus: "DISPONIBLE", available: 1, approved: { listPrice: 2999, floorPrice: 2899, steps: [2949] }, unitCost: 2750 };

describe("draftReplies", () => {
  it("disponible y precio usan el publicado", () => {
    const r = draftReplies("DISPONIBLE", base);
    expect(r.drafts[0].body).toContain("$2,999");
    expect(validateCustomerMessage(r.drafts[0].body, ctx).ok).toBe(true);
  });

  it("oferta entre piso y escalón: aceptar primero, contraoferta con escalón y nunca un rechazo (ronda 8)", () => {
    const r = draftReplies("OFERTA", { ...base, offer: dec(2900) });
    expect(r.escalate).toBe(false);
    expect(r.drafts.map((d) => d.kind)).toEqual(["ACEPTAR", "CONTRAOFERTA"]);
    expect(r.drafts[0].body).toContain("$2,900");
    expect(r.drafts[1].body).toContain("$2,949");
    expect(r.drafts.map((d) => d.body).join(" ")).not.toMatch(/no me es posible/);
    expect(validateCustomerMessage(r.drafts[0].body, { ...ctx, customerOffer: 2900 }).ok).toBe(true);
    expect(validateCustomerMessage(r.drafts[1].body, ctx).ok).toBe(true);
  });

  it("oferta debajo del piso: escala y nunca menciona el piso", () => {
    const r = draftReplies("OFERTA", { ...base, offer: dec(2500) });
    expect(r.escalate).toBe(true);
    // Ronda 8: contraofertar (principal) o rechazar; nunca aceptar.
    expect(r.drafts.map((d) => d.kind)).toEqual(["CONTRAOFERTA", "RECHAZAR"]);
    for (const d of r.drafts) {
      expect(d.body).not.toContain("2,899");
      expect(d.body).not.toMatch(/lo menos/i);
      expect(validateCustomerMessage(d.body, ctx).ok).toBe(true);
    }
  });

  it("sin precio aprobado no hay borrador y escala", () => {
    const r = draftReplies("PRECIO", { ...base, approved: null });
    expect(r.drafts).toHaveLength(0);
    expect(r.escalate).toBe(true);
  });

  it("no disponible no ofrece precio", () => {
    const r = draftReplies("DISPONIBLE", { ...base, available: 0 });
    expect(r.drafts[0].body).not.toMatch(/\$/);
  });
});
