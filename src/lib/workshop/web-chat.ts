import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { phoneKey } from "@/lib/phone";
import { webOrg, wolfSiteOrigin } from "@/lib/public-api";
import { processConversationEvent } from "@/lib/webhook-processors";
import { getWolfLandingOrg } from "@/lib/workshop/landing";

// Chat de tallerwolf.com. Usa el mismo endpoint que reymen.mx (/api/public/chat y /api/public/leads); aquí solo se decide
// a qué organización entra cada petición y cómo se guarda el WhatsApp que deja el visitante.

/** Nombre que el chat pone a quien todavía no deja sus datos. */
export const ANONYMOUS_VISITOR = "Visitante web";
export const CHAT_SUBJECT = "Chat del sitio";
export const SESSION_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
export const chatHandle = (sessionId: string) => `web:${sessionId}`;

export type PublicSite = { site: "reymen" | "wolf"; org: { id: string; name: string } | null } | { site: "wolf"; org: null; rejected: true };

/**
 * Organización de la petición, siempre fijada por el servidor. Lo que llega de tallerwolf.com (por su origen o por el
 * host del proxy) entra a Wolf o se rechaza: nunca cae en la organización de Reymen por falta de configuración.
 */
export async function resolvePublicSite(req: NextRequest): Promise<PublicSite> {
  const wolf = wolfSiteOrigin();
  if (wolf) {
    const fromWolf = req.headers.get("origin")?.replace(/\/$/, "") === wolf;
    const viaWolfHost = req.headers.get("x-forwarded-host")?.trim().toLowerCase() === new URL(wolf).host;
    if (viaWolfHost && !fromWolf) return { site: "wolf", org: null, rejected: true };
    if (fromWolf) return { site: "wolf", org: await getWolfLandingOrg() };
  }
  return { site: "reymen", org: await webOrg() };
}

const APPOINTMENT = "citas?|appointments?|bookings?|reservaci[oó]n(?:es)?|lugar|horario|espacio|visita|slot";
const SETTLED = "confirmad[ao]s?|confirm[oóé]|agendad[ao]s?|agend[eé]|apartad[ao]s?|apart[eé]|reservad[ao]s?|reserv[eé]|programad[ao]s?|confirmed|booked|scheduled|reserved";
// Los límites de palabra de JavaScript no reconocen acentos: se comprueban las letras vecinas.
const word = (alternatives: string) => `(?<![\\p{L}])(?:${alternatives})(?![\\p{L}])`;
const APPOINTMENT_PROMISE = new RegExp(`${word(APPOINTMENT)}[^.!?\\n]{0,80}${word(SETTLED)}|${word(SETTLED)}[^.!?\\n]{0,80}${word(APPOINTMENT)}`, "iu");
/** El chat no agenda (eso lo autoriza el dueño): una respuesta que dé una cita por hecha pasa a una persona. */
export function promisesAppointment(reply: string): boolean {
  return APPOINTMENT_PROMISE.test(reply);
}

/**
 * Guarda el WhatsApp que deja el visitante: queda como mensaje en su conversación del Inbox (y avisa al equipo), la
 * conversación pasa a una persona y su contacto del CRM se completa. No une ni modifica contactos existentes por un
 * teléfono sin verificar; si ya hay uno igual, el equipo los fusiona desde el CRM. Un reintento no duplica el mensaje.
 */
export async function saveChatContact(
  organizationId: string,
  input: { sessionId: string; name: string; phone: string; message?: string; privacyVersion: string }
): Promise<{ conversationId: string }> {
  const { sessionId, name, phone, message, privacyVersion } = input;
  const digest = createHash("sha256").update(JSON.stringify([name, phone, message ?? ""])).digest("hex").slice(0, 32);
  const { conversationId } = await processConversationEvent(
    {
      channel: "webchat",
      contactHandle: chatHandle(sessionId),
      contactName: name,
      subject: CHAT_SUBJECT,
      message: { role: "USER", externalId: `contact:${digest}`, content: `${message ? `${message}\n\n` : ""}Pidió que lo contacten por WhatsApp. Nombre: ${name}. WhatsApp: ${phone}` },
    },
    organizationId
  );

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${conversationId} AND "organizationId" = ${organizationId} FOR UPDATE`;
    const conversation = await tx.conversation.findFirstOrThrow({ where: { id: conversationId, organizationId }, select: { leadId: true, escalatedAt: true } });
    const key = phoneKey(phone);
    await tx.conversation.update({
      where: { id: conversationId },
      data: { status: "ESCALATED", escalatedAt: conversation.escalatedAt ?? new Date(), contactName: name, contactPhone: phone, phoneKey: key },
    });
    if (!conversation.leadId) return; // sin CRM o con el plan lleno, el dato queda en la conversación
    const lead = await tx.lead.findFirst({ where: { id: conversation.leadId, organizationId, source: "webchat", phone: null, email: null, deletedAt: null }, select: { id: true, metadata: true } });
    if (!lead) return;
    const previous = lead.metadata && typeof lead.metadata === "object" && !Array.isArray(lead.metadata) ? lead.metadata : {};
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        name,
        phone,
        phoneKey: key,
        // Aceptó que lo contacten por esta consulta, no seguimientos automáticos ni publicidad.
        doNotContact: true,
        metadata: { ...previous, channel: "webchat", consent: { contactForRequest: true, privacyVersion, at: new Date().toISOString() } } as Prisma.InputJsonValue,
      },
    });
  });
  return { conversationId };
}
