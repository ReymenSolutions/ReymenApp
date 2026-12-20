import { z } from 'zod';
import { FiscalSummary } from '@/components/workshop/FiscalSummary';
import type { SimulationInput } from '@/lib/workshop/fiscal/simulation';
import { FiscalSimulation, VoidSimulation } from '@/components/workshop/FiscalSimulation';
import { getServerLang } from '@/lib/i18n-server';
import styles from '@/components/workshop/Fiscal.module.css';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { fiscalAccess } from '@/lib/workshop/fiscal/access';
import { FiscalActions, FiscalPrepare, FiscalConfigForm, FiscalSatForm, type SafeFiscalConfig } from '@/components/workshop/FiscalForms';
import { receiverSchema } from '@/lib/workshop/fiscal/security';
export const dynamic = 'force-dynamic';
const card = styles.surface + ' rounded-2xl p-5 shadow-lg';
export default async function InvoicesPage({ searchParams }: {
    searchParams: Promise<{
        orderId?: string;
        invoiceId?: string;
        settings?: string;
        q?: string;
    }>;
}) {
    let actor;
    try {
        actor = await fiscalAccess();
    }
    catch {
        redirect('/portal/workshop');
    }
    const es = (await getServerLang()) === 'es';
    const q = await searchParams;
    const { timezone } = await prisma.organization.findUniqueOrThrow({ where: { id: actor.organizationId }, select: { timezone: true } });
    const formatDate = (date: Date) => date.toLocaleString(es ? 'es-MX' : 'en-US', { timeZone: timezone });
    const names: Record<string, string> = { PAGO: 'Payment', PPD: 'PPD', ANTICIPO: 'Advance', APLICACION: 'Advance applied', NOTA: 'Credit note', GLOBAL: 'Global invoice' };
    const expiryWarningThreshold = new Date().getTime() + 30 * 86400000;
    const configs = await prisma.organizationFiscalConfig.findMany({ where: { organizationId: actor.organizationId, pacEnvironment: 'sandbox' }, select: { id: true, rfc: true, nombre: true, regimenFiscal: true, cpFiscal: true, serie: true, folioSiguiente: true, providerOrganizationId: true, credentialEnvRef: true, activo: true, defaults: true, csdSerial: true, csdExpiresAt: true }, orderBy: { rfc: 'asc' } });
    let content;
    if (q.settings === '1') {
        content = <div className="space-y-5">{configs.map(c => <section className={card} key={c.id}><FiscalConfigForm es={es} config={{ ...c, csdExpiring: !!c.csdExpiresAt && c.csdExpiresAt.getTime() < expiryWarningThreshold, csdExpiresAt: c.csdExpiresAt?.toISOString() ?? null } as SafeFiscalConfig}/></section>)}<section className={card}><FiscalConfigForm es={es} /></section></div>;
    }
    else if (q.invoiceId) {
        const row = await prisma.workshopInvoice.findFirst({ where: { id: q.invoiceId, organizationId: actor.organizationId }, select: { id: true, workOrderId: true, order: { select: { cashMovements: { where: { tipo: 'INGRESO', metodo: 'TARJETA' }, select: { id: true }, take: 1 } } }, revision: true, cancelMotivo: true, sustituyeUuid: true, folio: true, serie: true, estado: true, uuid: true, emisor: true, receptor: true, formaPago: true, subtotalNeto: true, iva: true, total: true, errorCode: true, items: { select: { id: true, concepto: true, claveProdServ: true, claveUnidad: true, cantidad: true, valorUnitarioNeto: true, importeNeto: true, ivaImporte: true } }, events: { select: { id: true, tipo: true, fecha: true }, orderBy: { fecha: 'desc' }, take: 30 } } });
        if (!row)
            notFound();
        const receiver = receiverSchema.parse(row.receptor);
        const issuer = receiverSchema.omit({ usoCfdiDefault: true }).extend({
            predeterminados: z.array(z.object({ concepto: z.string(), claveProdServ: z.string().nullable(), claveUnidad: z.string().nullable() })).optional(),
        }).parse(row.emisor);
        const defaultsNotice = issuer.predeterminados === undefined
            ? <p className={styles.warning}>{es ? 'Este documento anterior no identifica las claves y unidades predeterminadas. Revisar con contador.' : 'This older document does not identify default codes and units. Review with your accountant.'}</p>
            : issuer.predeterminados.length > 0 && <div className={styles.warning}>
                <p>{es ? 'Valores predeterminados del emisor · revisar con contador' : 'Issuer defaults · review with your accountant'}</p>
                <ul>{issuer.predeterminados.map((item, index) => <li key={index}>
                    {item.concepto}{item.claveProdServ && ' · SAT ' + item.claveProdServ}
                    {item.claveUnidad && (es ? ' · Unidad ' : ' · Unit ') + item.claveUnidad}
                </li>)}</ul>
            </div>;
        content = <><section className={card}><div className="flex flex-wrap justify-between gap-3"><h2 className="text-2xl font-bold">{row.serie}-{row.folio}</h2><span className={styles.badge}>{row.estado}</span></div><p className="break-all">{row.uuid ?? (es ? "Aún sin UUID" : "No UUID yet")}</p><p>{es ? "Emisor: " : "Issuer: "}{issuer.nombre} · {issuer.rfc}{es ? " · CP " : " · Postal code "}{issuer.cpFiscal}{es ? " · Régimen " : " · Tax regime "}{issuer.regimenFiscal}</p><p>{receiver.nombre} · {receiver.rfc}{es ? " · CP " : " · Postal code "}{receiver.cpFiscal}{es ? " · Régimen " : " · Tax regime "}{receiver.regimenFiscal}{es ? " · Uso " : " · Use "}{receiver.usoCfdiDefault}</p><p>{es ? "PUE · Forma de pago " : "PUE · Payment form "}{row.formaPago} · MXN</p>{defaultsNotice}<ul className="my-5 divide-y divide-slate-300 dark:divide-slate-700">{row.items.map(i => <li key={i.id} className="py-3"><strong>{i.concepto}</strong><p>SAT {i.claveProdServ} · {i.claveUnidad} · {i.cantidad.toString()} × ${i.valorUnitarioNeto.toFixed(2)}{es ? " netos" : " net"}</p><p>{es ? "Neto $" : "Net $"}{i.importeNeto.toFixed(2)}{es ? " · IVA $" : " · VAT $"}{i.ivaImporte.toFixed(2)}</p></li>)}</ul><p className="text-lg font-bold">Subtotal ${row.subtotalNeto.toFixed(2)}{es ? " + IVA $" : " + VAT $"}{row.iva.toFixed(2)} = Total ${row.total.toFixed(2)}</p>{row.errorCode && <p role="alert" className={styles.danger}>{row.errorCode === 'pac_total_mismatch' ? (es ? 'El total del PAC difiere. Concilia o cancela antes de continuar.' : 'The PAC total differs. Reconcile or cancel before continuing.') : row.errorCode === 'pac_cancel_rejected' ? (es ? 'Cancelación rechazada. Revisa el motivo y el UUID.' : 'Cancellation rejected. Check the reason and UUID.') : row.estado === 'ERROR' ? (es ? "El PAC rechazó los datos. Corrígelos debajo; tu captura se conserva." : "The PAC rejected the details. Correct them below. Your entries have been saved.") : (es ? "Resultado pendiente de conciliar. No prepares otra factura." : "Reconciliation pending. Do not prepare another invoice.")} {({ fiscal_postal_code_rejected: (es ? "Comprueba el CP fiscal del receptor." : "Check the recipient's tax postal code."), fiscal_regime_rejected: (es ? "Comprueba el régimen fiscal." : "Check the tax regime."), fiscal_rfc_rejected: (es ? "Comprueba el RFC." : "Check the RFC."), fiscal_legal_name_rejected: (es ? "Comprueba la razón social exacta." : "Check the exact legal name.") } as Record<string, string>)[row.errorCode] ?? ''}{es ? " Referencia: " : " Reference: "}{row.errorCode}</p>}<div className="mt-5"><FiscalActions es={es} canCancelMismatch={row.estado === 'INCIERTA' && !!row.uuid && row.errorCode === 'pac_total_mismatch'} key={`${row.id}:${row.revision}`} id={row.id} state={row.estado} revision={row.revision} cancelMotive={row.cancelMotivo} substitution={row.sustituyeUuid}/></div></section>{['ERROR', 'BORRADOR'].includes(row.estado) && <section className={card}><FiscalPrepare es={es} hasCard={!!row.order.cashMovements.length} orderId={row.workOrderId} configs={configs.filter(c => c.activo).map(c => ({ id: c.id, rfc: c.rfc }))} receiver={receiver}/></section>}<section className={card}><h3 className="font-bold">{es ? "Bitácora" : "Activity log"}</h3>{row.events.map(e => <p key={e.id}>{e.fecha.toISOString()} · {e.tipo}</p>)}</section></>;
    }
    else if (q.orderId) {
        const order = await prisma.workshopWorkOrder.findFirst({ where: { id: q.orderId, organizationId: actor.organizationId }, select: { id: true, folio: true, saldo: true, creditoAutorizadoEn: true,
            invoices: { where: { organizationId: actor.organizationId, estado: { not: 'CANCELADA' } }, select: { estado: true } },
            cashMovements: { where: { organizationId: actor.organizationId, tipo: 'INGRESO' }, orderBy: [{ fecha: 'asc' }, { id: 'asc' }], select: { id: true, fecha: true, metodo: true, monto: true } },
            fiscalLinks: { select: { simulation: { select: { id: true, tipo: true, snapshot: true, voidedAt: true, voidReason: true } } } }, items: { select: { id: true, concepto: true, claveProdServ: true, claveUnidad: true } }, customer: { select: { fiscalData: { where: { organizationId: actor.organizationId }, orderBy: { esDefault: 'desc' }, take: 1 } } } } });
        if (!order)
            notFound();
        const active = order.fiscalLinks.filter(l => !l.simulation.voidedAt).map(l => l.simulation.tipo);
        const available: SimulationInput['kind'][] = [];
        if (order.invoices.some(i => i.estado === 'TIMBRADA') && active.every(k => k === 'NOTA')) available.push('NOTA');
        if (!order.invoices.length) {
            if (!active.length && order.saldo.gt(0) && order.creditoAutorizadoEn) available.push('PPD');
            if (!active.length && order.cashMovements.length) available.push('ANTICIPO');
            if (active.includes('ANTICIPO') && order.saldo.eq(0)) available.push('APLICACION');
            if (active.includes('PPD') && order.cashMovements.length > active.filter(k => k === 'PAGO').length) available.push('PAGO');
        }
        const prior = order.customer.fiscalData[0];
        content = <section className={card}><h2 className="mb-4 text-xl font-bold">{es ? "Orden " : "Order "}{order.folio}</h2><FiscalPrepare es={es} hasCard={order.cashMovements.some(m => m.metodo === 'TARJETA')} orderId={order.id} configs={configs.filter(c => c.activo).map(c => ({ id: c.id, rfc: c.rfc }))} receiver={prior ? { rfc: prior.rfc, nombre: prior.nombre, regimenFiscal: prior.regimenFiscal, cpFiscal: prior.cpFiscal, usoCfdiDefault: prior.usoCfdiDefault } : { rfc: '', nombre: '', regimenFiscal: '', cpFiscal: '', usoCfdiDefault: '' }}/>
        <FiscalSimulation key={order.id + available.join(',') + active.length} available={available} es={es} payments={order.cashMovements.map(m => ({ id: m.id, card: m.metodo === 'TARJETA',
            label: formatDate(m.fecha) + ' · ' + m.metodo + ' · $' + m.monto.toFixed(2) }))} orderId={order.id} configs={configs.filter(c => c.activo).map(c => ({ id: c.id, rfc: c.rfc }))} receiver={prior ? { rfc: prior.rfc, nombre: prior.nombre, regimenFiscal: prior.regimenFiscal, cpFiscal: prior.cpFiscal, usoCfdiDefault: prior.usoCfdiDefault } : { rfc: '', nombre: '', regimenFiscal: '', cpFiscal: '', usoCfdiDefault: '' }}/>
        {order.fiscalLinks.map(({ simulation }) => <details key={simulation.id}>
            <summary>{es ? 'Simulado' : 'Simulated'} · {es ? simulation.tipo : names[simulation.tipo]} · {simulation.id}</summary>
            <FiscalSummary es={es} value={simulation.snapshot}/>
                <VoidSimulation es={es} id={simulation.id} reason={simulation.voidReason} date={simulation.voidedAt ? formatDate(simulation.voidedAt) : null}/>
        </details>)}<details className="mt-5"><summary>{es ? "Clasificación SAT por concepto (revisar con contador)" : "SAT classification by item (review with accountant)"}</summary>{order.items.map(i => <FiscalSatForm es={es} key={i.id} id={i.id} label={i.concepto} product={i.claveProdServ} unit={i.claveUnidad}/>)}</details></section>;
    }
    else {
        const search = (q.q ?? '').trim().slice(0, 100);
        const rows = await prisma.workshopInvoice.findMany({ where: { organizationId: actor.organizationId, ...(search ? { OR: [{ uuid: { contains: search, mode: 'insensitive' as const } }, { serie: { contains: search, mode: 'insensitive' as const } }, { customer: { name: { contains: search, mode: 'insensitive' as const } } }, { receptor: { path: ['rfc'], string_contains: search.toUpperCase() } }, ...(/^\d{1,9}$/.test(search) ? [{ folio: Number(search) }] : [])] } : {}) }, select: { id: true, serie: true, folio: true, uuid: true, estado: true, receptor: true, total: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 100 });
        const globals = await prisma.workshopFiscalSimulation.findMany({ where: { organizationId: actor.organizationId, tipo: 'GLOBAL' },
            select: { id: true, operationKey: true, snapshot: true, voidedAt: true, voidReason: true }, orderBy: { createdAt: 'desc' }, take: 31 });
        content = <section className={card}>
            <FiscalSimulation es={es} configs={configs.filter(c => c.activo).map(c => ({ id: c.id, rfc: c.rfc, cpFiscal: c.cpFiscal }))} payments={[]}
                receiver={{ rfc: 'XAXX010101000', nombre: 'PUBLICO EN GENERAL', regimenFiscal: '616', usoCfdiDefault: 'S01', cpFiscal: '' }}/>
            {globals.map(g => <details key={g.id}><summary>{es ? 'Global simulada' : 'Simulated global invoice'} · {g.operationKey.slice(7, 17)}</summary>
                <FiscalSummary es={es} value={g.snapshot}/>
                <VoidSimulation es={es} id={g.id} reason={g.voidReason} date={g.voidedAt ? formatDate(g.voidedAt) : null}/>
            </details>)}
            <form className="mb-5 flex gap-2"><input aria-label={es ? "Buscar por folio, UUID, RFC o cliente" : "Search by invoice number, UUID, RFC or customer"} name="q" defaultValue={search} placeholder={es ? "Folio, UUID, RFC o cliente" : "Invoice number, UUID, RFC or customer"} className={styles.input + " min-w-0 flex-1"}/><button className={styles.button}>{es ? "Buscar" : "Search"}</button></form><p>{es ? "Hasta 100 facturas más recientes. Usa la búsqueda para localizar anteriores." : "Showing up to 100 recent invoices. Search to find older invoices."}</p><ul className="divide-y divide-slate-300 dark:divide-slate-700">{rows.map(row => <li className="py-4" key={row.id}><Link className="font-bold text-blue-800 underline dark:text-blue-200" href={'?invoiceId=' + row.id}>{row.serie}-{row.folio}</Link><p>{receiverSchema.parse(row.receptor).nombre} · {receiverSchema.parse(row.receptor).rfc}</p><p className="break-all">{row.uuid ?? (es ? "Sin UUID" : "No UUID")} · ${row.total.toFixed(2)}</p><span className={styles.badge}>{row.estado}</span></li>)}</ul>{!rows.length && <p className="py-5">{es ? "Sin facturas con ese filtro. Para preparar una, abre una orden pagada y elige Facturar." : "No matching invoices. To prepare one, open a paid order and select Invoice."}</p>}</section>;
    }
    return <main className={styles.root + " mx-auto max-w-4xl space-y-5 p-4"}><Link className="text-blue-800 underline dark:text-blue-200" href="/portal/workshop">{es ? "← Talleres" : "← Workshops"}</Link><h1 className="text-3xl font-bold">{es ? "Facturación" : "Invoicing"}</h1><p className={styles.warning}>{es ? "SANDBOX · Comprobantes de prueba, sin validez fiscal. Producción bloqueada." : "SANDBOX · Test invoices have no tax validity. Production is disabled."}</p><p className={styles.warning}>{es ? 'PPD, complemento de pago, anticipo, nota de crédito y factura global son simulaciones sin validez fiscal. No se envían al PAC.' : 'PPD, payment receipts, advances, credit notes and global invoices are simulations with no tax validity. They are not sent to the PAC.'}</p><nav className="flex flex-wrap gap-5"><Link className="underline" href="/portal/workshop/invoices">{es ? "Facturas" : "Invoices"}</Link><Link className="underline" href="/portal/workshop/invoices?settings=1">{es ? "Configuración → Facturación" : "Settings → Invoicing"}</Link></nav>{content}</main>;
}
