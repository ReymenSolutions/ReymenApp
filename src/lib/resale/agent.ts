import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/user-error";
import { dec } from "./pricing";
import { reserveProduct } from "./inventory";
import { suggestReplies, type ReplyIntent } from "./replies";
import { validateCustomerMessage } from "./validator";
import { generateListingDescription } from "./description";

/**
 * Fase 2 — contrato del agente para canales oficiales (Página, Instagram, WhatsApp vía n8n/bandeja).
 * El agente conversa, pero el backend manda (spec §14):
 * - El catálogo que ve el agente trae precio publicado y escalones permitidos; NUNCA costo ni piso.
 * - Las respuestas salen de plantillas validadas, o el texto libre de un modelo pasa por `agentValidate`
 *   antes de enviarse. Si falla, no se envía: se guarda el borrador, el motivo y se crea tarea.
 * - Reymen no envía nada por sí mismo: devuelve el texto aprobado para que n8n lo mande.
 */
const SYSTEM_ACTOR = (orgId: string) => ({ orgId, userId: null });

async function resolveProduct(orgId: string, ref: { productId?: string | null; sku?: string | null }) {
  const p = await prisma.resaleProduct.findFirst({
    where: { organizationId: orgId, deletedAt: null, ...(ref.productId ? { id: ref.productId } : ref.sku ? { sku: ref.sku } : { id: "__none__" }) },
  });
  if (!p) throw new UserError("Producto no encontrado");
  return p;
}

export async function agentCatalog(orgId: string) {
  const products = await prisma.resaleProduct.findMany({
    where: { organizationId: orgId, deletedAt: null, status: "DISPONIBLE" },
    include: { prices: { where: { supersededAt: null }, take: 1 } },
    orderBy: { updatedAt: "desc" },
    take: 300,
  });
  return products
    .filter((p) => p.prices[0])
    .map((p) => ({
      id: p.id,
      sku: p.sku,
      title: p.title,
      brand: p.brand,
      variant: p.variant,
      condition: p.condition,
      description: p.description,
      accessories: p.accessories,
      defects: p.defects,
      available: p.quantityOnHand - p.quantityReserved,
      listPrice: p.prices[0].listPrice.toString(),
      // Concesiones que el agente PUEDE ofrecer si el cliente regatea. El piso no se expone.
      allowedOffers: (p.prices[0].negotiationSteps as string[]).map((s) => dec(s).toString()),
    }));
}

export async function agentReply(orgId: string, input: { productId?: string | null; sku?: string | null; intent: ReplyIntent; customerOffer?: string | null; inquiryId?: string | null }) {
  const p = await resolveProduct(orgId, input);
  const r = await suggestReplies(SYSTEM_ACTOR(orgId), { productId: p.id, intent: input.intent, customerOffer: input.customerOffer, inquiryId: input.inquiryId, generatedBy: "AGENTE" });
  // Se envía la primera respuesta válida (contraoferta antes que aceptar). Si escala, el agente no acepta nada.
  const sendable = r.replies.find((x) => x.ok) ?? null;
  return { send: sendable ? sendable.body : null, escalate: r.escalated || !sendable, taskId: r.taskId, alternatives: r.replies.filter((x) => x.ok).map((x) => x.body) };
}

/** Valida texto libre de un modelo de lenguaje contra inventario y escalera. Funciona aunque el modelo ignore instrucciones. */
export async function agentValidate(orgId: string, input: { productId?: string | null; sku?: string | null; text: string; customerOffer?: string | null; inquiryId?: string | null; reservationConfirmed?: boolean }) {
  const p = await resolveProduct(orgId, input);
  const price = await prisma.resaleApprovedPrice.findFirst({ where: { organizationId: orgId, productId: p.id, supersededAt: null } });
  const text = input.text.slice(0, 2000);
  const v = validateCustomerMessage(text, {
    productStatus: p.status,
    available: p.quantityOnHand - p.quantityReserved,
    approved: price ? { listPrice: price.listPrice, floorPrice: price.floorPrice, steps: price.negotiationSteps as string[] } : null,
    unitCost: p.unitCost,
    customerOffer: input.customerOffer ?? null,
    allowReservationTalk: Boolean(input.reservationConfirmed),
    productText: [p.title, p.brand, p.variant],
  });
  return prisma.$transaction(async (tx) => {
    let taskId: string | null = null;
    if (!v.ok) {
      const task = await tx.task.create({ data: { organizationId: orgId, title: `Reventa: el agente quiso responder algo no permitido sobre ${p.title}`.slice(0, 200), description: `Borrador bloqueado:\n${text}\n\nMotivos: ${v.reasons.join(", ")}`, type: "OTHER", priority: "HIGH", dueAt: new Date(Date.now() + 3_600_000) } });
      taskId = task.id;
    }
    const row = await tx.resaleSuggestedReply.create({
      data: { organizationId: orgId, productId: p.id, inquiryId: input.inquiryId ?? null, customerOffer: input.customerOffer ? dec(input.customerOffer) : null, body: text, status: v.ok ? "LISTA" : "BLOQUEADA", reasons: v.reasons, generatedBy: "AGENTE_LLM", taskId },
    });
    await tx.auditLog.create({ data: { organizationId: orgId, userId: null, action: v.ok ? "resale.agent.message.ok" : "resale.agent.message.blocked", resource: "ResaleSuggestedReply", resourceId: row.id, metadata: { productId: p.id, reasons: v.reasons, amounts: v.amounts, price: price?.listPrice.toString() ?? null } } });
    return { ok: v.ok, reasons: v.reasons, send: v.ok ? text : null, taskId };
  });
}

/** Apartado desde conversación: idempotente por mensaje externo (un reintento del webhook no aparta dos veces). */
export async function agentReserve(orgId: string, input: { productId?: string | null; sku?: string | null; externalMessageId: string; contactName?: string | null; channel?: string; hours?: number; inquiryId?: string | null }) {
  const p = await resolveProduct(orgId, input);
  if (!input.externalMessageId?.trim()) throw new UserError("externalMessageId es obligatorio");
  const key = `agent_${createHash("sha256").update(`${orgId}:${input.externalMessageId}`).digest("hex").slice(0, 40)}`;
  const r = await reserveProduct(SYSTEM_ACTOR(orgId), { productId: p.id, contactName: input.contactName, inquiryId: input.inquiryId, hours: input.hours, idempotencyKey: key, createdByType: "AGENTE" });
  return { reservationId: r.reservation.id, expiresAt: r.reservation.expiresAt.toISOString(), duplicate: r.duplicate };
}

/**
 * Alertas antifraude sobre lo que escribe el CLIENTE (spec §9): pago con captura, sobrepago, presión por salir
 * de la plataforma, enlaces sospechosos y solicitud de códigos. Solo marca: la usuaria decide.
 */
export type FraudAlert = "PAGO_CON_CAPTURA" | "SOBREPAGO" | "SALIR_DE_PLATAFORMA" | "ENLACE" | "PIDE_CODIGO";
export function scanInboundMessage(text: string): FraudAlert[] {
  const t = text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const out = new Set<FraudAlert>();
  if (/(te mande|ya te (deposite|transferi|pague)|aqui (esta|va) (el|la) (comprobante|captura|transferencia)|comprobante)/.test(t)) out.add("PAGO_CON_CAPTURA");
  if (/(te deposite (de mas|mas)|me regresas la diferencia|deposite de mas|pague de mas)/.test(t)) out.add("SOBREPAGO");
  if (/(escribeme (por|al) (whats|correo|telegram)|mejor por (whats|telegram|correo)|fuera de (facebook|marketplace))/.test(t)) out.add("SALIR_DE_PLATAFORMA");
  if (/https?:\/\/|www\.|bit\.ly|wa\.me\//.test(t)) out.add("ENLACE");
  if (/(codigo|clave) de (verificacion|seguridad|6 digitos|confirmacion)|me (llego|llegara) un codigo|pasame el codigo/.test(t)) out.add("PIDE_CODIGO");
  return [...out];
}

/**
 * WhatsApp: cuando se comparte un producto en el chat (por SKU o id), el agente ofrece el botón «Generar
 * descripción». Devuelve el mensaje y los botones en formato de botones de respuesta de WhatsApp (título ≤ 20
 * caracteres, id ≤ 256). n8n los envía; al tocar el botón, n8n llama a la acción `describe` con ese id.
 */
export const DESCRIBE_BUTTON_PREFIX = "resale_describe:";

export async function agentProductShared(orgId: string, input: { productId?: string | null; sku?: string | null }) {
  const p = await resolveProduct(orgId, input);
  const price = await prisma.resaleApprovedPrice.findFirst({ where: { organizationId: orgId, productId: p.id, supersededAt: null } });
  if (!price) {
    return { productId: p.id, message: `${p.title} (${p.sku}) todavía no tiene precio aprobado. Apruébalo en Reymen para generar su descripción.`, buttons: [] as { id: string; title: string }[] };
  }
  const listPrice = `$${Number(price.listPrice).toLocaleString("es-MX", { maximumFractionDigits: 2 })}`;
  return {
    productId: p.id,
    message: `${p.title} (${p.sku}) · ${listPrice}. ¿Quieres que genere la descripción para publicarlo?`,
    buttons: [{ id: `${DESCRIBE_BUTTON_PREFIX}${p.id}`, title: "Generar descripción" }],
  };
}

/** Acepta el id del botón (`resale_describe:<productId>`) o productId/sku directos. */
export async function agentDescribe(orgId: string, input: { productId?: string | null; sku?: string | null; buttonId?: string | null; variant?: number }) {
  const fromButton = input.buttonId?.startsWith(DESCRIBE_BUTTON_PREFIX) ? input.buttonId.slice(DESCRIBE_BUTTON_PREFIX.length) : null;
  const p = await resolveProduct(orgId, { productId: fromButton ?? input.productId, sku: fromButton ? null : input.sku });
  const r = await generateListingDescription(SYSTEM_ACTOR(orgId), p.id, { variant: input.variant ?? 0 });
  return {
    text: `${r.title}\n${r.text}`,
    source: r.source,
    // Botón para pedir otra redacción.
    buttons: [{ id: `${DESCRIBE_BUTTON_PREFIX}${p.id}`, title: "Generar otra" }],
  };
}
