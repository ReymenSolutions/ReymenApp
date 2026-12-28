// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const state: { profile: unknown; themes: unknown[]; updated: unknown[] } = { profile: null, themes: [], updated: [] };
vi.mock("./smartcard-supabase", () => ({
  getSmartcardAdminClient: () => ({
    from: (table: string) => {
      const builder: Record<string, unknown> = {};
      for (const name of ["select", "eq", "in", "is", "order", "limit"]) builder[name] = () => builder;
      builder.maybeSingle = () => Promise.resolve({ data: state.profile, error: null });
      builder.update = (values: unknown) => {
        state.updated.push(values);
        return { eq: () => Promise.resolve({ error: null }) };
      };
      builder.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: table === "themes" ? state.themes : [], error: null }).then(resolve);
      return builder;
    },
  }),
}));

import { getProfileThemeInfo, setProfileTheme } from "./smartcard-company";

const MINIMAL = { id: "t-min", name: "Minimal", slug: "minimal", config: { layout: "minimal" } };
const WOLF = { id: "t-wolf", name: "Taller Wolf", slug: "taller_wolf", config: { layout: "wolf" } };

beforeEach(() => {
  state.themes = [MINIMAL, WOLF];
  state.updated = [];
});

describe("plantilla personalizada de Taller Wolf en el portal", () => {
  it("no se ofrece a un perfil que no la tiene asignada", async () => {
    state.profile = { theme_id: "t-min", clients: { company_id: "otra" } };
    const info = await getProfileThemeInfo("p1", "otra");
    expect(info?.options.map((o) => o.id)).toEqual(["t-min"]);
  });

  it("aparece en el perfil que ya la tiene, para poder conservarla", async () => {
    state.profile = { theme_id: "t-wolf", clients: { company_id: "wolf" } };
    const info = await getProfileThemeInfo("p2", "wolf");
    expect(info?.options.map((o) => o.id)).toEqual(["t-min", "t-wolf"]);
  });

  it("otra empresa no puede asignársela desde el portal", async () => {
    state.profile = { theme_id: "t-min", clients: { company_id: "otra" } };
    expect(await setProfileTheme("p1", "otra", "t-wolf")).toBe(false);
    expect(state.updated).toEqual([]);
  });
});
