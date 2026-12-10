import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { fiscalAccess } from '@/lib/workshop/fiscal/access';
import { FiscalActions, FiscalPrepare, FiscalConfigForm, FiscalSatForm, type SafeFiscalConfig } from '@/components/workshop/FiscalForms';
import { receiverSchema } from '@/lib/workshop/fiscal/security';
export const dynamic = 'force-dynamic';
const card = 'rounded-2xl border border-slate-300 bg-white p-5 shadow-lg dark:border-slate-700 dark:bg-slate-900';
export default async function InvoicesPage({ searchParams }: {
    searchParams: Promise<{
        orderId?: string;
        invoiceId?: string;
        settings?: string;
        q?: string;
    }>;
}) {
    const actor = await fiscalAccess(), q = await searchParams;
    const expiryWarningThreshold = new Date().getTime() + 30 * 86400000;
    const configs = await prisma.organizationFiscalConfig.findMany({ where: { organizationId: actor.organizationId, pacEnvironment: 'sandbox' }, select: { id: true, rfc: true, nombre: true, regimenFiscal: true, cpFiscal: true, serie: true, folioSiguiente: true, providerOrganizationId: true, credentialEnvRef: true, activo: true, defaults: true, csdSerial: true, csdExpiresAt: true }, orderBy: { rfc: 'asc' } });
    let content;
    if (q.settings === '1') {
        content = <div className="space-y-5">{configs.map(c => <section className={card} key={c.id}><FiscalConfigForm config={{ ...c, csdExpiring: !!c.csdExpiresAt && c.csdExpiresAt.getTime() < expiryWarningThreshold, csdExpiresAt: c.csdExpiresAt?.toISOString() ?? null } as SafeFiscalConfig}/></section>)}<section className={card}><FiscalConfigForm /></section></div>;
    }
    else if (q.invoiceId) {
        const row = await prisma.workshopInvoice.findFirst({ where: { id: q.invoiceId, organizationId: actor.organizationId }, select: { id: true, workOrderId: true, folio: true, serie: true, estado: true, uuid: true, emisor: true, receptor: true, formaPago: true, subtotalNeto: true, iva: true, total: true, errorCode: true, items: { select: { id: true, concepto: true, claveProdServ: true, claveUnidad: true, cantidad: true, valorUnitarioNeto: true, importeNeto: true, ivaImporte: true } }, events: { select: { id: true, tipo: true, fecha: true }, orderBy: { fecha: 'desc' }, take: 30 } } });
        if (!row)
            notFound();
        const receiver = receiverSchema.parse(row.receptor);
        const issuer = receiverSchema.omit({ usoCfdiDefault: true }).parse(row.emisor);
        content = <><section className={card}><div className="flex flex-wrap justify-between gap-3"><h2 className="text-2xl font-bold">{row.serie}-{row.folio}</h2><span className="rounded-full bg-blue-100 px-3 py-1 font-semibold text-blue-900 dark:bg-blue-900 dark:text-blue-100">{row.estado}</span></div><p className="break-all">{row.uuid ?? 'Aún sin UUID'}</p><p>Emisor: {issuer.nombre} · {issuer.rfc} · CP {issuer.cpFiscal} · Régimen {issuer.regimenFiscal}</p><p>{receiver.nombre} · {receiver.rfc} · CP {receiver.cpFiscal} · Régimen {receiver.regimenFiscal} · Uso {receiver.usoCfdiDefault}</p><p>PUE · Forma de pago {row.formaPago} · MXN</p><ul className="my-5 divide-y divide-slate-300 dark:divide-slate-700">{row.items.map(i => <li key={i.id} className="py-3"><strong>{i.concepto}</strong><p>SAT {i.claveProdServ} · {i.claveUnidad} · {i.cantidad.toString()} × ${i.valorUnitarioNeto.toFixed(2)} netos</p><p>Neto ${i.importeNeto.toFixed(2)} · IVA ${i.ivaImporte.toFixed(2)}</p></li>)}</ul><p className="text-lg font-bold">Subtotal ${row.subtotalNeto.toFixed(2)} + IVA ${row.iva.toFixed(2)} = Total ${row.total.toFixed(2)}</p>{row.errorCode && <p role="alert" className="my-3 text-red-800 dark:text-red-200">{row.estado === 'ERROR' ? 'El PAC rechazó los datos. Corrígelos debajo; tu captura se conserva.' : 'Resultado pendiente de conciliar. No prepares otra factura.'} {({fiscal_postal_code_rejected:'Comprueba el CP fiscal del receptor.',fiscal_regime_rejected:'Comprueba el régimen fiscal.',fiscal_rfc_rejected:'Comprueba el RFC.',fiscal_legal_name_rejected:'Comprueba la razón social exacta.'} as Record<string,string>)[row.errorCode]??''} Referencia: {row.errorCode}</p>}<div className="mt-5"><FiscalActions id={row.id} state={row.estado}/></div></section>{row.estado === 'ERROR' && <section className={card}><FiscalPrepare orderId={row.workOrderId} configs={configs.filter(c => c.activo)} receiver={receiver}/></section>}<section className={card}><h3 className="font-bold">Bitácora</h3>{row.events.map(e => <p key={e.id}>{e.fecha.toISOString()} · {e.tipo}</p>)}</section></>;
    }
    else if (q.orderId) {
        const order = await prisma.workshopWorkOrder.findFirst({ where: { id: q.orderId, organizationId: actor.organizationId }, select: { id: true, folio: true, items: { select: { id: true, concepto: true, claveProdServ: true, claveUnidad: true } }, customer: { select: { fiscalData: { where: { organizationId: actor.organizationId }, orderBy: { esDefault: 'desc' }, take: 1 } } } } });
        if (!order)
            notFound();
        const prior = order.customer.fiscalData[0];
        content = <section className={card}><h2 className="mb-4 text-xl font-bold">Orden {order.folio}</h2><FiscalPrepare orderId={order.id} configs={configs.filter(c => c.activo)} receiver={prior ? { rfc: prior.rfc, nombre: prior.nombre, regimenFiscal: prior.regimenFiscal, cpFiscal: prior.cpFiscal, usoCfdiDefault: prior.usoCfdiDefault } : { rfc: '', nombre: '', regimenFiscal: '', cpFiscal: '', usoCfdiDefault: '' }}/><details className="mt-5"><summary>Clasificación SAT por concepto (validar con contador)</summary>{order.items.map(i => <FiscalSatForm key={i.id} id={i.id} label={i.concepto} product={i.claveProdServ} unit={i.claveUnidad}/>)}</details></section>;
    }
    else {
        const search = (q.q ?? '').trim().slice(0, 100);
        const rows = await prisma.workshopInvoice.findMany({ where: { organizationId: actor.organizationId, ...(search ? { OR: [{ uuid: { contains: search, mode: 'insensitive' as const } }, { serie: { contains: search, mode: 'insensitive' as const } }, { customer: { name: { contains: search, mode: 'insensitive' as const } } }, { receptor: { path: ['rfc'], string_contains: search.toUpperCase() } }, ...(/^\d{1,9}$/.test(search) ? [{ folio: Number(search) }] : [])] } : {}) }, select: { id: true, serie: true, folio: true, uuid: true, estado: true, receptor: true, total: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 100 });
        content = <section className={card}><form className="mb-5 flex gap-2"><input aria-label="Buscar por folio, UUID, RFC o cliente" name="q" defaultValue={search} placeholder="Folio, UUID, RFC o cliente" className="min-w-0 flex-1 rounded-lg border border-slate-400 bg-transparent p-3"/><button className="rounded-lg bg-blue-700 px-4 text-white">Buscar</button></form><p>Hasta 100 facturas más recientes. Usa la búsqueda para localizar anteriores.</p><ul className="divide-y divide-slate-300 dark:divide-slate-700">{rows.map(row => <li className="py-4" key={row.id}><Link className="font-bold text-blue-800 underline dark:text-blue-200" href={'?invoiceId=' + row.id}>{row.serie}-{row.folio}</Link><p>{receiverSchema.parse(row.receptor).nombre} · {receiverSchema.parse(row.receptor).rfc}</p><p className="break-all">{row.uuid ?? 'Sin UUID'} · ${row.total.toFixed(2)}</p><span className="inline-block rounded-full bg-blue-100 px-3 py-1 text-blue-900 dark:bg-blue-900 dark:text-blue-100">{row.estado}</span></li>)}</ul>{!rows.length && <p className="py-5">Sin facturas con ese filtro. Para preparar una, abre una orden pagada y elige Facturar.</p>}</section>;
    }
    return <main className="mx-auto max-w-4xl space-y-5 p-4 text-slate-950 dark:text-slate-100"><Link className="text-blue-800 underline dark:text-blue-200" href="/portal/workshop">← Talleres</Link><h1 className="text-3xl font-bold">Facturación</h1><p className="rounded-xl bg-amber-100 p-3 font-semibold text-amber-950 dark:bg-amber-950 dark:text-amber-100">SANDBOX · Comprobantes de prueba, sin validez fiscal. Producción bloqueada.</p><nav className="flex flex-wrap gap-5"><Link className="underline" href="/portal/workshop/invoices">Facturas</Link><Link className="underline" href="/portal/workshop/invoices?settings=1">Configuración → Facturación</Link></nav>{content}</main>;
}
