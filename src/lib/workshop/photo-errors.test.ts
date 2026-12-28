import { describe, expect, it } from "vitest";
import { looksHeic, photoErrorCode, photoErrorText } from "./photo-errors";

describe("causa del rechazo de una foto", () => {
  it("usa la causa del servidor y, si contestó el proxy, el estado", async () => {
    expect(await photoErrorCode(Response.json({ error: "heic" }, { status: 415 }))).toBe("heic");
    expect(await photoErrorCode(new Response("<html>413</html>", { status: 413 }))).toBe("too_large");
    expect(await photoErrorCode(Response.json({ error: "toString" }, { status: 409 }))).toBe("state");
    expect(await photoErrorCode(new Response(null, { status: 502 }))).toBe("server");
  });
  it("dice qué hacer en los dos idiomas", () => {
    expect(photoErrorText("too_large", true)).toContain("menos de 1 MB");
    expect(photoErrorText("session", false)).toContain("Sign in again");
  });
  it("reconoce HEIC por tipo o por nombre", () => {
    expect([looksHeic({ name: "IMG_1.HEIC", type: "" }), looksHeic({ name: "a", type: "image/heif" }), looksHeic({ name: "a.jpg", type: "image/jpeg" })]).toEqual([true, true, false]);
  });
});
