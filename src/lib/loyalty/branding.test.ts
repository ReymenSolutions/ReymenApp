import { describe, expect, it } from "vitest";
import { loyaltyBranding, WOLF_LOYALTY_STYLE } from "./branding";
import { cardStyle, contrast } from "./card-style";

describe("Wolf loyalty identity", () => {
  it("applies only to the exact organization slug, never a similar business name", () => {
    for (const slug of ["wolf", "taller-wolf-otra", "otra-empresa"]) {
      const theme = { cardColor: null, cardAccent: null };
      const brand = loyaltyBranding({ slug }, theme);
      expect(brand.wolf).toBe(false);
      expect(brand.theme).toBe(theme);
      expect(brand.logoUrl).toBeNull();
    }
  });
  it("provides the official logo and legible black/red defaults for Wolf", () => {
    const brand = loyaltyBranding({ slug: "taller-wolf" }, {});
    expect(brand.theme).toEqual(WOLF_LOYALTY_STYLE);
    expect(brand.logoUrl).toBe("/taller-wolf-logo-transparente.webp");
    const style = cardStyle(brand.theme);
    expect(contrast(style.base, style.text)).toBeGreaterThan(4.5);
    expect(contrast(style.accent, style.onAccent)).toBeGreaterThan(4.5);
  });
  it("preserves the organization logo and saved program customization", () => {
    const theme = { cardColor: "#123456", cardAccent: "#ABCDEF", cardIcon: "star" };
    const brand = loyaltyBranding({ slug: "taller-wolf", logoUrl: "/custom.png" }, theme);
    expect(brand.theme).toEqual({ ...theme, cardTemplate: "premium" });
    expect(brand.logoUrl).toBe("/custom.png");
  });
});

it("allows Wolf to explicitly keep classic and other businesses to opt into premium", () => {
  expect(loyaltyBranding({ slug: "taller-wolf" }, { cardTemplate: "classic" }).theme.cardTemplate).toBe("classic");
  expect(loyaltyBranding({ slug: "other" }, { cardTemplate: "premium" }).theme.cardTemplate).toBe("premium");
});

it("replaces the known black-matte Wolf asset only for premium, without touching other logos", () => {
  expect(loyaltyBranding({ slug: "taller-wolf", logoUrl: "/taller-wolf-logo-limpio.png" }, {}).logoUrl).toBe("/taller-wolf-logo-transparente.webp");
  expect(loyaltyBranding({ slug: "taller-wolf" }, { cardTemplate: "classic" }).logoUrl).toBe("/taller-wolf-logo-limpio.png");
  expect(loyaltyBranding({ slug: "other", logoUrl: "/custom.png" }, { cardTemplate: "premium" }).logoUrl).toBe("/custom.png");
});
