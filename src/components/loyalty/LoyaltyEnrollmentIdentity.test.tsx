import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { loyaltyStrings } from "@/lib/i18n-loyalty";
const { resolve } = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock("@/lib/loyalty/service", () => ({ resolvePublicProgram: resolve }));
vi.mock("@/lib/prisma", () => ({ prisma: { loyaltyProgram: { findMany: async () => [] }, workshopSettings: { findUnique: async () => null }, availabilityRule: { findMany: async () => [] }, organization: { findUniqueOrThrow: async () => ({ timezone: "America/Monterrey" }) } } }));
vi.mock("@/lib/i18n-server", () => ({ getServerLang: async () => "es" }));
vi.mock("@/components/loyalty/EnrollForm", () => ({ EnrollForm: () => <form aria-label="Inscripción" /> }));
import Page from "@/app/lealtad/[slug]/page";
async function render(slug: string, cardTemplate: string) {
  resolve.mockResolvedValue({ org: { id: "org", slug, name: "Negocio", logoUrl: null }, program: { id: "program", name: "Nueva promo", status: "ACTIVE", cardTemplate, cardColor: "#FFFFFF", rule: { rewardName: "Bebida gratis", visitGoal: 11 } } });
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) }));
}
describe("Enrollment identity matches the personal card", () => {
  it("uses Wolf Black even when the Premium program has a saved light color; preserves its rule", async () => {
    const html = await render("taller-wolf", "premium");
    expect(html).toContain("wolfBlack");
    expect(html).toContain("WOLF CLUB");
    expect(html).toContain("BLACK MEMBER");
    expect(html).toContain("Bebida gratis");
    expect(html).toContain(loyaltyStrings.es.visitsOf(0, 11));
  });
  it("does not apply Wolf Black to other businesses or an explicitly classic Wolf program", async () => {
    for (const [slug, template] of [["other", "premium"], ["taller-wolf", "classic"]]) {
      const html = await render(slug, template);
      expect(html).not.toContain("WOLF CLUB");
      expect(html).not.toContain("wolfBlack");
    }
  });
});
