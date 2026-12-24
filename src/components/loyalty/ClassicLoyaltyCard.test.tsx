import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LoyaltyCardFace } from "./LoyaltyCardFace";
import { LoyaltyBusinessFooter } from "./LoyaltyBusinessFooter";
const base = { topLabel: "Programa 1", businessName: "Tu Negocio", greeting: "Cliente Ejemplo", headline: "3 / 10 visitas", current: 3, goal: 10, rewardName: "Beneficio A" };
describe("Classic member presentation", () => {
  it("uses the actual business initial and proportional progress, without gift stamps or Wolf branding", () => {
    const html = renderToStaticMarkup(<LoyaltyCardFace {...base} style={{}} />);
    expect(html).toContain('aria-hidden="true">T</span>');
    expect(html).toContain('width:30%');
    expect(html).toContain('aria-valuenow="3"');
    expect((html.match(/lucide-gift/g) || []).length).toBe(1);
    expect(html).not.toContain("WOLF");
  });
  it("uses the saved brand color and logo without hardcoding default orange", () => {
    const html = renderToStaticMarkup(<LoyaltyCardFace {...base} logoUrl="/business-logo.png" style={{ cardAccent: "#0055AA" }} />);
    expect(html).toContain('--brand-color:#0055AA');
    expect(html).toContain('/business-logo.png');
    expect(html).not.toContain('--brand-color:#F97316');
  });
  it("never fills blank footer fields with example addresses, hours or phone numbers", () => {
    const html = renderToStaticMarkup(<LoyaltyBusinessFooter name="Negocio real" address=" " hours={null} whatsapp="" />);
    expect(html).toContain("Negocio real");
    expect(html).not.toContain("WhatsApp");
    expect(html).not.toContain("Ejemplo");
    expect(html).not.toContain("<a ");
  });
});
