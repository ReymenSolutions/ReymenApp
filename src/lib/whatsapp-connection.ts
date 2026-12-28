import { INBOX_CHANNELS } from "@/lib/channels";
import { prisma } from "@/lib/prisma";

export type WhatsappConnection = { state: "connected" | "unverified" | "disconnected"; lastMessageAt: Date | null };

/** Estado según lo que de verdad ha llegado por WhatsApp, no según la ausencia de errores ni el modo elegido. */
export async function getWhatsappConnection(organizationId: string, phoneNumber: string | null | undefined): Promise<WhatsappConnection> {
  const last = await prisma.message.findFirst({ where: { role: "USER", conversation: { organizationId, channel: "whatsapp" } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (last) return { state: "connected", lastMessageAt: last.createdAt };
  return { state: phoneNumber?.trim() ? "unverified" : "disconnected", lastMessageAt: null };
}

/** Canales por los que de verdad ha escrito un cliente. Los demás no cuentan como agente trabajando, digan lo que digan sus modos. */
export async function getConnectedChannels(organizationId: string): Promise<string[]> {
  const found = await Promise.all(INBOX_CHANNELS.map((channel) => prisma.message.findFirst({ where: { role: "USER", conversation: { organizationId, channel } }, select: { id: true } })));
  return INBOX_CHANNELS.filter((_, index) => found[index]);
}
