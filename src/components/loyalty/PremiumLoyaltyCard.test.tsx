import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LoyaltyCardFace } from "./LoyaltyCardFace";
import { premiumProgress } from "./PremiumLoyaltyCard";

const props = { topLabel: "Programa", greeting: "Hola, socio", headline: "3 / 10 visitas", current: 3, goal: 10, rewardName: "Beneficio configurado" };
describe("Premium loyalty template", () => {
  it("renders 3/10 as 30%, not a decorative arbitrary fill", () => {
    const html = renderToStaticMarkup(<LoyaltyCardFace {...props} style={{ cardTemplate: "premium" }} />);
    expect(html).toContain('width:30%');
    expect(html).toContain('aria-valuenow="3"');
    expect(html).toContain('aria-valuemax="10"');
    expect(html).toContain("30%");
    expect(html).toContain("Próxima recompensa");
    expect(html).not.toContain("Recompensa disponible");
    expect(html).not.toContain("Black Member");
    expect(html).not.toContain("WOLF");
  });
  it("only claims availability when the server provides an available reward", () => {
    const html = renderToStaticMarkup(<LoyaltyCardFace {...props} lang="en" rewardAvailable style={{ cardTemplate: "premium" }} />);
    expect(html).toContain("Reward available");
    expect(html).toContain("7 visits to go");
  });
  it("shows the new member progress bar for classic without changing premium", () => {
    const html = renderToStaticMarkup(<LoyaltyCardFace {...props} style={{}} />);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('width:30%');
    expect(html).toContain("MIEMBRO");
  });
  it("keeps progress bounded for stale or invalid counters", () => {
    expect(premiumProgress(12,10).percent).toBe(100);
    expect(premiumProgress(-3,10).percent).toBe(0);
    expect(premiumProgress(NaN,10).percent).toBe(0);
    expect(Number.isFinite(premiumProgress(3,0).percent)).toBe(true);
  });
});
