import { Prisma, type ResaleChannel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/modules";
import { phoneKey } from "@/lib/phone";
import { UserError } from "@/lib/user-error";
import { dec } from "./pricing";
import { endSentence, fmtMoney } from "./labels";
import { parseMoney, type Actor } from "./inventory";
import { validateCustomerMessage, type BlockReason } from "./validator";
import { addResaleNote, createLeadTask, ensureLeadForInquiry, resolveEscalatedOffers, syncInquiryToCrm } from "./crm";
import { normalizeLine, normalizeMultiline } from "@/lib/text";

/**
 * Respuestas sugeridas (Fase 1, spec §8). Son PLANTILLAS determinísticas: no hay IA simulada. La usuaria las
 * copia y las pega en Marketplace/WhatsApp; Reymen no envía nada. Cada texto pasa por el validador: si falla,
 * queda BLOQUEADA y no se ofrece para copiar.
 */
export type ReplyIntent = "DISPONIBLE" | "PRECIO" | "OFERTA" | "APARTAR" | "NO_DISPONIBLE";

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
      return { drafts: [{ kind: "RESPUESTA", body: `${endSentence(`Listo, queda apartada a tu nombre${priceText} hasta el ${until}`)}${depositText} Después de esa hora se libera.` }], escalate: false };
    }
    case "OFERTA": {
      const offer = ctx.offer;
      if (!offer) return { drafts: [], escalate: true };
      const ladder = [...approved.steps].sort((x, y) => x.cmp(y)); // menor → mayor
      if (offer.gte(approved.floorPrice)) {
        const agreedPrice = ctx.agreedPrice ?? offer;
        const counter = ladder.find((s) => s.gt(agreedPrice));
        const drafts: Draft[] = [{ kind: "ACEPTAR", body: `Gracias por la oferta. Te la puedo dejar en ${fmt(agreedPrice)}. Si te interesa, dime cuándo puedes pasar y la separamos.` }];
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

async function loadContext(orgId: string, productId: string) {
  const p = await prisma.resaleProduct.findFirst({ where: { id: productId, organizationId: orgId, deletedAt: null } });
  if (!p) throw new UserError("Producto no encontrado");
  const price = await prisma.resaleApprovedPrice.findFirst({ where: { organizationId: orgId, productId, supersededAt: null } });
  const approved: Approved | null = price ? { listPrice: price.listPrice, floorPrice: price.floorPrice, steps: (price.negotiationSteps as string[]).map((s) => dec(s)) } : null;
  return { p, approved };
}

export type ContactChoice = { id: string; name: string; decision: "use" | "rename" };

export class ResaleContactConflict extends Error {
  constructor(public contact: { id: string; name: string }) {
    super("Este teléfono ya pertenece a otro contacto");
  }
}

export async function createInquiry(a: Actor, input: { productId: string; contactName?: string | null; contactPhone?: string | null; channel?: ResaleChannel; note?: string | null; contactChoice?: ContactChoice }) {
  const p = await prisma.resaleProduct.findFirst({ where: { id: input.productId, organizationId: a.orgId, deletedAt: null }, select: { id: true, title: true, quantityOnHand: true } });
  if (!p) throw new UserError("Producto no encontrado");
  if (p.quantityOnHand <= 0) throw new UserError("Este producto ya no tiene piezas. Si te llegaron más, súmalas en «Corregir datos».");
  const name = normalizeLine(input.contactName).slice(0, 120) || null;
  // Identidad (rondas 4 y 5): misma persona + mismo producto = la misma interesada. Primero por teléfono normalizado
  // (con restricción única en la base), luego por contacto del CRM y, sin teléfono ni contacto, por nombre. El
  // candado cubre desde la búsqueda del contacto: dos toques seguidos no crean dos contactos ni dos filas.
  const pk = phoneKey(input.contactPhone);
  const crmEnabled = pk ? await hasModule(a.orgId, "CRM") : false;
  const lockKey = pk ? `resale-contact:${a.orgId}:${pk}` : name ? `resale-inquiry:${a.orgId}:${p.id}:${name.toLowerCase()}` : null;
  const findExisting = async (db: Prisma.TransactionClient | typeof prisma, lead: string | null) =>
    (pk ? await db.resaleInquiry.findFirst({ where: { organizationId: a.orgId, productId: p.id, contactPhoneKey: pk } }) : null) ??
    (lead ? await db.resaleInquiry.findFirst({ where: { organizationId: a.orgId, productId: p.id, leadId: lead }, orderBy: { lastActivityAt: "desc" } }) : null) ??
    (!pk && !lead && name ? await db.resaleInquiry.findFirst({ where: { organizationId: a.orgId, productId: p.id, leadId: null, contactPhoneKey: null, contactName: { equals: name, mode: "insensitive" } }, orderBy: { lastActivityAt: "desc" } }) : null);
  const { row, isNew, leadId } = await prisma.$transaction(async (tx) => {
    if (lockKey) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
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
    const found = await findExisting(tx, lead);
    if (found) {
      // Completa lo que faltaba (teléfono o contacto) sin cambiar la identidad.
      const patch = { ...(pk && !found.contactPhoneKey ? { contactPhoneKey: pk } : {}), ...(lead && !found.leadId ? { leadId: lead } : {}), ...(chosenName && chosenName !== found.contactName ? { contactName: chosenName } : {}) };
      const row = Object.keys(patch).length ? await tx.resaleInquiry.update({ where: { id: found.id }, data: patch }) : found;
      return { row, isNew: false, leadId: row.leadId ?? lead };
    }
    const created = await tx.resaleInquiry.create({
      data: { organizationId: a.orgId, productId: p.id, contactName: chosenName, contactPhoneKey: pk, leadId: lead, channel: input.channel ?? "FACEBOOK_MARKETPLACE", note: normalizeMultiline(input.note).slice(0, 1000) || null, createdById: a.userId },
    });
    await tx.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.inquiry.create", resource: "ResaleInquiry", resourceId: created.id, metadata: { productId: p.id } } });
    return { row: created, isNew: true, leadId: lead };
  }, { timeout: 20_000 });
  if (!isNew) {
    // Si había quedado «no compró» (o compró y vuelve por otra pieza), se reactiva; si sigue activo, se deja igual.
    if (row.status === "NO_COMPRO" || row.status === "VENDIDO") {
      const hadOffer = (await prisma.resaleOffer.count({ where: { organizationId: a.orgId, inquiryId: row.id } })) > 0;
      const phase = hadOffer ? "OFERTO" : "INTERESADO";
      await prisma.resaleInquiry.update({ where: { id: row.id }, data: { status: phase, lastActivityAt: new Date() } });
      await addResaleNote(a.orgId, leadId, a.userId, `Reventa: volvió a preguntar por «${p.title}».`);
      await syncInquiryToCrm(a.orgId, a.userId, row.id, phase);
    }
    return { ...(await prisma.resaleInquiry.findFirstOrThrow({ where: { id: row.id } })), reused: true };
  }
  if (!leadId) return { ...row, reused: false };
  await addResaleNote(a.orgId, leadId, a.userId, `Reventa: preguntó por «${p.title}» (${input.channel === "MERCADO_FISICO" ? "mercado físico" : input.channel === "WHATSAPP" ? "WhatsApp" : "Marketplace"}).`);
  await syncInquiryToCrm(a.orgId, a.userId, row.id, "INTERESADO");
  return { ...(await prisma.resaleInquiry.findFirstOrThrow({ where: { id: row.id } })), reused: false };
}

/** «Ya la atendí»: la usuaria respondió la oferta debajo del piso. */
export async function markOfferAttended(a: Actor, offerId: string) {
  const n = await resolveEscalatedOffers(a.orgId, a.userId, { offerId });
  if (!n) throw new UserError("Esa oferta ya estaba atendida");
}

export async function setInquiryStatus(a: Actor, inquiryId: string, status: "INTERESADO" | "NO_COMPRO") {
  const n = await prisma.resaleInquiry.updateMany({ where: { id: inquiryId, organizationId: a.orgId }, data: { status, lastActivityAt: new Date() } });
  if (!n.count) throw new UserError("Interesado no encontrado");
  if (status === "NO_COMPRO") {
    await resolveEscalatedOffers(a.orgId, a.userId, { inquiryId });
    const inq = await prisma.resaleInquiry.findFirstOrThrow({ where: { id: inquiryId }, include: { product: { select: { title: true } } } });
    await addResaleNote(a.orgId, inq.leadId, a.userId, `Reventa: no compró «${inq.product.title}».`);
  }
  await syncInquiryToCrm(a.orgId, a.userId, inquiryId, status === "NO_COMPRO" ? "NO_COMPRO" : "INTERESADO");
}

/**
 * Genera respuestas sugeridas, las valida y las guarda. Si el cliente ofrece debajo del piso, registra la oferta
 * como ESCALADA y crea una tarea para la usuaria (spec §11 criterio 5).
 */
export async function suggestReplies(a: Actor, input: { productId: string; intent: ReplyIntent; inquiryId?: string | null; customerOffer?: string | null; useListPrice?: boolean; reservationId?: string | null; generatedBy?: "PLANTILLA" | "AGENTE" }) {
  const { p, approved } = await loadContext(a.orgId, input.productId);
  const offer = parseMoney(input.customerOffer, "oferta");
  if (input.intent === "OFERTA" && (!offer || offer.lte(0))) throw new UserError("Escribe cuánto ofreció");
  const agreedPrice = offer && approved && offer.gte(approved.floorPrice)
    ? offer.gt(approved.listPrice) && (input.useListPrice || input.generatedBy === "AGENTE")
      ? approved.listPrice
      : offer
    : null;
  const available = p.status === "DISPONIBLE" ? p.quantityOnHand - p.quantityReserved : 0;
  let reservationUntil: Date | null = null;
  let reservation: { agreedPrice: Prisma.Decimal | null; deposit: Prisma.Decimal | null; quantity: number } | null = null;
  if (input.intent === "APARTAR") {
    const r = await prisma.resaleReservation.findFirst({ where: { organizationId: a.orgId, productId: p.id, status: "ACTIVO", ...(input.reservationId ? { id: input.reservationId } : {}), ...(input.inquiryId ? { inquiryId: input.inquiryId } : {}) }, orderBy: { createdAt: "desc" } });
    reservationUntil = r?.expiresAt ?? null;
    reservation = r ? { agreedPrice: r.agreedPrice, deposit: r.depositMxn, quantity: r.quantity } : null;
  }
  // Un apartado confirmado se comunica aunque el producto ya no esté «disponible» (está apartado para esta persona).
  const availableForDraft = input.intent === "APARTAR" && reservationUntil ? 1 : available;
  // Sin piezas libres, cualquier pregunta se contesta con «no disponible» (sin precios).
  const intent: ReplyIntent = availableForDraft <= 0 ? "NO_DISPONIBLE" : input.intent;
  const { drafts, escalate } = draftReplies(intent, { title: p.title, approved, available: availableForDraft, offer, agreedPrice, reservationUntil, reservation });

  const inquiry = input.inquiryId ? await prisma.resaleInquiry.findFirst({ where: { id: input.inquiryId, organizationId: a.orgId, productId: p.id } }) : null;
  if (input.inquiryId && !inquiry) throw new UserError("Interesado no encontrado");
  // Una oferta nueva del mismo interesado deja atendidas las anteriores (no se acumulan avisos viejos).
  if (offer && inquiry) await resolveEscalatedOffers(a.orgId, a.userId, { inquiryId: inquiry.id });
  let taskId: string | null = null;
  if (escalate) {
    const why = !approved ? "no tiene precio aprobado" : input.intent === "OFERTA" ? `${inquiry?.contactName ?? "Alguien"} ofreció ${fmt(offer!)} (debajo de tu piso)` : "necesita que respondas tú";
    taskId = await createLeadTask(a.orgId, a.userId, { leadId: inquiry?.leadId ?? null, opportunityId: inquiry?.opportunityId ?? null, title: `Reventa: ${p.title} — ${why}`, dueAt: offerTaskDue(new Date()), priority: "HIGH" });
  }
  const result = await prisma.$transaction(async (tx) => {
    const generatedAt = new Date();
    if (offer && approved) {
      const belowFloor = offer.lt(approved.floorPrice);
      await tx.resaleOffer.create({ data: { organizationId: a.orgId, productId: p.id, inquiryId: input.inquiryId ?? null, amount: offer, agreedPrice: intent === "OFERTA" ? agreedPrice : null, belowFloor, status: belowFloor ? "ESCALADA" : "RECIBIDA", taskId: belowFloor ? taskId : null, createdById: a.userId } });
      if (input.inquiryId) await tx.resaleInquiry.update({ where: { id: input.inquiryId }, data: { status: "OFERTO", lastActivityAt: generatedAt } });
    }
    const replies = [] as { id: string; body: string; kind: Draft["kind"]; ok: boolean; reasons: BlockReason[] }[];
    const holdTotal = reservation?.agreedPrice?.times(reservation.quantity);
    const holdDeposit = reservation?.deposit;
    for (const d of drafts) {
      const v = validateCustomerMessage(d.body, {
        // «No disponible» no ofrece nada: se valida con escalera vacía, así cualquier monto queda bloqueado.
        productStatus: intent === "NO_DISPONIBLE" || (intent === "APARTAR" && reservationUntil) ? "DISPONIBLE" : p.status,
        available: intent === "NO_DISPONIBLE" ? 1 : availableForDraft,
        approved: intent === "NO_DISPONIBLE" ? { listPrice: 0, floorPrice: 0, steps: [] } : approved ? { listPrice: approved.listPrice, floorPrice: approved.floorPrice, steps: approved.steps } : null,
        unitCost: p.unitCost,
        confirmedAmounts: d.kind === "ACEPTAR" && agreedPrice ? [agreedPrice]
          : intent === "APARTAR" && holdTotal ? [holdTotal, ...(holdDeposit?.gt(0) ? [holdDeposit, holdTotal.minus(holdDeposit)] : [])]
          : undefined,
        allowReservationTalk: input.intent === "APARTAR",
        productText: [p.title, p.brand, p.variant],
      });
      const row = await tx.resaleSuggestedReply.create({
        data: { organizationId: a.orgId, productId: p.id, inquiryId: input.inquiryId ?? null, customerOffer: offer, createdAt: generatedAt, body: d.body, kind: d.kind, status: v.ok ? "LISTA" : "BLOQUEADA", reasons: v.reasons, generatedBy: input.generatedBy ?? "PLANTILLA", taskId, createdById: a.userId },
      });
      replies.push({ id: row.id, body: d.body, kind: d.kind, ok: v.ok, reasons: v.reasons });
    }
    return { replies, escalated: escalate, taskId, agreedPrice: intent === "OFERTA" ? agreedPrice?.toString() ?? null : null };
  });
  if (offer && inquiry) {
    await addResaleNote(a.orgId, inquiry.leadId, a.userId, `Reventa: ofreció ${fmt(offer)} por «${p.title}».`);
    await syncInquiryToCrm(a.orgId, a.userId, inquiry.id, "OFERTO");
  }
  return result;
}
