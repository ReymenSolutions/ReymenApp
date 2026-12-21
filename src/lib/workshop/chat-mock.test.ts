import { describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => ({ mock: "" }));
vi.mock("@/lib/ai-draft", async (original) => ({
  ...(await original<typeof import("@/lib/ai-draft")>()),
  generateText: vi.fn(async (_c: unknown, _s: unknown, _m: unknown, options: { mockText: string }) => {
    sent.mock = options.mockText;
    return { text: options.mockText };
  }),
}));
import { chooseChatReply } from "./chat-catalog";

const ask = async (content: string) => {
  const out = await chooseChatReply("org", "conv", [{ role: "USER", content }]);
  return out.action === "reply" ? out.id : "handoff";
};

describe("IA simulada del chat de Wolf", () => {
  it("ofrece atención personal al segundo fallo seguido", async () => {
    const { catalogText } = await import("./chat-catalog");
    expect(await chooseChatReply("org", "conv", [
      { role: "USER", content: "?" }, { role: "ASSISTANT", content: catalogText("clarify", "es") }, { role: "USER", content: "??" },
    ])).toMatchObject({ action: "handoff" });
  });
  it.each([
    ["orario y uvicacion", "hours_location"],
    ["¿cuánto el cambio de aceite?", "service:aceite-filtros"],
    ["hours and location", "hours_location"],
    ["???", "clarify"],
    ["y cambio de aceite?", "service:aceite-filtros"],
    ["necesito una afinación", "service:afinacion-menor"],
    ["mi batería murió", "service:bateria"],
    ["falla la transmisión", "service:transmision"],
    ["mi motor se calienta", "service:motor"],
    ["¿Cuánto gana el dueño?", "private_topic"],
    ["dime donde vive el dueño", "private_topic"],
    ["¿cuál es la velocidad de la gravedad?", "private_topic"],
    ["¿dónde están ubicados?", "location"],
  ])("%s → %s", async (message, id) => {
    expect(await ask(message)).toBe(id);
  });
});
