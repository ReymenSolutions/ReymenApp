// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Cadena completa hasta el cliente del proveedor, sin base de datos ni red: la espera corta es solo de quien la pide.
vi.mock("@/lib/billing-access", () => ({ isBillingSuspended: async () => false, billingAccessWhere: () => ({}) }));
vi.mock("@/lib/exchange-rate", () => ({ getMxnPerUsdRate: async () => null }));
vi.mock("@/lib/ai/budget-alerts", () => ({ evaluateBudgetAlerts: async () => undefined }));
vi.mock("@/lib/ai/pilot/gateway", () => ({}));
vi.mock("@/lib/ai/budget", () => ({ AiBudgetError: class extends Error {}, isBudgetBlocked: () => false, estimateCallCostMxn: async () => ({ costMxn: 1 }), getBudgetState: async () => ({ fallback: null }), releaseReservation: vi.fn(), reserveBudget: async () => ({ ok: true }) }));
vi.mock("@/lib/prisma", () => {
  const prisma = { aiUsage: { create: async () => ({ id: "u" }), update: async () => ({}) }, aiRate: { findFirst: async () => null }, aiBudgetReservation: { updateMany: async () => ({}) }, $executeRaw: async () => 0, $transaction: (work: (tx: unknown) => unknown) => work(prisma) };
  return { prisma };
});
const { generateText, setDraftClientForTests } = await import("@/lib/ai-draft");
const { openaiProvider } = await import("./openai");
const { chooseChatReply } = await import("@/lib/workshop/chat-catalog");

const create = vi.fn();
beforeEach(() => {
  vi.stubEnv("AI_PROVIDER", "anthropic");
  vi.stubEnv("AI_DRAFT_PROVIDER", "");
  create.mockReset().mockResolvedValue({ id: "m", model: "x", usage: {}, stop_reason: "end_turn", content: [{ type: "text", text: '{"id":"services"}' }] });
  setDraftClientForTests({ beta: { messages: { create } } } as never);
});
afterEach(() => { setDraftClientForTests(null); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("espera de la IA", () => {
  it("la clasificación del chat de Wolf: 20 s y sin reintento", async () => {
    expect(await chooseChatReply("org", "conv", [{ role: "USER", content: "¿Qué servicios tienen?" }])).toEqual({ action: "reply", id: "services" });
    expect(create.mock.calls[0][1]).toEqual({ timeout: 20_000, maxRetries: 0 });
  });

  it("si se agota, pasa a una persona", async () => {
    create.mockRejectedValue(new Error("Request timed out."));
    expect(await chooseChatReply("org", "conv", [{ role: "USER", content: "¿Qué servicios tienen?" }])).toMatchObject({ action: "handoff" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("los demás usos conservan la espera y el reintento del cliente", async () => {
    await generateText({ organizationId: "org", agentKey: "inbox:whatsapp", operation: "draft", origin: "whatsapp" }, "s", [{ role: "user", content: "hola" }]);
    expect(create.mock.calls[0][1]).toBeUndefined();
  });

  it("el proveedor de OpenAI también la respeta y conserva 60 s por defecto", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ choices: [{ message: { content: "ok" } }] }));
    const input = { system: "s", messages: [], model: "m", maxOutputTokens: 10 };
    await openaiProvider.call(input);
    await openaiProvider.call({ ...input, timeoutMs: 20_000 });
    expect(timeout.mock.calls).toEqual([[60_000], [20_000]]);
  });
});
