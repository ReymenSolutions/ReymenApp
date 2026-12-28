"use server";

import { closeEscalationTask, taskForEscalation } from "@/lib/workshop/auto-tasks";
import { assertRoutable, lockConnection } from "@/lib/channel-connections/service";
import { sendConversationOutbound } from "@/lib/channel-connections/outbound";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { notifyAdmins } from "@/lib/admin-notifications";
import { escalationAlertEmail } from "@/lib/email-templates";
import { requireOrgPermission } from "@/lib/guards";
import { can } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { triggerN8nWorkflow } from "@/lib/n8n";
import { recordMetric, METRIC_KEYS } from "@/lib/metrics";
import type { UserRole } from "@prisma/client";
import { appUrl } from "@/lib/app-url";
import { UserError } from "@/lib/user-error";
import { assertInboxAccess } from "@/lib/inbox";
import { markReplyDraftUsed } from "@/lib/ai-draft";
import { outboundWorkflowPath, messagePreview } from "@/lib/channels";
import { isPrivateChat, controlPrivateChat } from "@/lib/ai/pilot/chat";

async function privateControl(organizationId: string, actorId: string, conversationId: string, action: Parameters<typeof controlPrivateChat>[3], targetId?: string | null) {
  if (!await isPrivateChat(organizationId, conversationId)) return null;
  const result = await controlPrivateChat(organizationId, actorId, conversationId, action, targetId);
  revalidatePath(`/portal/conversations/${conversationId}`); revalidatePath("/portal/conversations");
  return result;
}

async function requireOrgAndWhatsapp() {
  const session = await auth();
  if (!session?.user.organizationId) throw new UserError("No autorizado");
  await assertInboxAccess(session.user.organizationId);
  return session;
}

export async function escalateConversation(conversationId: string) {
  const session = await requireOrgPermission("conversations:escalate");
  await assertInboxAccess(session.user.organizationId);
  const pilot = await privateControl(session.user.organizationId, session.user.id, conversationId, "escalate"); if (pilot) return pilot;

  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, organizationId: session.user.organizationId },
    include: { organization: { select: { name: true } } },
  });
  if (!conv) throw new UserError("Conversación no encontrada");
  if (conv.status !== "OPEN") throw new UserError("Solo se pueden escalar conversaciones abiertas");

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { status: "ESCALATED", escalatedAt: new Date(), aiHandled: false },
  });
  await taskForEscalation(session.user.organizationId, conversationId);
  await recordMetric(session.user.organizationId, METRIC_KEYS.CONVERSATIONS_ESCALATED);

  const adminUrl = appUrl("/admin/escalations");
  const email = escalationAlertEmail(conv.organization.name, conv.contactName ?? conv.contactPhone ?? "Un contacto", adminUrl);
  await notifyAdmins(email);

  revalidatePath(`/portal/conversations/${conversationId}`);
  revalidatePath("/portal/conversations");
  revalidatePath("/portal/whatsapp");
  return { success: true };
}

const MESSAGE_PAGE_SIZE = 50;

/** Fetches the page of messages immediately before `beforeMessageId`, oldest of that page first. */
export async function getOlderMessages(conversationId: string, beforeMessageId: string) {
  const session = await requireOrgPermission("conversations:view");
  await assertInboxAccess(session.user.organizationId);

  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, organizationId: session.user.organizationId },
    select: { id: true },
  });
  if (!conv) throw new UserError("Conversación no encontrada");

  const cursor = await prisma.message.findFirst({
    where: { id: beforeMessageId, conversationId },
    select: { createdAt: true },
  });
  if (!cursor) throw new UserError("Mensaje no encontrado");

  const older = await prisma.message.findMany({
    where: {
      conversationId,
      // Compound cursor (createdAt, id) rather than createdAt alone, so two
      // messages sharing the same millisecond timestamp never get skipped.
      OR: [
        { createdAt: { lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { lt: beforeMessageId } },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MESSAGE_PAGE_SIZE,
    include: { sender: { select: { name: true, email: true } } },
  });

  return { messages: older.reverse(), hasMore: older.length === MESSAGE_PAGE_SIZE };
}

export async function resolveConversation(conversationId: string) {
  const session = await requireOrgPermission("conversations:resolve");
  await assertInboxAccess(session.user.organizationId);
  const pilot = await privateControl(session.user.organizationId, session.user.id, conversationId, "resolve"); if (pilot) return pilot;

  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, organizationId: session.user.organizationId },
  });
  if (!conv) throw new UserError("Conversación no encontrada");

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { status: "RESOLVED", resolvedAt: new Date() },
  });
  await closeEscalationTask(session.user.organizationId, conversationId);

  revalidatePath(`/portal/conversations/${conversationId}`);
  revalidatePath("/portal/conversations");
  revalidatePath("/portal/whatsapp");
  return { success: true };
}

/**
 * Sends a manual reply from the portal. The platform never talks to the
 * WhatsApp Business API directly — it stores the message and hands the
 * actual send off to n8n (see docs/DOCUMENTACION_TECNICA.md §8), which
 * reports delivery status back via the message.status webhook. Sending
 * implicitly takes human control (aiHandled=false) and claims the
 * conversation for the caller if nobody has it yet, so the bot doesn't
 * keep auto-replying underneath a human who just answered.
 */
export async function sendManualMessage(data: {
  conversationId: string;
  content: string;
  attachmentUrl?: string;
  attachmentType?: string;
  /** Borrador de IA del que parte esta respuesta (se registra qué se envió finalmente). */
  draftId?: string;
}) {
  const session = await requireOrgAndWhatsapp();
  if (await isPrivateChat(session.user.organizationId!, data.conversationId)) throw new UserError("Responde desde el panel privado de Lía para este piloto");
  if (!can(session.user.role as UserRole, "conversations:reply")) throw new UserError("No autorizado");

  const content = data.content.trim();
  if (!content && !data.attachmentUrl) throw new UserError("El mensaje no puede estar vacío");

  const conv = await prisma.conversation.findFirst({
    where: { id: data.conversationId, organizationId: session.user.organizationId! },
  });
  if (!conv) throw new UserError("Conversación no encontrada");
  if (conv.status === "RESOLVED" || conv.status === "CLOSED") {
    throw new UserError("No se puede responder a una conversación cerrada");
  }

  const message = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${conv.id} AND "organizationId" = ${session.user.organizationId!} FOR UPDATE`;
    const current = await tx.conversation.findFirst({ where: { id: conv.id, organizationId: session.user.organizationId! } });
    if (!current || current.status === "RESOLVED" || current.status === "CLOSED") throw new UserError("No se puede responder a una conversación cerrada");
    let channelGeneration: number | undefined;
    if (current.channelConnectionId) {
      const account = await lockConnection(tx, session.user.organizationId!, current.channelConnectionId);
      channelGeneration = account.generation;
      await assertRoutable(tx, session.user.organizationId!, current.channelConnectionId, current.channel, true);
      if (data.attachmentUrl || data.attachmentType) throw new UserError("Esta conexión admite solo texto por el momento");
    }
    if (data.draftId && !(await tx.replyDraft.findFirst({ where: { id: data.draftId, organizationId: session.user.organizationId!, conversationId: conv.id, status: "READY" } }))) throw new UserError("Borrador no encontrado");
    const message = await tx.message.create({
      data: {
        conversationId: conv.id,
        role: "AGENT",
        ...(channelGeneration ? { metadata: { channelGeneration } } : {}),
        content: content || "(adjunto)",
        senderId: session.user.id,
        attachmentUrl: data.attachmentUrl,
        attachmentType: data.attachmentType,
        deliveryStatus: "PENDING",
      },
    });

    await tx.conversation.update({
      where: { id: conv.id },
      data: {
        aiHandled: false,
        assignedToId: current.assignedToId ?? session.user.id,
        lastMessageAt: new Date(),
        lastMessagePreview: messagePreview(content || "(adjunto)"),
        lastMessageRole: "AGENT",
        unreadCount: 0,
      },
    });
    return message;
  });
  await recordMetric(session.user.organizationId!, METRIC_KEYS.MESSAGES_SENT);

  const outboundData = {
      conversationId: conv.id,
      messageId: message.id,
      contactPhone: conv.contactPhone,
      contactHandle: conv.contactHandle,
      contactEmail: conv.contactEmail,
      subject: conv.subject,
      channel: conv.channel,
      content,
      attachmentUrl: data.attachmentUrl,
      attachmentType: data.attachmentType,
  };
  const trigger = conv.channelConnectionId
    ? await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${conv.id} AND "organizationId" = ${session.user.organizationId!} FOR UPDATE`;
        const current = await tx.conversation.findFirstOrThrow({ where: { id: conv.id, organizationId: session.user.organizationId! } });
        if (["CLOSED", "RESOLVED"].includes(current.status)) throw new UserError("No se puede responder a una conversación cerrada");
        return sendConversationOutbound(tx, session.user.organizationId!, current, message.id, outboundData);
      }, { timeout: 15000 }).catch(() => ({ success: false }))
    : await triggerN8nWorkflow(outboundWorkflowPath(conv.channel), { organizationId: session.user.organizationId!, event: "message.send", data: outboundData });
  // A late callback may already prove delivery; never downgrade it on a failed HTTP acknowledgement.
  if (!trigger.success && conv.channelConnectionId) {
    await prisma.message.updateMany({ where: { id: message.id, deliveryStatus: "PENDING" }, data: { deliveryStatus: "FAILED" } });
  }
  const finalMessage = conv.channelConnectionId ? await prisma.message.findUniqueOrThrow({ where: { id: message.id } }) : trigger.success
    ? message
    : await prisma.message.update({ where: { id: message.id }, data: { deliveryStatus: "FAILED" } });

  const delivered = trigger.success || (!!conv.channelConnectionId && ["SENT", "DELIVERED", "READ"].includes(finalMessage.deliveryStatus ?? ""));
  if (data.draftId) await markReplyDraftUsed(session.user.organizationId!, data.draftId, session.user.id, content);

  await logAudit({
    organizationId: session.user.organizationId,
    userId: session.user.id,
    action: "conversation.manual_message",
    resource: "Conversation",
    resourceId: conv.id,
    metadata: { messageId: message.id, delivered },
  });

  revalidatePath(`/portal/conversations/${conv.id}`);
  revalidatePath("/portal/conversations");
  revalidatePath("/portal/whatsapp");
  return {
    success: true,
    delivered,
    message: { ...finalMessage, sender: { name: session.user.name ?? null, email: session.user.email } },
  };
}

/** A human agent takes over from the AI assistant, claiming the conversation if nobody else has it. */
export async function takeHumanControl(conversationId: string) {
  const session = await requireOrgAndWhatsapp();
  const pilot = await privateControl(session.user.organizationId!, session.user.id, conversationId, "take"); if (pilot) return pilot;
  if (!can(session.user.role as UserRole, "conversations:reply")) throw new UserError("No autorizado");

  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, organizationId: session.user.organizationId! },
  });
  if (!conv) throw new UserError("Conversación no encontrada");

  if (conv.assignedToId && conv.assignedToId !== session.user.id) {
    if (!can(session.user.role as UserRole, "conversations:assign")) {
      throw new UserError("Esta conversación ya está siendo atendida por otro agente");
    }
  }

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { aiHandled: false, assignedToId: session.user.id },
  });

  await logAudit({
    organizationId: session.user.organizationId,
    userId: session.user.id,
    action: "conversation.take_control",
    resource: "Conversation",
    resourceId: conversationId,
  });

  revalidatePath(`/portal/conversations/${conversationId}`);
  revalidatePath("/portal/conversations");
  return { success: true };
}

/** Hands the conversation back to the AI assistant and clears the human assignment. */
export async function releaseToAI(conversationId: string) {
  const session = await requireOrgAndWhatsapp();
  const pilot = await privateControl(session.user.organizationId!, session.user.id, conversationId, "release"); if (pilot) return pilot;
  if (!can(session.user.role as UserRole, "conversations:reply")) throw new UserError("No autorizado");

  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, organizationId: session.user.organizationId! },
  });
  if (!conv) throw new UserError("Conversación no encontrada");

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { aiHandled: true, assignedToId: null },
  });

  await logAudit({
    organizationId: session.user.organizationId,
    userId: session.user.id,
    action: "conversation.release_to_ai",
    resource: "Conversation",
    resourceId: conversationId,
  });

  revalidatePath(`/portal/conversations/${conversationId}`);
  revalidatePath("/portal/conversations");
  return { success: true };
}

/** Assigns (or unassigns, with userId=null) a conversation to a specific teammate. */
export async function assignConversation(conversationId: string, userId: string | null) {
  const session = await requireOrgAndWhatsapp();
  const pilot = await privateControl(session.user.organizationId!, session.user.id, conversationId, "assign", userId); if (pilot) return pilot;
  if (!can(session.user.role as UserRole, "conversations:assign")) throw new UserError("No autorizado");

  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, organizationId: session.user.organizationId! },
  });
  if (!conv) throw new UserError("Conversación no encontrada");

  if (userId) {
    const target = await prisma.user.findFirst({
      where: { id: userId, organizationId: session.user.organizationId, isActive: true },
    });
    if (!target) throw new UserError("Usuario no encontrado");
  }

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { assignedToId: userId, aiHandled: userId ? false : conv.aiHandled },
  });

  await logAudit({
    organizationId: session.user.organizationId,
    userId: session.user.id,
    action: "conversation.assign",
    resource: "Conversation",
    resourceId: conversationId,
    metadata: { assignedToId: userId },
  });

  revalidatePath(`/portal/conversations/${conversationId}`);
  revalidatePath("/portal/conversations");
  return { success: true };
}
