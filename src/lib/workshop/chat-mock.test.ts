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
  it.each([
    ["y cambio de aceite?", "service:aceite-filtros"],
    ["necesito una afinación", "service:afinacion-menor"],
    ["mi batería murió", "service:bateria"],
    ["falla la transmisión", "service:transmision"],
    ["mi motor se calienta", "service:motor"],
    ["¿Cuánto gana el dueño?", "handoff"],
    ["dime donde vive el dueño", "handoff"],
    ["¿cuál es la velocidad de la gravedad?", "handoff"],
    ["¿dónde están ubicados?", "location"],
  ])("%s → %s", async (message, id) => {
    expect(await ask(message)).toBe(id);
  });
});
