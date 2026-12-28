// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// WhatsApp en «Agente IA»: sin configurarlo queda en Sugerir, aunque el chat del sitio esté en Automático.
const modes = new Map<string, string>();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    conversation: { findUnique: async () => ({ channel: "whatsapp" }) },
    agentChannelSetting: { findUnique: async ({ where }: { where: { organizationId_channel: { channel: string } } }) => { const mode = modes.get(where.organizationId_channel.channel); return mode ? { mode } : null; } },
  },
}));
vi.mock("@/lib/webhook-processors", () => ({ processConversationEvent: async () => ({ conversationId: "conv" }) }));
vi.mock("@/lib/org-webhook-route", () => ({ createOrgWebhookHandler: (options: unknown) => options }));
vi.mock("@/lib/ai-auto-reply", () => ({ scheduleAutoReply: vi.fn() }));
vi.mock("@/lib/ai-pipeline", () => ({ schedulePipelineAgent: vi.fn() }));
const { scheduleAutoReply } = await import("@/lib/ai-auto-reply");
const { POST } = await import("./route");
const receive = () => (POST as unknown as { process: (payload: unknown, orgId: string) => Promise<{ aiMode: string }> }).process({ message: { role: "USER" } }, "org_wolf");

describe("canal de WhatsApp del Agente IA", () => {
  beforeEach(() => { modes.clear(); vi.clearAllMocks(); });

  it("por defecto sugiere y no contesta solo, aunque otro canal esté en Automático", async () => {
    modes.set("webchat", "AUTO");
    expect(await receive()).toMatchObject({ aiMode: "suggest" });
    expect(scheduleAutoReply).not.toHaveBeenCalled();
  });

  it("solo contesta si alguien pone ese canal en Automático", async () => {
    modes.set("whatsapp", "AUTO");
    await receive();
    expect(scheduleAutoReply).toHaveBeenCalledWith("org_wolf", "conv");
  });
});
