import { UnsavedChanges } from "@/components/resale/UnsavedChanges";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/modules";
import { pieceBreakdown, pieceCounts } from "@/lib/resale/stock";
import { getResaleContext } from "@/lib/resale/context";
import { currentCalculation, expireReservations, getResaleSettings } from "@/lib/resale/inventory";
import { buildListingText } from "@/lib/resale/marketplace";
import { aiDescriptionsAvailable } from "@/lib/resale/description";
import { healInquiryLeads, mergeDuplicateInquiries, reconcileInquiryCrm } from "@/lib/resale/crm";
import { profitAt } from "@/lib/resale/pricing";
import { latestOfferOrder, readTemplateContext, replyContextKey } from "@/lib/resale/reply-context";
import { CHANNEL_LABEL, CONDITION_LABEL, SOURCE_LABEL, fmtDateTime, fmtMoney, tr } from "@/lib/resale/labels";
import { BackLink, Pill, StatusPill, card } from "@/components/resale/ui";
import { PriceSection } from "@/components/resale/PriceSection";
import { SellAndReserve } from "@/components/resale/SellAndReserve";
import { MarketplaceSection } from "@/components/resale/MarketplaceSection";
import { InquiriesSection } from "@/components/resale/InquiriesSection";
import { ProductEditor } from "@/components/resale/ProductEditor";
import { ProductRevisionReview } from "@/components/resale/ProductRevisionReview";
import { PhotoStrip } from "@/components/resale/PhotoStrip";
import { ResaleNav } from "@/components/resale/ResaleNav";
import { UndoShrink } from "@/components/resale/UndoShrink";
import { isTestEnv } from "@/lib/app-env";

const MOVE_LABEL: Record<string, { es: string; en: string }> = {
  ALTA: { es: "Alta", en: "Added" }, AJUSTE: { es: "Ajuste", en: "Adjustment" }, APARTADO: { es: "Apartado", en: "Reserved" }, LIBERACION: { es: "Liberado", en: "Released" },
  VENTA: { es: "Venta", en: "Sale" }, CANCELACION_VENTA: { es: "Venta deshecha", en: "Sale undone" }, MERMA: { es: "Merma", en: "Shrinkage" },
};

export default async function ResaleProductPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getResaleContext();
  const { id } = await params;
  await expireReservations(new Date(), { organizationId: ctx.organizationId });
  // Datos de antes de la ronda 4: misma persona en dos filas y etapas del CRM que no coinciden. Se corrigen al abrir.
  await mergeDuplicateInquiries(ctx.organizationId, ctx.userId, id);
  await reconcileInquiryCrm(ctx.organizationId, ctx.userId, { productId: id });
  const p = await prisma.resaleProduct.findFirst({
    where: { id, organizationId: ctx.organizationId, deletedAt: null },
    include: {
      photos: { select: { id: true, isCover: true }, orderBy: { sortOrder: "asc" } },
      prices: { orderBy: { approvedAt: "desc" } },
      listings: { orderBy: { createdAt: "desc" } },
      reservations: { where: { status: "ACTIVO" }, orderBy: { expiresAt: "asc" }, include: { lead: { select: { phone: true, name: true } }, inquiry: { select: { channel: true, contactPhoneKey: true, contactName: true } } } },
      // Todos los interesados (también los que ya compraron o no compraron): el historial se conserva.
      inquiries: { orderBy: { lastActivityAt: "desc" }, take: 50, include: { offers: { orderBy: latestOfferOrder, take: 1 } } },
      movements: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!p) notFound();
  const t = tr(ctx.lang);
  const lang = ctx.lang;
  const [{ calc }, settings, research, crmEnabled] = await Promise.all([
    currentCalculation(ctx.organizationId, p.id),
    getResaleSettings(ctx.organizationId),
    prisma.resalePriceResearch.findFirst({ where: { organizationId: ctx.organizationId, productId: p.id }, orderBy: { researchedAt: "desc" }, include: { evidence: { orderBy: { observedAt: "desc" } } } }),
    hasModule(ctx.organizationId, "CRM"),
  ]);
  // Contactos fusionados o borrados en el CRM: se reparan antes de mostrar «Ver contacto» (nunca un 404).
  const leadOf = await healInquiryLeads(ctx.organizationId, ctx.userId, p.inquiries);
  const contacts = new Map((await prisma.lead.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null, id: { in: [...leadOf.values()].filter((x): x is string => Boolean(x)) } }, select: { id: true, phone: true, name: true } })).map((l) => [l.id, l]));
  // Respuestas recientes con los mismos datos que se validan al copiar.
  const price = p.prices.find((x) => !x.supersededAt) ?? null;
  const openInquiries = p.inquiries.filter((q) => ["INTERESADO", "OFERTO", "APARTADO"].includes(q.status));
  const outOfStockInquiries = p.quantityOnHand <= 0 ? p.inquiries.filter((q) => q.status === "NO_COMPRO" && q.offers.length > 0) : [];
  const replyable = [...openInquiries, ...outOfStockInquiries];
  const replyRows = replyable.length ? await prisma.resaleSuggestedReply.findMany({ where: { organizationId: ctx.organizationId, inquiryId: { in: replyable.map((q) => q.id) } }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, inquiryId: true, body: true, kind: true, customerOffer: true, status: true, reasons: true, createdAt: true, productVersion: true, inquiryVersion: true, templateContext: true } }) : [];
  const latestReplies = new Map<string, { id: string; body: string; kind: string; ok: boolean; reasons: string[] }[]>();
  const outdatedReplies = new Set<string>();
  for (const q of replyable) {
    const rows = replyRows.filter((r) => r.inquiryId === q.id);
    if (!rows.length) continue;
    const last = rows[0];
    const template = readTemplateContext(last.templateContext);
    const hold = p.reservations.find((r) => r.id === template?.holdId && r.expiresAt > new Date()) ?? null;
    const current = template
      ? template.key === replyContextKey(template.intent, { product: p, price, inquiry: q, offer: q.offers[0] ?? null, hold })
      : last.productVersion === p.version && last.inquiryVersion === q.version && last.createdAt >= q.lastActivityAt;
    if (!current) {
      outdatedReplies.add(q.id);
      continue;
    }
    const newest = rows[0].createdAt.getTime();
    // Solo las del mismo momento y la misma oferta (nunca se mezclan respuestas de ofertas distintas).
    const offerKey = rows[0].customerOffer?.toString() ?? null;
    latestReplies.set(q.id, rows.filter((r) => r.createdAt.getTime() === newest && (r.customerOffer?.toString() ?? null) === offerKey).reverse().map((r) => ({ id: r.id, body: r.body, kind: r.kind ?? "RESPUESTA", ok: r.status === "LISTA", reasons: r.reasons })));
  }
  const costTotal = p.unitCost ? p.unitCost.plus(p.extraCosts) : null;
  const available = p.quantityOnHand - p.quantityReserved;
  const soldOut = p.quantityOnHand <= 0;
  const saleIds = p.movements.flatMap((m) => m.refType === "ResaleSale" && m.refId ? [m.refId] : []);
  const [counts, priceEvents, saleHistory] = await Promise.all([
    pieceCounts(ctx.organizationId, [p.id]),
    prisma.auditLog.findMany({
      where: { organizationId: ctx.organizationId, resource: "ResaleProduct", resourceId: p.id, action: { in: ["resale.price.approve", "resale.price.change", "resale.price.inputs_changed"] } },
      orderBy: { createdAt: "desc" },
    }),
    saleIds.length ? prisma.resaleSaleItem.findMany({
      where: { organizationId: ctx.organizationId, productId: p.id, saleId: { in: saleIds } },
      select: { saleId: true, unitPrice: true, lineProfit: true },
    }) : [],
  ]);
  const saleByMovement = new Map(saleHistory.map((item) => [item.saleId, item]));
  const pieces = counts.get(p.id);
  const lostQty = pieces?.lost ?? 0;
  const lost = p.status === "MERMA";
  const breakdown = pieceBreakdown(lang, p.quantityOnHand, p.quantityReserved, pieces);
  const metadata = (value: unknown) => (value ?? {}) as Record<string, string | null | undefined>;
  const priceAudit = new Map(priceEvents.map((event) => [metadata(event.metadata).priceId, metadata(event.metadata)]));
  const history = [
    ...p.prices.map((entry) => {
      const event = priceAudit.get(entry.id);
      return {
        id: entry.id, list: entry.listPrice.toString(), floor: entry.floorPrice.toString(), at: entry.approvedAt.toISOString(),
        reason: entry.overrideReason ?? event?.reason ?? t("Precio aprobado", "Approved price"),
        profitAtList: event?.profitAtList ?? null, profitAtFloor: event?.profitAtFloor ?? null,
        minProfit: event?.minProfit, previousMinProfit: event?.previousMinProfit,
      };
    }),
    ...priceEvents.filter((event) => event.action === "resale.price.inputs_changed" && !metadata(event.metadata).priceId).map((event) => {
      const data = metadata(event.metadata);
      return {
        id: event.id, list: data.list ?? null, floor: data.floor ?? null, at: event.createdAt.toISOString(),
        reason: data.reason ?? null, profitAtList: data.profitAtList ?? null, profitAtFloor: data.profitAtFloor ?? null,
        minProfit: data.minProfit ?? null, previousMinProfit: data.previousMinProfit ?? null,
      };
    }),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const s = (d: { toString(): string } | null | undefined) => (d ? d.toString() : null);
  const listing = buildListingText(p, price ? price.listPrice.toString() : null);

  return (
    <UnsavedChanges lang={lang}>
    <div className="mx-auto max-w-md space-y-3.5 pb-[calc(7rem+env(safe-area-inset-bottom))] text-slate-900">
      <BackLink href="/portal/reventa?v=productos">{t("Productos", "Products")}</BackLink>
      <ProductRevisionReview key={p.id} id={p.id} version={p.version} lang={lang}>
      <div className={card}>
        <PhotoStrip productId={p.id} photos={p.photos} lang={lang} readOnly={soldOut} />
        <p className="mt-3 text-2xl font-black leading-tight">{p.title}</p>
        <p className="text-sm text-slate-500">{p.sku}{p.brand ? ` · ${p.brand}` : ""}{p.variant ? ` · ${p.variant}` : ""}</p>
        {p.description && <p className="mt-2 whitespace-pre-wrap break-words text-[15px] text-slate-700 [overflow-wrap:anywhere]" data-testid="product-description">{p.description}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <StatusPill status={p.status} lang={lang} />
          <Pill>{CONDITION_LABEL[p.condition][lang]}</Pill>
          <Pill tone={available > 0 ? "blue" : "slate"}><span data-testid="piece-breakdown">{breakdown}</span></Pill>
        </div>
        {lostQty > 0 && <UndoShrink lang={lang} productId={p.id} version={p.version} lostQty={lostQty} />}
      </div>

      <section id="precio">
        <PriceSection
          soldOut={soldOut}
          lost={lost}
          lang={lang}
          productId={p.id}
          version={p.version}
          condition={p.condition}
          hasCost={Boolean(costTotal)}
          minProfitSet={(p.minProfitMxn ?? settings.minProfitMxn) !== null}
          approved={price ? { listPrice: price.listPrice.toString(), floorPrice: price.floorPrice.toString(), steps: price.negotiationSteps as string[], isManual: price.isManual, profitAtList: costTotal ? profitAt(price.listPrice, costTotal).toString() : null, profitAtFloor: costTotal ? profitAt(price.floorPrice, costTotal).toString() : null, approvedAt: price.approvedAt.toISOString(), overrideReason: price.overrideReason } : null}
          calc={{ newPriceReference: s(calc.newPriceReference), marketCeiling: s(calc.marketCeiling), profitableFloor: s(calc.profitableFloor), suggestedListPrice: s(calc.suggestedListPrice), suggestedFloorPrice: s(calc.suggestedFloorPrice), steps: calc.negotiationSteps.map(String), confidence: calc.confidence, flags: calc.flags, costTotal: s(calc.costTotal) }}
          evidence={(research?.evidence ?? []).map((e) => ({ id: e.id, source: SOURCE_LABEL[e.sourceType][lang], sourceName: e.sourceName, url: e.sourceUrl, price: e.observedPrice.toString(), sold: e.isSoldPrice, observedAt: e.observedAt.toISOString(), condition: CONDITION_LABEL[e.condition][lang] }))}
          history={history}
        />
      </section>

      <section id="vender" className="scroll-mt-4">
      <SellAndReserve
        lang={lang}
        productId={p.id}
        version={p.version}
        title={p.title}
        available={available}
        status={p.status}
        listPrice={price?.listPrice.toString() ?? null}
        floorPrice={price?.floorPrice.toString() ?? null}
        costTotal={s(costTotal)}
        reservationHours={settings.reservationHours}
        reservations={p.reservations.map((r) => ({ id: r.id, contactName: r.lead?.name ?? r.inquiry?.contactName ?? r.contactName, contactPhone: r.lead?.phone ?? r.inquiry?.contactPhoneKey ?? null, quantity: r.quantity, expiresAt: r.expiresAt.toISOString(), agreedPrice: s(r.agreedPrice), deposit: s(r.depositMxn), channel: r.inquiry?.channel ?? null }))}
        hasMarketplace={p.listings.some((l) => l.channel === "FACEBOOK_MARKETPLACE" && l.status === "ACTIVA")}
        testTools={isTestEnv()}
        people={openInquiries.filter((q) => q.status !== "APARTADO").map((q) => ({ inquiryId: q.id, version: q.version, name: contacts.get(leadOf.get(q.id) ?? "")?.name ?? q.contactName, phone: contacts.get(leadOf.get(q.id) ?? "")?.phone ?? q.contactPhoneKey, lastOffer: q.offers[0] ? { amount: q.offers[0].amount.toString(), agreedPrice: s(q.offers[0].agreedPrice) } : null, channel: q.channel }))}
      />
      </section>

      <section id="marketplace">
        <MarketplaceSection lang={lang} productId={p.id} version={p.version} soldOut={soldOut} description={p.description ?? ""} text={listing} hasPrice={Boolean(price)} aiDescriptions={aiDescriptionsAvailable()} listings={p.listings.map((l) => ({ id: l.id, channel: CHANNEL_LABEL[l.channel][lang], url: l.externalUrl, status: l.status, needsManualUpdate: l.needsManualUpdate, publishedPrice: s(l.publishedPrice) }))} />
      </section>

      <section id="interesados">
        <InquiriesSection lost={lost} lang={lang} productId={p.id} version={p.version} productTitle={p.title} costTotal={s(costTotal)} crmEnabled={crmEnabled} soldOut={soldOut} listPrice={price?.listPrice.toString() ?? null} floorPrice={price?.floorPrice.toString() ?? null} reservationHours={settings.reservationHours} hasMarketplace={p.listings.some((l) => l.channel === "FACEBOOK_MARKETPLACE" && l.status === "ACTIVA")} canHold={Boolean(price) && p.status === "DISPONIBLE" && available > 0} inquiries={p.inquiries.map((q) => ({ id: q.id, version: q.version, contactName: contacts.get(leadOf.get(q.id) ?? "")?.name ?? q.contactName, phone: contacts.get(leadOf.get(q.id) ?? "")?.phone ?? q.contactPhoneKey, channel: q.channel, status: q.status, leadId: leadOf.get(q.id) ?? null, lastOffer: q.offers[0] ? { id: q.offers[0].id, amount: q.offers[0].amount.toString(), agreedPrice: s(q.offers[0].agreedPrice), status: q.offers[0].status } : null, latestReplies: latestReplies.get(q.id) ?? null, outdatedReply: outdatedReplies.has(q.id) }))} />
      </section>

      <ProductEditor
        lang={lang}
        product={{ id: p.id, version: p.version, identificationConfirmed: p.identificationConfirmed, title: p.title, brand: p.brand, variant: p.variant, condition: p.condition, categoryKind: p.categoryKind, description: p.description, defects: p.defects, accessories: p.accessories, unitCost: s(p.unitCost), extraCosts: p.extraCosts.toString(), minProfitMxn: s(p.minProfitMxn), defaultMinProfit: s(settings.minProfitMxn), quantityOnHand: p.quantityOnHand, quantityReserved: p.quantityReserved, paused: p.status === "PAUSADO", soldOut: p.quantityOnHand <= 0 }}
        approved={price ? { listPrice: price.listPrice.toString(), floorPrice: price.floorPrice.toString() } : null}
        openInquiries={p.inquiries.filter((q) => q.status === "INTERESADO" || q.status === "OFERTO").length}
      />

      <details className={card}>
        <summary className="cursor-pointer font-black">{t("Historial de inventario", "Stock history")}</summary>
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {p.movements.map((m) => {
            const sale = m.refId ? saleByMovement.get(m.refId) : undefined;
            return (
              <li key={m.id} className="flex justify-between gap-2 py-2">
                <span>{MOVE_LABEL[m.type][lang]}{m.note ? ` · ${m.note}` : ""}{sale && (
                  <span className="block text-xs text-slate-600">{t("Precio por pieza", "Price per item")} {fmtMoney(sale.unitPrice.toString(), lang)} · {t("Ganancia de la venta", "Sale profit")} {fmtMoney(sale.lineProfit.toString(), lang)}</span>
                )}</span>
                <span className="text-slate-500">{m.onHandDelta ? `${m.onHandDelta > 0 ? "+" : ""}${m.onHandDelta}` : ""}{m.reservedDelta ? ` (${t("apartado", "held")} ${m.reservedDelta > 0 ? "+" : ""}${m.reservedDelta})` : ""} · {fmtDateTime(m.createdAt, lang)}</span>
              </li>
            );
          })}
        </ul>
        {costTotal && <p className="mt-2 text-xs text-slate-500">{t("Costo total por pieza", "Total cost per item")}: {fmtMoney(costTotal.toString(), lang)}</p>}
      </details>
      </ProductRevisionReview>
      <ResaleNav current="productos" lang={lang} />
    </div>
    </UnsavedChanges>
  );
}
