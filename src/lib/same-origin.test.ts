import { describe, expect, it } from "vitest";
import { isSameOriginRequest } from "./same-origin";

const req = (headers: Record<string, string>, url = "http://localhost:3000/api/resale/products/x/photos") => new Request(url, { method: "POST", headers });

describe("isSameOriginRequest (subida de fotos detrás del proxy)", () => {
  it("acepta el sitio público aunque la URL interna sea otra", () => {
    expect(isSameOriginRequest(req({ origin: "https://apptest.reymen.mx", "x-forwarded-host": "apptest.reymen.mx" }))).toBe(true);
    expect(isSameOriginRequest(req({ origin: "https://apptest.reymen.mx", host: "apptest.reymen.mx" }))).toBe(true);
    expect(isSameOriginRequest(req({ origin: "http://localhost:3000" }))).toBe(true);
  });
  it("rechaza otro sitio o sin Origin", () => {
    expect(isSameOriginRequest(req({ origin: "https://evil.example", "x-forwarded-host": "apptest.reymen.mx" }))).toBe(false);
    expect(isSameOriginRequest(req({ host: "apptest.reymen.mx" }))).toBe(false);
    expect(isSameOriginRequest(req({ origin: "null" }))).toBe(false);
  });
});
