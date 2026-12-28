import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SmartcardCardFrame } from "./SmartcardCardFrame";

const zoomOf = (container: HTMLElement) => Number(container.querySelector("[data-card-zoom]")?.getAttribute("data-card-zoom"));

describe("SmartcardCardFrame", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sin medir todavía usa una reducción que cabe en columnas angostas", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { container } = render(<SmartcardCardFrame label="Vista previa">contenido</SmartcardCardFrame>);
    expect(zoomOf(container)).toBe(0.72);
  });

  it("se ajusta al ancho real del contenedor para no cortarse a la derecha", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private cb: () => void) {}
        observe() {
          this.cb();
        }
        disconnect() {}
      }
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(252);
    const { container } = render(<SmartcardCardFrame label="Vista previa">contenido</SmartcardCardFrame>);
    expect(zoomOf(container)).toBeCloseTo(252 / 390, 3);
  });

  it("nunca agranda la tarjeta por encima de su tamaño real", () => {
    vi.stubGlobal("ResizeObserver", class { constructor(private cb: () => void) {} observe() { this.cb(); } disconnect() {} });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    const { container } = render(<SmartcardCardFrame label="Vista previa">contenido</SmartcardCardFrame>);
    expect(zoomOf(container)).toBe(1);
  });
});
