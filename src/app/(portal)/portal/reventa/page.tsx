import Link from "next/link";
import { Camera, FileSpreadsheet, Search } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getResaleContext } from "@/lib/resale/context";
import { expireReservations, getResaleSettings } from "@/lib/resale/inventory";
import { dayRange, recentSalesSummary, resaleSummary } from "@/lib/resale/summary";
import { CHANNEL_LABEL, CONDITION_LABEL, PAYMENT_LABEL, fmtDate, fmtDateTime, fmtMoney, profitText, tr, type Lang } from "@/lib/resale/labels";
import { ResaleNav } from "@/components/resale/ResaleNav";
import { AddProductWizard } from "@/components/resale/AddProductWizard";
import { ResaleSettingsForm } from "@/components/resale/ResaleSettingsForm";
import { SaleRowActions } from "@/components/resale/SaleRowActions";
import { HowToGuide } from "@/components/resale/HowToGuide";
import { resaleReport } from "@/lib/resale/reports";
import { reconcileInquiryCrm } from "@/lib/resale/crm";
import { Pill, StatusPill, Thumb, btnPrimary, btnSecondary, card, input } from "@/components/resale/ui";
import { pieceBreakdown, pieceCounts } from "@/lib/resale/stock";
import { matchesWords } from "@/lib/text";

type View = "inicio" | "productos" | "agregar" | "mensajes" | "ventas" | "ajustes" | "reportes" | "ayuda";
const VIEWS: View[] = ["inicio", "productos", "agregar", "mensajes", "ventas", "ajustes", "reportes", "ayuda"];

export default async function ResalePage({ searchParams }: { searchParams: Promise<{ v?: string; f?: string; q?: string; vender?: string }> }) {
  const ctx = await getResaleContext();
  const sp = await searchParams;
  const view: View = VIEWS.includes(sp.v as View) ? (sp.v as View) : "inicio";
  // Libera apartados vencidos de esta organización al abrir (el reloj del VPS también lo hace cada 5 min).
  await expireReservations(new Date(), { organizationId: ctx.organizationId });
  return (
    <div className="mx-auto max-w-md pb-[calc(7rem+env(safe-area-inset-bottom))] text-slate-900">
      <header className="mb-4">
        <p className="text-sm text-slate-500">Reymen Reventa</p>
        {view !== "inicio" && <h1 className="text-3xl font-black">{TITLES[view][ctx.lang]}</h1>}
      </header>
      {view === "inicio" && <Home orgId={ctx.organizationId} lang={ctx.lang} />}
      {view === "productos" && <Products orgId={ctx.organizationId} lang={ctx.lang} filter={sp.f} q={sp.q} selling={sp.vender === "1"} />}
      {view === "agregar" && <AddProductWizard lang={ctx.lang} defaultMinProfit={(await getResaleSettings(ctx.organizationId)).minProfitMxn?.toString() ?? null} />}
      {view === "mensajes" && <Messages orgId={ctx.organizationId} lang={ctx.lang} userId={ctx.userId} />}
      {view === "ventas" && <Sales orgId={ctx.organizationId} lang={ctx.lang} />}
      {view === "ajustes" && <Settings orgId={ctx.organizationId} lang={ctx.lang} />}
      {view === "reportes" && <Reports orgId={ctx.organizationId} lang={ctx.lang} />}
      {view === "ayuda" && <HowToGuide lang={ctx.lang} minProfit={(await getResaleSettings(ctx.organizationId)).minProfitMxn?.toString() ?? null} />}
      <ResaleNav current={view} lang={ctx.lang} />
    </div>
  );
}

const TITLES: Record<View, { es: string; en: string }> = {
  inicio: { es: "Hola", en: "Hi" },
  productos: { es: "Productos", en: "Products" },
  agregar: { es: "Agregar producto", en: "Add product" },
  mensajes: { es: "Interesados", en: "Leads" },
  ventas: { es: "Ventas", en: "Sales" },
  ajustes: { es: "Ajustes", en: "Settings" },
  reportes: { es: "Cómo te va", en: "How it's going" },
  ayuda: { es: "Cómo usar Reventa", en: "How to use Resale" },
};

function FinancialResult({ lang, result }: { lang: Lang; result: { profit: string; shrinkLoss: string; netProfit: string } }) {
  const t = tr(lang);
  const signed = (v: string) => `${Number(v) < 0 ? "−" : ""}${fmtMoney(Math.abs(Number(v)), lang)}`;
  return (
    <div className="mt-2 space-y-1 text-sm">
      <dl className="space-y-1">
        <div className="flex justify-between gap-2"><dt>{t("Ganancia de ventas", "Sales profit")}</dt><dd className="font-bold" data-testid="sales-profit">{signed(result.profit)}</dd></div>
        <div className="flex justify-between gap-2"><dt>{t("Perdido en dañado", "Lost to damage")}</dt><dd className="font-bold" data-testid="shrink-loss">{fmtMoney(result.shrinkLoss, lang)}</dd></div>
        <div className="flex justify-between gap-2 border-t border-slate-200 pt-1 font-black"><dt>{t("Resultado final", "Final result")}</dt><dd className={Number(result.netProfit) < 0 ? "text-red-700" : "text-emerald-700"} data-testid="net-profit">{signed(result.netProfit)}</dd></div>
      </dl>
      <p className="text-xs text-slate-500">{t("La ganancia de ventas ya descuenta las devoluciones.", "Sales profit already accounts for returns.")}</p>
    </div>
  );
}

async function Home({ orgId, lang }: { orgId: string; lang: Lang }) {
  const t = tr(lang);
  const { start, end } = dayRange(new Date());
  const [s, settings, pendingListings] = await Promise.all([
    resaleSummary(orgId, { from: start, to: end }),
    getResaleSettings(orgId),
    prisma.resaleChannelListing.findMany({ where: { organizationId: orgId, needsManualUpdate: true }, include: { product: { select: { id: true, title: true } } }, take: 5 }),
  ]);
  return (
    <div className="space-y-3.5">
      {settings.minProfitMxn === null && (
        <div className={`${card} border-l-[6px] border-l-amber-400 bg-amber-50`}>
          <strong className="block text-base">{t("Antes de empezar: ¿cuánto quieres ganar como mínimo por pieza?", "Before starting: what's your minimum profit per item?")}</strong>
          <p className="mt-1 text-sm text-slate-600">{t("Es tu ganancia general. Puedes poner otra distinta en cada producto. Sin ninguna de las dos, Reymen no sugiere precios.", "It's your general minimum. You can set a different one per product. Without either, Reymen won't suggest prices.")}</p>
          <Link href="/portal/reventa?v=ajustes" className={`${btnSecondary} mt-3`}>{t("Configurar", "Set up")}</Link>
        </div>
      )}
      <div className={card}>
        <p className="text-slate-500">{t("Hoy vendiste", "Sold today")}</p>
        <p className="text-4xl font-black tracking-tight">{fmtMoney(s.revenue, lang)}</p>
        <FinancialResult lang={lang} result={s} />
        {s.salesCount === 0 && <p className="mt-1 text-sm text-slate-500">{t("Todavía no hay ventas registradas hoy.", "No sales recorded today yet.")}</p>}
        {Number(s.pendingPayments) > 0 && <p className="mt-1 text-sm font-bold text-amber-700">{t("Por cobrar", "To collect")}: {fmtMoney(s.pendingPayments, lang)}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Link href="/portal/reventa?v=productos&f=DISPONIBLE" className={card}><p className="text-slate-500">{t("Disponibles", "Available")}</p><p className="text-3xl font-black">{s.available}</p></Link>
        <Link href="/portal/reventa?v=productos&f=APARTADO" className={card}><p className="text-slate-500">{t("Apartados", "Reserved")}</p><p className="text-3xl font-black">{s.reserved}</p></Link>
      </div>
      {pendingListings.map((l) => (
        <div key={l.id} className={`${card} border-l-[6px] border-l-amber-400 bg-amber-50`}>
          <strong className="block text-base">{t("Falta actualizar Marketplace", "Update Marketplace")}</strong>
          <p className="text-sm text-slate-700">{t(`${l.product.title}: ya no está disponible o cambió de precio. Márcalo en Marketplace.`, `${l.product.title}: no longer available or price changed. Update it on Marketplace.`)}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {l.externalUrl && <a href={l.externalUrl} target="_blank" rel="noopener noreferrer" className={btnSecondary}>{t("Abrir", "Open")}</a>}
            <Link href={`/portal/reventa/producto/${l.product.id}#marketplace`} className={btnSecondary}>{t("Ya lo hice", "Done")}</Link>
          </div>
        </div>
      ))}
      {s.withoutPrice > 0 && <Link href="/portal/reventa?v=productos&f=SIN_PRECIO" className={`${card} block`}><strong>{t(`${s.withoutPrice} producto(s) sin precio aprobado`, `${s.withoutPrice} product(s) without approved price`)}</strong><p className="text-sm text-slate-500">{t("No se ofrecen hasta que apruebes su precio.", "They aren't offered until you approve a price.")}</p></Link>}
      {s.escalatedOffers > 0 && <Link href="/portal/reventa?v=mensajes" className={`${card} block`}><strong>{t(`${s.escalatedOffers} oferta(s) debajo de tu piso`, `${s.escalatedOffers} offer(s) below your floor`)}</strong><p className="text-sm text-slate-500">{t("Necesitan tu respuesta.", "They need your answer.")}</p></Link>}
      <Link href="/portal/reventa?v=agregar" className={`${btnPrimary} text-lg`}><Camera className="h-6 w-6" aria-hidden /> {t("Agregar producto", "Add product")}</Link>
      <Link href="/portal/reventa?v=productos&f=DISPONIBLE&vender=1" className={btnSecondary}>{t("Registrar una venta", "Record a sale")}</Link>
      <div className="grid grid-cols-2 gap-2 text-sm font-bold">
        <Link href="/portal/reventa?v=reportes" className="rounded-2xl bg-white p-3 text-center text-blue-800">{t("Cómo te va", "How it's going")}</Link>
        <Link href="/portal/reventa?v=ajustes" className="rounded-2xl bg-white p-3 text-center text-blue-800">{t("Ajustes", "Settings")}</Link>
      </div>
    </div>
  );
}

const FILTERS: { id: string; es: string; en: string }[] = [
  { id: "TODOS", es: "Todos", en: "All" },
  { id: "DISPONIBLE", es: "Disponibles", en: "Available" },
  { id: "SIN_PRECIO", es: "Sin precio", en: "No price" },
  { id: "APARTADO", es: "Apartados", en: "Reserved" },
  { id: "AGOTADO", es: "Vendidos", en: "Sold" },
];

async function Products({ orgId, lang, filter, q, selling }: { orgId: string; lang: Lang; filter?: string; q?: string; selling: boolean }) {
  const t = tr(lang);
  const query = (q ?? "").trim().slice(0, 80);
  const f = FILTERS.some((x) => x.id === filter) ? filter! : "TODOS";
  const statusWhere = f === "SIN_PRECIO" ? { in: ["BORRADOR", "PRECIO_PENDIENTE"] as ("BORRADOR" | "PRECIO_PENDIENTE")[] } : f === "TODOS" ? undefined : (f as "DISPONIBLE" | "APARTADO" | "AGOTADO");
  // Ronda 13: búsqueda por palabras (en cualquier orden, sin acentos) en nombre, marca, clave RV, descripción y
  // nombre o teléfono de quien preguntó.
  const candidates = await prisma.resaleProduct.findMany({
    where: {
      organizationId: orgId,
      deletedAt: null,
      ...(statusWhere ? { status: statusWhere } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: query ? 2000 : 200,
    include: {
      photos: { select: { id: true }, orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }], take: 1 },
      prices: { where: { supersededAt: null }, select: { listPrice: true }, take: 1 },
      listings: { where: { status: "ACTIVA" }, select: { channel: true } },
      inquiries: query ? { select: { contactName: true, contactPhoneKey: true }, take: 50 } : false,
    },
  });
  const products = (query
    ? candidates.filter((p) => matchesWords(query, [p.title, p.brand, p.variant, p.sku, p.description, ...(p.inquiries ?? []).flatMap((i) => [i.contactName, i.contactPhoneKey])]))
    : candidates).slice(0, 200);
  const counts = await pieceCounts(orgId, products.map((p) => p.id));
  return (
    <div className="space-y-3">
      {selling && <p className="rounded-2xl bg-emerald-50 p-3 text-base font-black text-emerald-800">{t("Toca el producto que vendiste.", "Tap the item you sold.")}</p>}
      <form action="/portal/reventa" method="get" className="flex gap-2" role="search">
        <input type="hidden" name="v" value="productos" />
        {f !== "TODOS" && <input type="hidden" name="f" value={f} />}
        {selling && <input type="hidden" name="vender" value="1" />}
        <input name="q" defaultValue={query} className={`${input} text-base`} placeholder={t("Buscar: nombre, marca, clave o quién preguntó", "Search: name, brand, code or who asked")} maxLength={80} aria-label={t("Buscar producto", "Search product")} />
        <button className="shrink-0 rounded-2xl bg-blue-600 px-4 text-white" aria-label={t("Buscar", "Search")}><Search className="h-5 w-5" aria-hidden /></button>
      </form>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((x) => (
          <Link key={x.id} href={`/portal/reventa?v=productos&f=${x.id}${query ? `&q=${encodeURIComponent(query)}` : ""}${selling ? "&vender=1" : ""}`} className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-bold ${x.id === f ? "bg-blue-600 text-white" : "bg-white text-slate-700 border border-slate-200"}`}>{x[lang]}</Link>
        ))}
      </div>
      {products.length === 0 && <div className={card}><p className="text-slate-600">{query ? t(`No encontré productos con «${query}».`, `No products match “${query}”.`) : t("No hay productos aquí todavía.", "No products here yet.")}</p><Link href="/portal/reventa?v=agregar" className={`${btnPrimary} mt-3`}>{t("Agregar producto", "Add product")}</Link></div>}
      {products.map((p) => {
        return (
          <Link key={p.id} href={`/portal/reventa/producto/${p.id}${selling ? "#vender" : ""}`} className={`${card} flex items-center gap-3.5`}>
            <Thumb photoId={p.photos[0]?.id ?? null} alt={p.title} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-black">{p.title}</p>
              <p className="text-sm text-slate-500">{p.sku} · {pieceBreakdown(lang, p.quantityOnHand, p.quantityReserved, counts.get(p.id))}{p.listings.length ? ` · ${p.listings.map((l) => CHANNEL_LABEL[l.channel][lang]).join(", ")}` : ""}</p>
              <p className="mt-0.5 text-xl font-black">{p.prices[0] ? fmtMoney(p.prices[0].listPrice.toString(), lang) : <span className="text-base text-slate-400" aria-hidden>$ —</span>}</p>
              <div className="mt-1 flex flex-wrap gap-1.5"><StatusPill status={p.status} lang={lang} /><Pill>{CONDITION_LABEL[p.condition][lang]}</Pill></div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

async function Messages({ orgId, lang, userId }: { orgId: string; lang: Lang; userId: string }) {
  const t = tr(lang);
  // Interesados activos con su oportunidad del CRM en la etapa correcta (corrige datos viejos).
  const active = await prisma.resaleInquiry.findMany({ where: { organizationId: orgId, status: { in: ["INTERESADO", "OFERTO", "APARTADO"] }, leadId: { not: null } }, select: { id: true }, take: 200 });
  if (active.length) await reconcileInquiryCrm(orgId, userId, { inquiryIds: active.map((x) => x.id) });
  const inquiries = await prisma.resaleInquiry.findMany({
    where: { organizationId: orgId, status: { in: ["INTERESADO", "OFERTO", "APARTADO"] } },
    orderBy: { lastActivityAt: "desc" },
    take: 100,
    include: {
      product: { select: { id: true, title: true, prices: { where: { supersededAt: null }, select: { floorPrice: true }, take: 1 }, photos: { select: { id: true }, orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }], take: 1 } } },
      lead: { select: { name: true, deletedAt: true } },
      offers: { orderBy: { createdAt: "desc" }, take: 1, select: { amount: true, status: true } },
      reservations: { where: { status: "ACTIVO" }, select: { expiresAt: true }, take: 1 },
    },
  });
  return (
    <div className="space-y-3">
      <div className={`${card} bg-blue-50`}>
        <strong>{t("Reymen no inventa", "Reymen doesn't make things up")}</strong>
        <p className="text-sm text-slate-600">{t("Aquí anotas quién preguntó en Marketplace o en el mercado. Reymen te prepara respuestas con tus precios aprobados para copiar y pegar; no envía nada solo.", "Log who asked on Marketplace or at the market. Reymen drafts replies with your approved prices to copy and paste; it doesn't send anything.")}</p>
      </div>
      {inquiries.length === 0 && <div className={card}><p className="text-slate-600">{t("Sin interesados activos. Agrégalos desde la ficha de cada producto.", "No active leads. Add them from each product page.")}</p></div>}
      {inquiries.map((q) => {
        const offer = q.offers[0];
        return (
          <Link key={q.id} href={`/portal/reventa/producto/${q.product.id}#interesados`} className={`${card} flex gap-3`}>
            <Thumb photoId={q.product.photos[0]?.id ?? null} alt={q.product.title} size={56} />
            <div className="min-w-0">
              <p className="font-black">{(!q.lead?.deletedAt ? q.lead?.name : null) ?? q.contactName ?? t("Sin nombre", "No name")} · {q.product.title}</p>
              {offer && <p className="text-sm">{t("Ofreció", "Offered")} {fmtMoney(offer.amount.toString(), lang)}</p>}
              {offer?.status === "ESCALADA" && <Pill tone="amber">{q.product.prices[0] && offer.amount.lt(q.product.prices[0].floorPrice)
                ? t("Necesita tu respuesta · oferta debajo del piso", "Needs your reply · offer below floor")
                : t("Necesita tu respuesta", "Needs your reply")}</Pill>}
              {q.reservations[0] && <Pill tone="blue">{t("Apartado hasta", "Reserved until")} {fmtDateTime(q.reservations[0].expiresAt, lang)}</Pill>}
              <p className="mt-1 text-xs text-slate-500">{CHANNEL_LABEL[q.channel][lang]}{q.leadId ? ` · ${t("en tus contactos", "in your contacts")}` : ""}</p>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

async function Sales({ orgId, lang }: { orgId: string; lang: Lang }) {
  const t = tr(lang);
  const [s, sales] = await Promise.all([
    recentSalesSummary(orgId),
    prisma.resaleSale.findMany({ where: { organizationId: orgId }, orderBy: { soldAt: "desc" }, take: 60, include: { lead: { select: { name: true } }, items: { include: { product: { select: { id: true, title: true, photos: { select: { id: true }, orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }], take: 1 } } } } } } }),
  ]);
  const inquiryIds = sales.flatMap((sale) => !sale.lead && sale.inquiryId ? [sale.inquiryId] : []);
  const buyerNames = new Map(inquiryIds.length ? (await prisma.resaleInquiry.findMany({
    where: { organizationId: orgId, id: { in: inquiryIds } },
    select: { id: true, contactName: true },
  })).map((inquiry) => [inquiry.id, inquiry.contactName]) : []);
  return (
    <div className="space-y-3">
      <div className={card}>
        <p className="text-slate-500">{t("Últimos 7 días", "Last 7 days")}</p>
        <p className="text-4xl font-black tracking-tight" data-testid="sales-totals">{fmtMoney(s.revenue, lang)}</p>
        <FinancialResult lang={lang} result={s} />
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          {s.byChannel.map((c) => <div key={c.channel} className="rounded-xl bg-slate-50 p-2"><p className="text-slate-500">{CHANNEL_LABEL[c.channel][lang]}</p><p className="font-black">{fmtMoney(c.revenue, lang)}</p></div>)}
        </div>
        <Link href="/portal/reventa?v=reportes" className={`${btnSecondary} mt-3`}>{t("Ver cómo te va (30 días)", "See 30-day report")}</Link>
        <a href="/api/resale/export" className={`${btnSecondary} mt-2`} download><FileSpreadsheet className="h-5 w-5" aria-hidden />{t("Descargar Excel", "Download Excel")}</a>
      </div>
      {sales.length === 0 && <div className={card}><p className="text-slate-600">{t("Todavía no hay ventas.", "No sales yet.")}</p></div>}
      {sales.map((sale) => {
        const buyer = sale.lead?.name ?? buyerNames.get(sale.inquiryId ?? "");
        return (
          <div key={sale.id} className={`${card} ${sale.status === "CANCELADA" ? "opacity-60" : ""}`}>
            <div className="flex items-start justify-between gap-3">
              <Thumb photoId={sale.items[0]?.product.photos[0]?.id ?? null} alt={sale.items[0]?.product.title ?? ""} size={48} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-black">{sale.items.map((i) => i.product.title).join(", ")}</p>
                {buyer && <p className="text-sm text-slate-600">{buyer}</p>}
                <p className="text-sm text-slate-500">{sale.folio} · {CHANNEL_LABEL[sale.channel][lang]} · {PAYMENT_LABEL[sale.paymentMethod][lang]} · {fmtDate(sale.soldAt, lang)}</p>
              </div>
              <div className="text-right">
                <p className="text-lg font-black">{fmtMoney(sale.total.toString(), lang)}</p>
                <p className={`text-sm font-bold ${sale.grossProfit.isNegative() ? "text-red-700" : "text-emerald-700"}`}>{profitText(sale.grossProfit.toString(), lang, sale.status !== "CANCELADA").text}</p>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {sale.status === "CANCELADA" ? <Pill tone="red">{t("Cancelada", "Cancelled")}</Pill> : sale.paymentStatus === "PAGADO" ? <Pill tone="green">{t("Pagada", "Paid")}</Pill> : <Pill tone="amber">{t("Por cobrar", "To collect")}</Pill>}
            </div>
            <SaleRowActions saleId={sale.id} paid={sale.paymentStatus === "PAGADO"} cancelled={sale.status === "CANCELADA"} lang={lang} />
          </div>
        );
      })}
    </div>
  );
}

async function Settings({ orgId, lang }: { orgId: string; lang: Lang }) {
  const s = await getResaleSettings(orgId);
  const full = await prisma.resaleSettings.findUnique({ where: { organizationId: orgId }, select: { catalogFeedToken: true, catalogContactUrl: true } });
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "");
  return <ResaleSettingsForm lang={lang} minProfitMxn={s.minProfitMxn?.toString() ?? ""} reservationHours={s.reservationHours} feedUrl={full?.catalogFeedToken ? `${base}/api/resale/feed/${full.catalogFeedToken}` : null} contactUrl={full?.catalogContactUrl ?? ""} />;
}

async function Reports({ orgId, lang }: { orgId: string; lang: Lang }) {
  const t = tr(lang);
  const r = await resaleReport(orgId);
  const Item = ({ href, left, right }: { href: string; left: string; right: string }) => (
    <Link href={href} className="flex justify-between gap-2 border-t border-slate-100 py-2 text-sm first:border-t-0"><span className="truncate">{left}</span><span className="shrink-0 font-bold">{right}</span></Link>
  );
  return (
    <div className="space-y-3.5">
      <a href="/api/resale/export" className={btnSecondary} download><FileSpreadsheet className="h-5 w-5" aria-hidden />{t("Descargar Excel «Control de reventa»", "Download Excel “Resale control”")}</a>
      <div className={card}>
        <p className="text-slate-500">{t(`Últimos ${r.days} días`, `Last ${r.days} days`)}</p>
        <p className="text-4xl font-black tracking-tight">{fmtMoney(r.revenue, lang)}</p>
        <FinancialResult lang={lang} result={r} />
        <p className="mt-1 text-sm text-slate-600">{r.avgDaysToSell === null ? t("Todavía no hay ventas para medir cuánto tardan.", "No sales yet to measure selling time.") : t(`En promedio una pieza tarda ${r.avgDaysToSell} días en venderse.`, `On average an item takes ${r.avgDaysToSell} days to sell.`)}</p>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          {r.byChannel.map((c) => <div key={c.channel} className="rounded-xl bg-slate-50 p-2"><p className="text-slate-500">{CHANNEL_LABEL[c.channel][lang]} · {c.count}</p><p className="font-black">{fmtMoney(c.revenue, lang)}</p><p className={Number(c.profit) < 0 ? "text-red-700" : "text-emerald-700"}>{profitText(c.profit, lang, false).text}</p></div>)}
        </div>
      </div>

      {(r.stale14.length > 0 || r.stale30.length > 0) && (
        <div className={`${card} border-l-[6px] border-l-amber-400`}>
          <strong className="block">{t("Productos detenidos", "Slow products")}</strong>
          <p className="text-sm text-slate-600">{t("Llevan tiempo sin venderse. Puedes bajar precio o volver a publicarlos.", "Not selling for a while. Lower the price or relist them.")}</p>
          {[...r.stale30, ...r.stale14].map((p) => <Item key={p.id} href={`/portal/reventa/producto/${p.id}`} left={p.title} right={t(`${p.days} días`, `${p.days} days`)} />)}
        </div>
      )}

      <div className={card}>
        <strong className="block">{t("Lo que más ganancia dejó", "Top profit")}</strong>
        {r.top.length === 0 ? <p className="text-sm text-slate-500">{t("Sin ventas en este periodo.", "No sales in this period.")}</p> : r.top.map((p) => <Item key={p.id} href={`/portal/reventa/producto/${p.id}`} left={p.title} right={profitText(p.profit, lang, false).text} />)}
      </div>

      <div className={card}>
        <strong className="block">{t("Conviene volver a comprar", "Worth buying again")}</strong>
        <p className="text-xs text-slate-500">{t("Regla: se vendió en 14 días o menos, dejó ganancia y ya se acabó.", "Rule: sold within 14 days, made a profit, now sold out.")}</p>
        {r.toRestock.length === 0 ? <p className="text-sm text-slate-500">{t("Nada todavía.", "Nothing yet.")}</p> : r.toRestock.map((p) => <Item key={p.id} href={`/portal/reventa/producto/${p.id}`} left={`${p.title} · ${t(`${p.avgDays} días`, `${p.avgDays} days`)}`} right={fmtMoney(p.profit, lang)} />)}
      </div>

      <div className={card}>
        <strong className="block">{t("Conviene anunciar", "Worth advertising")}</strong>
        <p className="text-xs text-slate-500">{t("Regla: precio revisado, 2 o más piezas libres y ganancia de al menos el doble de tu mínimo. Los anuncios pagados todavía no están conectados.", "Rule: checked price, 2+ free items, profit at least twice your minimum. Paid ads aren't connected yet.")}</p>
        {!r.minProfitSet ? <p className="text-sm text-slate-500">{t("Configura tu ganancia mínima en Ajustes.", "Set your minimum profit in Settings.")}</p> : r.toAdvertise.length === 0 ? <p className="text-sm text-slate-500">{t("Ningún producto cumple la regla por ahora.", "No product meets the rule yet.")}</p> : r.toAdvertise.map((p) => <Item key={p.id} href={`/portal/reventa/producto/${p.id}`} left={p.title} right={`${t("ganas", "profit")} ${fmtMoney(p.profit, lang)}`} />)}
      </div>

      <details className={card}>
        <summary className="cursor-pointer font-black">{t("Cómo vas usando Reymen", "How you're using Reymen")}</summary>
        <ul className="mt-2 space-y-1 text-sm">
          <li>{t("Productos que agregas por semana", "Products you add per week")}: <b>{r.metrics.productsPerWeek}</b></li>
          <li>{t("Productos con precio comprobado en tienda", "Products with a store-checked price")}: <b>{r.metrics.verifiedPricePct === null ? "—" : `${r.metrics.verifiedPricePct}%`}</b> {t(`de ${r.metrics.pricedProducts} con precio`, `of ${r.metrics.pricedProducts} priced`)}</li>
          <li>{t("Respuestas que Reymen frenó por traer un precio no permitido", "Replies Reymen stopped for having a disallowed price")}: <b>{r.metrics.blockedMessages}</b></li>
          <li>{t("Veces que revisaste precios", "Times you checked prices")}: <b>{r.metrics.priceChecks}</b></li>
        </ul>
      </details>
    </div>
  );
}
