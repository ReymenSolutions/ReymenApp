import { describe, expect, it } from "vitest";
import { cardPalette, resolveCardTokens } from "./smartcard-theme";

describe("paleta del diseño premium de la tarjeta", () => {
  it("fondo plano por variante y acento de fábrica", () => {
    expect(cardPalette({ primary: "#111111", accent: "#6C5CE7", dark: false, background: null, layout: "minimal" }).pageBg).toBe("#F5F2ED");
    expect(cardPalette({ primary: "#0F172A", accent: "#2563EB", dark: false, background: null, layout: "corporate" }).pageBg).toBe("#DBEAFE");
    expect(cardPalette({ primary: "#1B4332", accent: "#B45309", dark: false, background: null, layout: "real_estate" }).pageBg).toBe("#F5E6D3");
    expect(cardPalette({ primary: "#FFFFFF", accent: "#22D3EE", dark: true, background: null }).pageBg).toBe("#1A1A1A");
  });
  it("si el acento cambia, el fondo de color se tiñe de ese acento; un fondo propio siempre gana", () => {
    expect(cardPalette({ primary: "#000000", accent: "#DC2626", dark: false, background: null, layout: "corporate" }).pageBg).toContain("#DC2626");
    expect(cardPalette({ primary: "#000000", accent: "#DC2626", dark: false, background: "#EAD5C5", layout: "corporate" }).pageBg).toBe("#EAD5C5");
  });
  it("texto sobre el acento: blanco en morado/azul/café, casi negro en cyan", () => {
    expect(cardPalette({ primary: "", accent: "#6C5CE7", dark: false, background: null }).onAccent).toBe("#FFFFFF");
    expect(cardPalette({ primary: "", accent: "#B45309", dark: false, background: null }).onAccent).toBe("#FFFFFF");
    expect(cardPalette({ primary: "", accent: "#22D3EE", dark: true, background: null }).onAccent).toBe("#111111");
  });
  it("resolveCardTokens lleva la variante del tema", () => {
    expect(resolveCardTokens({ layout: "real_estate", accent_color: "#B45309" }).layout).toBe("real_estate");
  });
});
