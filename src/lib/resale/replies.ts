import { Prisma, type ResaleChannel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/modules";
import { phoneKey } from "@/lib/phone";
import { lockProduct, lockInquiry } from "./revisions";
import { UserError } from "@/lib/user-error";
import { dec } from "./pricing";
import { endSentence, fmtMoney } from "./labels";
import { parseMoney, type Actor } from "./inventory";
import { validateCustomerMessage, type BlockReason } from "./validator";
import { addResaleNote, createLeadTask, ensureLeadForInquiry, resolveEscalatedOffers, syncInquiryToCrm } from "./crm";
import { normalizeLine, normalizeMultiline } from "@/lib/text";
import { availableToOffer, canConfirmPrice, latestOfferOrder, readTemplateContext, replyContextKey, type ReplyIntent } from "./reply-context";

/**
 * Respuestas sugeridas (Fase 1, spec §8). Son PLANTILLAS determinísticas: no hay IA simulada. La usuaria las
 * copia y las pega en Marketplace/WhatsApp; Reymen no envía nada. Cada texto pasa por el validador: si falla,
 * queda BLOQUEADA y no se ofrece para copiar.
 */
export type { ReplyIntent } from "./reply-context";

const fmt = (d: Prisma.Decimal) => fmtMoney(d.toNumber());

type Approved = { listPrice: Prisma.Decimal; floorPrice: Prisma.Decimal; steps: Prisma.Decimal[] };

/** Ronda 8: cada respuesta lleva su tipo y la pantalla la etiqueta (Aceptar / Contraofertar / Rechazar). */
export type Draft = { body: string; kind: "RESPUESTA" | "CONTRAOFERTA" | "ACEPTAR" | "RECHAZAR" };

/** Plantillas puras. `offer` es lo que ofreció el cliente. */
export function draftReplies(intent: ReplyIntent, ctx: { title: string; approved: Approved | null; available: number; offer?: Prisma.Decimal | null; agreedPrice?: Prisma.Decimal | null; reservationUntil?: Date | null; reservation?: { agreedPrice: Prisma.Decimal | null; deposit: Prisma.Decimal | null; quantity: number } | null }): { drafts: Draft[]; escalate: boolean } {
  const { approved } = ctx;
  if (intent === "NO_DISPONIBLE" || ctx.available <= 0) {
    return { drafts: [{ kind: "RESPUESTA", body: `Hola, gracias por escribir. Por ahora ${ctx.title} no está disponible. Si se libera te aviso.` }], escalate: false };
  }
  if (!approved) return { drafts: [], escalate: true };
  const list = approved.listPrice;
  switch (intent) {
    case "DISPONIBLE":
      return { drafts: [{ kind: "RESPUESTA", body: `Hola, sí está disponible. Está en ${fmt(list)}. ¿Te interesa?` }], escalate: false };
    case "PRECIO":
      return { drafts: [{ kind: "RESPUESTA", body: `Hola, está en ${fmt(list)}.` }], escalate: false };
    case "APARTAR": {
      if (!ctx.reservationUntil) return { drafts: [], escalate: true };
      const until = ctx.reservationUntil.toLocaleString("es-MX", { weekday: "long", hour: "numeric", minute: "2-digit", timeZone: "America/Monterrey" });
      // Ronda 13: ya confirmado, el mensaje dice en cuánto, hasta cuándo y el anticipo (y cuánto falta).
      const res = ctx.reservation;
      const total = res?.agreedPrice ? res.agreedPrice.times(res.quantity) : null;
      const priceText = total ? ` en ${fmt(total)}` : "";
      const depositText = res?.deposit && res.deposit.gt(0) && total ? ` Ya me dejaste ${fmt(res.deposit)} de anticipo; me pagas ${fmt(total.minus(res.deposit))} cuando pases.` : "";
      const confirmation = res?.agreedPrice?.gt(list) ? "Sí, te la aparto" : "Listo, queda apartada a tu nombre";
      return { drafts: [{ kind: "RESPUESTA", body: `${endSentence(`${confirmation}${priceText} hasta el ${until}`)}${depositText} Después de esa hora se libera.` }], escalate: false };
    }
    case "OFERTA": {
      const offer = ctx.offer;
      if (!offer) return { drafts: [], escalate: true };
      const ladder = [...approved.steps].sort((x, y) => x.cmp(y)); // menor → mayor
      if (offer.gte(approved.floorPrice)) {
        const agreedPrice = ctx.agreedPrice ?? offer;
        const counter = ladder.find((s) => s.gt(agreedPrice));
        const body = agreedPrice.gt(list)
          ? `Gracias por tu oferta de ${fmt(agreedPrice)}. Sí, acepto ese monto. ¿Cuándo puedes pasar?`
          : `Gracias por la oferta. Te la puedo dejar en ${fmt(agreedPrice)}. Si te interesa, dime cuándo puedes pasar y la separamos.`;
        const drafts: Draft[] = [{ kind: "ACEPTAR", body }];
        if (counter) drafts.push({ kind: "CONTRAOFERTA", body: `Gracias por la oferta. Te la puedo dejar en ${fmt(counter)}.` });
        return { drafts, escalate: false };
      }
      // Debajo del piso: nunca se acepta ni se menciona el piso. Contraoferta con el menor escalón (principal) o un
      // rechazo amable con el precio publicado; decide ella (escala a humano).
      const lowest = ladder[0] ?? list;
      return {
        drafts: [
          { kind: "CONTRAOFERTA", body: `Gracias por la oferta, en ese precio no me es posible. Te la puedo dejar en ${fmt(lowest)}.` },
          { kind: "RECHAZAR", body: `Gracias por la oferta, pero en ese precio no me es posible. Si te animas, sigue disponible en ${fmt(list)}.` },
        ],
        escalate: true,
      };
    }
  }
}

/** Vencimiento de la tarea de oferta: hoy a las 8 pm de Monterrey (o en 2 horas si ya es tarde). Antes era «en 1 hora». */
function offerTaskDue(now: Date) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Monterrey", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const tonight = new Date(`${ymd}T20:00:00-06:00`);
  const soon = new Date(now.getTime() + 2 * 3_600_000);
  return tonight > soon ? tonight : soon;
}

async function loadContext(tx: Prisma.TransactionClient, orgId: string, productId: string, version?: number) {
  const p = await lockProduct(tx, orgId, productId, version);
  const price = await tx.resaleApprovedPrice.findFirst({ where: { organizationId: orgId, productId, supersededAt: null } });
  const approved: Approved | null = price ? { listPrice: price.listPrice, floorPrice: price.floorPrice, steps: (price.negotiationSteps as string[]).map((s) => dec(s)) } : null;
  return { p, price, approved };
}

const findLatestOffer = (tx: Prisma.TransactionClient, orgId: string, productId: string, inquiryId: string) =>
  tx.resaleOffer.findFirst({ where: { organizationId: orgId, productId, inquiryId }, orderBy: latestOfferOrder });

const findActiveHold = (tx: Prisma.TransactionClient, orgId: string, productId: string, inquiryId?: string | null, holdId?: string | null) =>
  tx.resaleReservation.findFirst({
    where: { organizationId: orgId, productId, status: "ACTIVO", expiresAt: { gt: new Date() }, ...(holdId ? { id: holdId } : {}), ...(inquiryId ? { inquiryId } : {}) },
    orderBy: { createdAt: "desc" },
  });

export type ContactChoice = { id: string; name: string; decision: "use" | "rename" };

export class ResaleContactConflict extends Error {
  constructor(public contact: { id: string; name: string }) {
    super("Este teléfono ya pertenece a otro contacto");
  }
}

export async function createInquiry(a: Actor, input: { productId: string; contactName?: string | null; contactPhone?: string | null; channel?: ResaleChannel; note?: string | null; contactChoice?: ContactChoice; version?: number }) {
  const name = normalizeLine(input.contactName).slice(0, 120) || null;
  // Identidad (rondas 4 y 5): misma persona + mismo producto = la misma interesada. Primero por teléfono normalizado
  // (con restricción única en la base), luego por contacto del CRM y, sin teléfono ni contacto, por nombre. El
  // candado cubre desde la búsqueda del contacto: dos toques seguidos no crean dos contactos ni dos filas.
  const pk = phoneKey(input.contactPhone);
  const crmEnabled = pk ? await hasModule(a.orgId, "CRM") : false;
  const lockKey = pk ? `resale-contact:${a.orgId}:${pk}` : name ? `resale-inquiry:${a.orgId}:${input.productId}:${name.toLowerCase()}` : null;
  const { row, isNew, leadId, title, reactivated } = await prisma.$transaction(async (tx) => {
    if (lockKey) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    const p = await lockProduct(tx, a.orgId, input.productId, input.version);
    if (p.quantityOnHand <= 0) throw new UserError("Este producto ya no tiene piezas. Si te llegaron más, súmalas en «Corregir datos».");
    const findExisting = async (lead: string | null) =>
      (pk ? await tx.resaleInquiry.findFirst({ where: { organizationId: a.orgId, productId: p.id, contactPhoneKey: pk } }) : null) ??
      (lead ? await tx.resaleInquiry.findFirst({ where: { organizationId: a.orgId, productId: p.id, leadId: lead }, orderBy: { lastActivityAt: "desc" } }) : null) ??
      (!pk && !lead && name ? await tx.resaleInquiry.findFirst({ where: { organizationId: a.orgId, productId: p.id, leadId: null, contactPhoneKey: null, contactName: { equals: name, mode: "insensitive" } }, orderBy: { lastActivityAt: "desc" } }) : null);
    const contact = pk && crmEnabled ? await tx.lead.findFirst({
      where: { organizationId: a.orgId, deletedAt: null, phoneKey: pk },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }) : null;
    const prior = pk && !contact ? await tx.resaleInquiry.findFirst({
      where: { organizationId: a.orgId, contactPhoneKey: pk, contactName: { not: null } },
      orderBy: { createdAt: "asc" },
      select: { id: true, contactName: true },
    }) : null;
    const existing = contact ?? (prior?.contactName ? { id: prior.id, name: prior.contactName } : null);
    let chosenName = existing?.name ?? name;
    if (name && existing && normalizeLine(existing.name).toLowerCase() !== name.toLowerCase()) {
      const choice = input.contactChoice;
      if (choice?.id !== existing.id || choice.name !== existing.name) throw new ResaleContactConflict(existing);
      if (choice.decision === "rename") {
        chosenName = name;
        if (contact) {
          const updated = await tx.lead.updateMany({ where: { id: contact.id, name: contact.name, deletedAt: null }, data: { name } });
          if (!updated.count) throw new UserError("El contacto cambió. Vuelve a revisar su nombre.");
        }
        const links = contact ? { leadId: contact.id } : { contactPhoneKey: pk, leadId: null };
        await tx.resaleInquiry.updateMany({ where: { organizationId: a.orgId, ...links }, data: { contactName: name } });
        await tx.resaleReservation.updateMany({ where: { organizationId: a.orgId, ...(contact ? { leadId: contact.id } : { inquiry: links }) }, data: { contactName: name } });
        await tx.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: contact ? "lead.rename" : "resale.inquiry.rename", resource: contact ? "Lead" : "ResaleInquiry", resourceId: existing.id, metadata: { from: existing.name, to: name, via: "reventa" } } });
      }
    }
    const link = contact ? null : await ensureLeadForInquiry(a.orgId, a.userId, { name: chosenName, phone: input.contactPhone });
    const lead = contact?.id ?? link?.leadId ?? null;
    const candidate = await findExisting(lead);
    const found = candidate ? await lockInquiry(tx, a.orgId, p.id, candidate.id) : null;
    if (found) {
      // Completa lo que faltaba (teléfono o contacto) sin cambiar la identidad.
      const patch = { ...(pk && !found.contactPhoneKey ? { contactPhoneKey: pk } : {}), ...(lead && !found.leadId ? { leadId: lead } : {}), ...(chosenName && chosenName !== found.contactName ? { contactName: chosenName } : {}) };
      // Al volver a registrar a alguien se reactiva solo su ficha cerrada vigente.
      const reactivated = found.status === "NO_COMPRO" || found.status === "VENDIDO";
      const hadOffer = reactivated && (await tx.resaleOffer.count({ where: { organizationId: a.orgId, inquiryId: found.id } })) > 0;
      const phase = hadOffer ? "OFERTO" : "INTERESADO";
      const data: Prisma.ResaleInquiryUpdateInput = reactivated ? { ...patch, status: phase, lastActivityAt: new Date() } : patch;
      const row = Object.keys(data).length ? await tx.resaleInquiry.update({ where: { id: found.id }, data }) : found;
      return { row, isNew: false, leadId: row.leadId ?? lead, title: p.title, reactivated: reactivated ? phase : null } as const;
    }
    const created = await tx.resaleInquiry.create({
      data: { organizationId: a.orgId, productId: p.id, contactName: chosenName, contactPhoneKey: pk, leadId: lead, channel: input.channel ?? "FACEBOOK_MARKETPLACE", note: normalizeMultiline(input.note).slice(0, 1000) || null, createdById: a.userId },
    });
    await tx.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.inquiry.create", resource: "ResaleInquiry", resourceId: created.id, metadata: { productId: p.id } } });
    return { row: created, isNew: true, leadId: lead, title: p.title, reactivated: null };
  }, { timeout: 20_000 });
  if (!isNew) {
    if (reactivated) {
      await addResaleNote(a.orgId, leadId, a.userId, `Reventa: volvió a preguntar por «${title}».`);
      await syncInquiryToCrm(a.orgId, a.userId, row.id, reactivated);
    }
    return { ...(await prisma.resaleInquiry.findFirstOrThrow({ where: { id: row.id } })), reused: true };
  }
  if (!leadId) return { ...row, reused: false };
  await addResaleNote(a.orgId, leadId, a.userId, `Reventa: preguntó por «${title}» (${input.channel === "MERCADO_FISICO" ? "mercado físico" : input.channel === "WHATSAPP" ? "WhatsApp" : "Marketplace"}).`);
  await syncInquiryToCrm(a.orgId, a.userId, row.id, "INTERESADO");
  return { ...(await prisma.resaleInquiry.findFirstOrThrow({ where: { id: row.id } })), reused: false };
}

/** «Ya la atendí»: la usuaria respondió la oferta debajo del piso. */
export async function markOfferAttended(a: Actor, offerId: string, revision?: { productId: string; inquiryId: string; version: number }) {
  await prisma.$transaction(async (tx) => {
    if (revision) await lockInquiry(tx, a.orgId, revision.productId, revision.inquiryId, revision.version);
    const n = await resolveEscalatedOffers(a.orgId, a.userId, { offerId, inquiryId: revision?.inquiryId }, "RECHAZADA", tx);
    if (!n) throw new UserError("Esa oferta ya estaba atendida");
    if (revision) await tx.resaleInquiry.update({ where: { id: revision.inquiryId }, data: { updatedAt: new Date() } });
  });
}

export async function setInquiryStatus(a: Actor, inquiryId: string, status: "INTERESADO" | "NO_COMPRO", revision?: { productId: string; version: number }) {
  await prisma.$transaction(async (tx) => {
    if (revision) {
      const q = await lockInquiry(tx, a.orgId, revision.productId, inquiryId, revision.version);
      if (q.status === "VENDIDO" || q.status === "APARTADO") throw new UserError("Primero revisa la venta o el apartado de esta persona");
    }
    const n = await tx.resaleInquiry.updateMany({ where: { id: inquiryId, organizationId: a.orgId }, data: { status, lastActivityAt: new Date() } });
    if (!n.count) throw new UserError("Interesado no encontrado");
    if (status === "NO_COMPRO") await resolveEscalatedOffers(a.orgId, a.userId, { inquiryId }, "RECHAZADA", tx);
  });
  if (status === "NO_COMPRO") {
    const inq = await prisma.resaleInquiry.findFirstOrThrow({ where: { id: inquiryId }, include: { product: { select: { title: true } } } });
    await addResaleNote(a.orgId, inq.leadId, a.userId, `Reventa: no compró «${inq.product.title}».`);
  }
  await syncInquiryToCrm(a.orgId, a.userId, inquiryId, status === "NO_COMPRO" ? "NO_COMPRO" : "INTERESADO");
}

/**
 * Genera respuestas sugeridas, las valida y las guarda. Si el cliente ofrece debajo del piso, registra la oferta
 * como ESCALADA y crea una tarea para la usuaria (spec §11 criterio 5).
 */
export async function suggestReplies(a: Actor, input: { productId: string; intent: ReplyIntent; inquiryId?: string | null; customerOffer?: string | null; useListPrice?: boolean; reuseSavedOffer?: boolean; reservationId?: string | null; generatedBy?: "PLANTILLA" | "AGENTE"; version?: number; inquiryVersion?: number }) {
  const { result, newOffer, inquiry, title } = await prisma.$transaction(async (tx) => {
    const { p, price, approved } = await loadContext(tx, a.orgId, input.productId, input.version);
    const inquiry = input.inquiryId ? await lockInquiry(tx, a.orgId, p.id, input.inquiryId, input.inquiryVersion) : null;
    const reuse = input.intent === "OFERTA" && input.reuseSavedOffer;
    let savedOffer = reuse && inquiry ? await findLatestOffer(tx, a.orgId, p.id, inquiry.id) : null;
    if (reuse && !savedOffer) throw new UserError("Esta persona aún no tiene una oferta guardada");
    const newOffer = input.intent === "OFERTA" && !reuse ? parseMoney(input.customerOffer, "oferta") : null;
    const offer = savedOffer?.amount ?? newOffer;
    if (input.intent === "OFERTA" && (!offer || offer.lte(0))) throw new UserError("Escribe cuánto ofreció");
    const canReplyFromHistory = reuse && inquiry?.status === "NO_COMPRO" && p.quantityOnHand <= 0;
    if (inquiry && offer && !canReplyFromHistory && (inquiry.status === "VENDIDO" || inquiry.status === "NO_COMPRO" || (newOffer && inquiry.status === "APARTADO"))) {
      throw new UserError("Revisa el estado de esta persona antes de registrar otra oferta");
    }
    const savedAgreement = savedOffer?.agreedPrice;
    const agreedPrice = offer && approved && offer.gte(approved.floorPrice)
      ? savedAgreement?.gte(approved.floorPrice) ? savedAgreement
        : offer.gt(approved.listPrice) && (input.useListPrice || input.generatedBy === "AGENTE") ? approved.listPrice : offer
      : null;
    const requestedIntent = reuse && inquiry?.status === "APARTADO" ? "APARTAR" : input.intent;
    const hold = requestedIntent === "APARTAR" ? await findActiveHold(tx, a.orgId, p.id, input.inquiryId, input.reservationId) : null;
    const reservationUntil = hold?.expiresAt ?? null;
    const reservation = hold ? { agreedPrice: hold.agreedPrice, deposit: hold.depositMxn, quantity: hold.quantity } : null;
    // Un apartado confirmado se comunica aunque el producto ya no esté «disponible» (está apartado para esta persona).
    const availableForDraft = hold ? 1 : availableToOffer(p);
    // Sin piezas libres, cualquier pregunta se contesta con «no disponible» (sin precios).
    const pricePending = !approved && canConfirmPrice(p, requestedIntent);
    const intent: ReplyIntent = availableForDraft <= 0 && !pricePending ? "NO_DISPONIBLE" : requestedIntent;
    const { drafts, escalate } = pricePending
      ? { drafts: [{ kind: "RESPUESTA", body: "Hola, gracias por escribir. Déjame confirmar el precio y te aviso." }] satisfies Draft[], escalate: true }
      : draftReplies(intent, { title: p.title, approved, available: availableForDraft, offer, agreedPrice, reservationUntil, reservation });

    // Una oferta nueva del mismo interesado deja atendidas las anteriores (no se acumulan avisos viejos).
    if (newOffer && inquiry) await resolveEscalatedOffers(a.orgId, a.userId, { inquiryId: inquiry.id }, "RECHAZADA", tx);
    let taskId: string | null = null;
    if (escalate && !reuse) {
      const why = !approved ? "no tiene precio aprobado" : newOffer ? `${inquiry?.contactName ?? "Alguien"} ofreció ${fmt(newOffer)} (menos de lo que aceptas)` : "necesita que respondas tú";
      taskId = await createLeadTask(a.orgId, a.userId, { leadId: inquiry?.leadId ?? null, opportunityId: inquiry?.opportunityId ?? null, title: `Reventa: ${p.title} — ${why}`, dueAt: offerTaskDue(new Date()), priority: "HIGH" }, tx);
    }
    const generatedAt = new Date();
    if (newOffer) {
      const belowFloor = Boolean(approved && newOffer.lt(approved.floorPrice));
      savedOffer = await tx.resaleOffer.create({ data: { organizationId: a.orgId, productId: p.id, inquiryId: input.inquiryId ?? null, amount: newOffer, agreedPrice: intent === "OFERTA" ? agreedPrice : null, belowFloor, status: belowFloor ? "ESCALADA" : "RECIBIDA", taskId: belowFloor ? taskId : null, createdById: a.userId } });
      if (input.inquiryId) await tx.resaleInquiry.update({ where: { id: input.inquiryId }, data: { status: "OFERTO", lastActivityAt: generatedAt } });
    }
    const currentInquiry = inquiry ? await tx.resaleInquiry.findUniqueOrThrow({ where: { id: inquiry.id } }) : null;
    const templateContext = {
      intent: requestedIntent,
      holdId: hold?.id ?? null,
      key: replyContextKey(requestedIntent, { product: p, price, inquiry: currentInquiry, offer: inquiry ? savedOffer : null, hold }),
    };
    const replies = [] as { id: string; body: string; kind: Draft["kind"]; ok: boolean; reasons: BlockReason[] }[];
    const holdTotal = reservation?.agreedPrice?.times(reservation.quantity);
    const holdDeposit = reservation?.deposit;
    const informational = pricePending || intent === "NO_DISPONIBLE";
    for (const d of drafts) {
      const v = validateCustomerMessage(d.body, {
        // Los textos informativos no ofrecen el producto ni un precio.
        productStatus: informational || (intent === "APARTAR" && reservationUntil) ? "DISPONIBLE" : p.status,
        available: informational ? 1 : availableForDraft,
        approved: informational ? { listPrice: 0, floorPrice: 0, steps: [] } : approved ? { listPrice: approved.listPrice, floorPrice: approved.floorPrice, steps: approved.steps } : null,
        unitCost: p.unitCost,
        confirmedAmounts: d.kind === "ACEPTAR" && agreedPrice ? [agreedPrice]
          : intent === "APARTAR" && holdTotal ? [holdTotal, ...(holdDeposit?.gt(0) ? [holdDeposit, holdTotal.minus(holdDeposit)] : [])]
          : undefined,
        allowReservationTalk: intent === "APARTAR" && Boolean(reservationUntil),
        productText: [p.title, p.brand, p.variant],
      });
      const row = await tx.resaleSuggestedReply.create({
        data: { organizationId: a.orgId, productId: p.id, inquiryId: input.inquiryId ?? null, customerOffer: offer, productVersion: p.version, inquiryVersion: currentInquiry?.version ?? null, templateContext, createdAt: generatedAt, body: d.body, kind: d.kind, status: v.ok ? "LISTA" : "BLOQUEADA", reasons: v.reasons, generatedBy: input.generatedBy ?? "PLANTILLA", taskId, createdById: a.userId },
      });
      replies.push({ id: row.id, body: d.body, kind: d.kind, ok: v.ok, reasons: v.reasons });
    }
    return { newOffer, inquiry, title: p.title, result: { replies, escalated: escalate, taskId, agreedPrice: intent === "OFERTA" ? agreedPrice?.toString() ?? null : null } };
  });
  if (newOffer && inquiry) {
    await addResaleNote(a.orgId, inquiry.leadId, a.userId, `Reventa: ofreció ${fmt(newOffer)} por «${title}».`);
    await syncInquiryToCrm(a.orgId, a.userId, inquiry.id, "OFERTO");
  }
  return result;
}


/** La copia comprueba los mismos datos que se usaron al generar la respuesta. */
export async function replyForCopy(a: Actor, replyId: string) {
  return prisma.$transaction(async (tx) => {
    const reply = await tx.resaleSuggestedReply.findFirst({ where: { id: replyId, organizationId: a.orgId, status: "LISTA" } });
    const refreshMessage = "Vuelve a generar la respuesta para actualizarla";
    if (!reply || reply.productVersion === null || (reply.inquiryId && reply.inquiryVersion === null)) throw new UserError(refreshMessage);
    const template = readTemplateContext(reply.templateContext);
    const { p, price } = await loadContext(tx, a.orgId, reply.productId, template ? undefined : reply.productVersion);
    const inquiry = reply.inquiryId ? await lockInquiry(tx, a.orgId, p.id, reply.inquiryId, template ? undefined : reply.inquiryVersion ?? undefined) : null;
    if (!template) return reply.body;
    const hold = template.holdId ? await findActiveHold(tx, a.orgId, p.id, reply.inquiryId, template.holdId) : null;
    const offer = template.intent === "OFERTA" && inquiry ? await findLatestOffer(tx, a.orgId, p.id, inquiry.id) : null;
    if (template.key !== replyContextKey(template.intent, { product: p, price, inquiry, offer, hold })) {
      if (p.version !== reply.productVersion) await lockProduct(tx, a.orgId, p.id, reply.productVersion);
      if (inquiry && inquiry.version !== reply.inquiryVersion) await lockInquiry(tx, a.orgId, p.id, inquiry.id, reply.inquiryVersion ?? undefined);
      throw new UserError(refreshMessage);
    }
    return reply.body;
  });
}
