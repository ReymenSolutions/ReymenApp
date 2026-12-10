import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { receiverSchema, type Receiver } from './security';
import { fiscalSnapshot, paymentForm, defaultsSchema } from './snapshot';
import { FiscalProviderError, type FiscalProvider, type FiscalDocument } from './provider';
export type FiscalActor = {
    organizationId: string;
    userId: string;
};
const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonObject;
function event(actor: FiscalActor, id: string, tipo: string, detalle: Prisma.InputJsonObject = {}) { return { organizationId: actor.organizationId, invoiceId: id, creadoPorId: actor.userId, tipo, detalle }; }
/** Transactional snapshot and identity shared by order and its converted quote. */
export async function prepareInvoice(db: PrismaClient, actor: FiscalActor, orderId: string, configId: string, receiver: Receiver) {
    const r = receiverSchema.parse(receiver);
    return db.$transaction(async (tx) => {
        await tx.$queryRaw `SELECT id FROM "WorkshopWorkOrder" WHERE id=${orderId} AND "organizationId"=${actor.organizationId} FOR UPDATE`;
        const prior = await tx.workshopInvoice.findFirst({ where: { organizationId: actor.organizationId, workOrderId: orderId, estado: { not: 'CANCELADA' } } });
        if (prior?.estado === 'ERROR' && (prior.providerId || prior.uuid))
            throw Error('Existe una referencia PAC: concilia el resultado antes de preparar otra revisión.');
        if (prior && !['ERROR', 'BORRADOR'].includes(prior.estado))
            return prior.id;
        const order = await tx.workshopWorkOrder.findFirst({ where: { id: orderId, organizationId: actor.organizationId }, include: { items: { include: { part: { select: { claveProdServ: true, claveUnidad: true, objetoImp: true } } } }, cashMovements: true } });
        if (!order || !['LISTA_PARA_ENTREGA', 'ENTREGADA'].includes(order.estado) || !order.saldo.eq(0))
            throw Error('Se requiere orden lista o entregada, totalmente pagada.');
        if (await tx.workshopPaymentNotice.count({ where: { organizationId: actor.organizationId, orderId, reviewedAt: null } }))
            throw Error('Confirma los avisos de cobro pendientes.');
        await tx.$queryRaw `SELECT id FROM "OrganizationFiscalConfig" WHERE id=${configId} AND "organizationId"=${actor.organizationId} FOR UPDATE`;
        const config = await tx.organizationFiscalConfig.findFirst({ where: { id: configId, organizationId: actor.organizationId, activo: true, pacEnvironment: 'sandbox', pacProvider: 'FACTURAPI' } });
        if (!config)
            throw Error('Configura un emisor sandbox activo.');
        const defaults = defaultsSchema.parse(config.defaults), totals = fiscalSnapshot(order.items, defaults);
        if (!totals.total.gt(0))
            throw Error('La factura requiere un total positivo.');
        const form = paymentForm(order.cashMovements, totals.total, defaults.cardPaymentForm);
        if (prior && prior.fiscalConfigId !== config.id)
            throw Error('La corrección debe usar el mismo emisor.');
        const id = prior?.id ?? randomUUID(), key = randomUUID(), folio = prior?.folio ?? config.folioSiguiente;
        const payload = { type: 'I', payment_method: 'PUE', payment_form: form, currency: 'MXN', series: config.serie, folio_number: folio, external_id: id, idempotency_key: key, use: r.usoCfdiDefault, customer: { legal_name: r.nombre, tax_id: r.rfc, tax_system: r.regimenFiscal, address: { zip: r.cpFiscal } }, items: totals.items.map(i => ({ quantity: i.cantidad.toNumber(), product: { description: i.concepto, product_key: i.claveProdServ, unit_key: i.claveUnidad, price: i.valorUnitarioNeto.toNumber(), tax_included: false, taxability: i.objetoImp, taxes: [{ type: 'IVA', rate: 0.16 }] } })) };
        const data = { fiscalConfigId: config.id, customerId: order.customerId, vehicleId: order.vehicleId, workOrderId: order.id, quoteId: order.quoteId, serie: config.serie, folio, formaPago: form, usoCfdi: r.usoCfdiDefault, subtotalNeto: totals.subtotalNeto, iva: totals.iva, total: totals.total, emisor: json({ rfc: config.rfc, nombre: config.nombre, regimenFiscal: config.regimenFiscal, cpFiscal: config.cpFiscal }), receptor: json(r), payload: json(payload), idempotencyKey: key, estado: 'BORRADOR', errorCode: null, creadoPorId: prior?.creadoPorId ?? actor.userId };
        if (prior) {
            await tx.workshopInvoiceItem.deleteMany({ where: { organizationId: actor.organizationId, invoiceId: id } });
            await tx.workshopInvoice.update({ where: { id }, data: { ...data, revision: { increment: 1 } } });
        }
        else {
            await tx.organizationFiscalConfig.update({ where: { id: config.id }, data: { folioSiguiente: { increment: 1 } } });
            await tx.workshopInvoice.create({ data: { id, organizationId: actor.organizationId, ...data } });
        }
        await tx.workshopInvoiceItem.createMany({ data: totals.items.map(i => ({ ...i, organizationId: actor.organizationId, invoiceId: id })) });
        await tx.customerFiscalData.updateMany({ where: { organizationId: actor.organizationId, customerId: order.customerId }, data: { esDefault: false } });
        await tx.customerFiscalData.upsert({ where: { organizationId_customerId_rfc: { organizationId: actor.organizationId, customerId: order.customerId, rfc: r.rfc } }, create: { organizationId: actor.organizationId, customerId: order.customerId, ...r, esDefault: true }, update: { ...r, esDefault: true } });
        await tx.workshopInvoiceEvent.create({ data: event(actor, id, prior ? 'CORRECCION' : 'BORRADOR') });
        return id;
    });
}
/** Claim outside network I/O; frozen payload/key survive timeouts. */
export async function stampInvoice(db: PrismaClient, actor: FiscalActor, id: string, provider: FiscalProvider, expectedRevision?: number) {
    const now = new Date();
    const attemptLease = new Date(now.getTime() + 90000);
    const claimed = await db.$transaction(async (tx) => {
        const candidate = await tx.workshopInvoice.findFirst({ where: { id, organizationId: actor.organizationId }, select: { workOrderId: true } });
        if (!candidate)
            return { count: 0 };
        await tx.$queryRaw `SELECT id FROM "WorkshopWorkOrder" WHERE id=${candidate.workOrderId} AND "organizationId"=${actor.organizationId} FOR UPDATE`;
        await tx.$queryRaw `SELECT id FROM "WorkshopInvoice" WHERE id=${id} AND "organizationId"=${actor.organizationId} FOR UPDATE`;
        const current = await tx.workshopInvoice.findFirstOrThrow({ where: { id, organizationId: actor.organizationId }, include: { items: true, fiscalConfig: true } });
        if (expectedRevision !== undefined && current.revision !== expectedRevision)
            throw Error('La vista previa cambió. Recarga y confirma la revisión actual antes de timbrar.');
        if (current.estado === 'BORRADOR') {
            const order = await tx.workshopWorkOrder.findFirst({ where: { id: current.workOrderId, organizationId: actor.organizationId }, include: { items: { include: { part: { select: { claveProdServ: true, claveUnidad: true, objetoImp: true } } } }, cashMovements: true } });
            if (!order || !['LISTA_PARA_ENTREGA', 'ENTREGADA'].includes(order.estado) || !order.saldo.eq(0))
                throw Error('La orden o el saldo cambiaron. Revisa el cobro antes de timbrar.');
            if (!current.fiscalConfig.activo || current.fiscalConfig.pacEnvironment !== 'sandbox')
                throw Error('Emisor sandbox desactivado.');
            if (await tx.workshopPaymentNotice.count({ where: { organizationId: actor.organizationId, orderId: order.id, reviewedAt: null } }))
                throw Error('Confirma los avisos de cobro pendientes.');
            const fresh = fiscalSnapshot(order.items, current.fiscalConfig.defaults);
            const defaults = defaultsSchema.parse(current.fiscalConfig.defaults);
            const form = paymentForm(order.cashMovements, fresh.total, defaults.cardPaymentForm);
            const issuer = current.emisor as Record<string, unknown>;
            if (['rfc', 'nombre', 'regimenFiscal', 'cpFiscal'].some(field => issuer[field] !== current.fiscalConfig[field as 'rfc' | 'nombre' | 'regimenFiscal' | 'cpFiscal']))
                throw Error('El emisor cambió. Actualiza la vista previa antes de timbrar.');
            const fingerprint = (items: typeof fresh.items) => items.map(i => JSON.stringify([i.concepto, i.claveProdServ, i.claveUnidad, i.objetoImp, i.cantidad.toString(), i.valorUnitarioNeto.toFixed(2), i.importeNeto.toFixed(2), i.ivaImporte.toFixed(2)])).sort().join('\n');
            if (!fresh.total.eq(current.total) || form !== current.formaPago || fingerprint(fresh.items) !== fingerprint(current.items))
                throw Error('Los conceptos o el cobro cambiaron. Actualiza la vista previa y vuelve a confirmar.');
        }
        return tx.workshopInvoice.updateMany({ where: { id, organizationId: actor.organizationId, OR: [{ estado: 'BORRADOR' }, { estado: 'INCIERTA', leaseUntil: { lte: now } }, { estado: 'ENVIANDO', leaseUntil: { lte: now } }] }, data: { estado: 'ENVIANDO', leaseUntil: attemptLease } });
    });
    if (!claimed.count)
        return;
    const row = await db.workshopInvoice.findFirst({ where: { id, organizationId: actor.organizationId, estado: 'ENVIANDO', leaseUntil: attemptLease } });
    if (!row)
        return;
    try {
        // Search first on every attempt. 409 is never treated as an ordinary validation error.
        const existing = await provider.find(id);
        if (Date.now() >= attemptLease.getTime())
            throw new FiscalProviderError('UNCERTAIN', 'attempt_lease_expired');
        const doc = existing ?? await provider.issue(row.payload as Prisma.JsonObject);
        await acceptDocument(db, actor, id, doc, provider, attemptLease);
    }
    catch (error) {
        const rejected = error instanceof FiscalProviderError && error.kind === 'REJECTED' && !row.providerId && !row.uuid;
        const code = error instanceof FiscalProviderError ? error.safeCode : 'pac_result_uncertain';
        await db.$transaction(async (tx) => {
            const changed = await tx.workshopInvoice.updateMany({ where: { id, organizationId: actor.organizationId, estado: 'ENVIANDO', leaseUntil: attemptLease }, data: { estado: rejected ? 'ERROR' : 'INCIERTA', errorCode: code, leaseUntil: new Date(Date.now() + 90000) } });
            if (changed.count)
                await tx.workshopInvoiceEvent.create({ data: event(actor, id, 'ERROR', { code }) });
        });
    }
}
export async function acceptDocument(db: PrismaClient, actor: FiscalActor, id: string, doc: FiscalDocument, provider: FiscalProvider, attemptLease?: Date) {
    const row = await db.workshopInvoice.findFirstOrThrow({ where: { id, organizationId: actor.organizationId } });
    if (doc.livemode || !new Prisma.Decimal(doc.total).eq(row.total))
        throw new FiscalProviderError('UNCERTAIN', 'pac_total_mismatch');
    if (doc.status !== 'valid' || !doc.uuid) {
        await db.workshopInvoice.updateMany({ where: { id, organizationId: actor.organizationId, estado: { in: ['ENVIANDO', 'INCIERTA'] }, ...(attemptLease ? { leaseUntil: attemptLease } : {}) }, data: { providerId: doc.id, estado: 'INCIERTA', errorCode: 'pac_pending' } });
        return;
    }
    const [xml, pdf] = await Promise.all([provider.download(doc.id, 'xml'), provider.download(doc.id, 'pdf')]);
    if (!xml.toString('utf8').includes(doc.uuid) || pdf.subarray(0, 5).toString() !== '%PDF-')
        throw new FiscalProviderError('UNCERTAIN', 'pac_documents_invalid');
    await db.$transaction(async (tx) => {
        const saved = await tx.workshopInvoice.updateMany({ where: { id, organizationId: actor.organizationId, estado: { in: ['ENVIANDO', 'INCIERTA'] }, ...(attemptLease ? { leaseUntil: attemptLease } : {}) }, data: { providerId: doc.id, uuid: doc.uuid, xmlBytes: new Uint8Array(xml), pdfBytes: new Uint8Array(pdf), estado: 'TIMBRADA', timbradaEn: new Date(), errorCode: null, leaseUntil: null } });
        if (saved.count)
            await tx.workshopInvoiceEvent.create({ data: event(actor, id, 'TIMBRADO', { providerId: doc.id, uuid: doc.uuid }) });
    });
}
export async function cancelInvoice(db: PrismaClient, actor: FiscalActor, id: string, motive: string, substitution: string | undefined, provider: FiscalProvider) {
    if (!['01', '02', '03', '04'].includes(motive) || (motive === '01' && !substitution) || (!!substitution && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(substitution)))
        throw Error('Revisa motivo SAT y UUID sustituto.');
    const row = await db.workshopInvoice.findFirst({ where: { id, organizationId: actor.organizationId, estado: { in: ['TIMBRADA', 'CANCELACION_PENDIENTE'] } } });
    if (!row?.providerId)
        throw Error('Factura no disponible para cancelar.');
    // Persist request before external mutation. Pending requests are reconciled with GET, not canceled twice.
    if (row.estado === 'CANCELACION_PENDIENTE' && (row.cancelMotivo !== motive || row.sustituyeUuid !== (substitution ?? null)))
        throw Error('Ya existe una solicitud de cancelación con otro motivo.');
    if (substitution && substitution.toLowerCase() === row.uuid?.toLowerCase())
        throw Error('El UUID sustituto debe ser distinto del comprobante cancelado.');
    try {
        const verify = (d: FiscalDocument) => {
            if (d.id !== row.providerId || d.livemode || (d.uuid && d.uuid !== row.uuid) || !new Prisma.Decimal(d.total).eq(row.total))
                throw new FiscalProviderError('UNCERTAIN', 'pac_cancel_document_mismatch');
        };
        let doc = await provider.get(row.providerId);
        verify(doc);
        const retryable = doc.cancellationStatus === 'none' || (row.estado === 'TIMBRADA' && ['rejected', 'expired'].includes(doc.cancellationStatus));
        if (retryable) {
            const now = new Date();
            const claimed = await db.workshopInvoice.updateMany({ where: { id, organizationId: actor.organizationId, OR: [{ estado: 'TIMBRADA' }, { estado: 'CANCELACION_PENDIENTE', OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] }] }, data: { estado: 'CANCELACION_PENDIENTE', cancelMotivo: motive, sustituyeUuid: substitution ?? null, leaseUntil: new Date(now.getTime() + 90000) } });
            if (!claimed.count)
                return;
            await db.workshopInvoiceEvent.create({ data: event(actor, id, 'CANCELACION_SOLICITADA', { motive }) });
            doc = await provider.cancel(row.providerId, motive, substitution);
            verify(doc);
        }
        const accepted = doc.cancellationStatus === 'accepted';
        const rejected = ['rejected', 'expired'].includes(doc.cancellationStatus);
        await db.$transaction(async (tx) => {
            const changed = await tx.workshopInvoice.updateMany({ where: { id, organizationId: actor.organizationId, estado: { in: ['TIMBRADA', 'CANCELACION_PENDIENTE'] } }, data: { estado: accepted ? 'CANCELADA' : rejected ? 'TIMBRADA' : 'CANCELACION_PENDIENTE', cancelMotivo: motive, sustituyeUuid: substitution ?? null, canceladaEn: accepted ? new Date() : null, ...(accepted || rejected ? { leaseUntil: null } : {}) } });
            if (changed.count)
                await tx.workshopInvoiceEvent.create({ data: event(actor, id, 'CANCELACION', { status: doc.cancellationStatus, motive }) });
        });
    }
    catch (error) {
        await db.workshopInvoiceEvent.create({ data: event(actor, id, 'ERROR', { operation: 'cancel', code: error instanceof FiscalProviderError ? error.safeCode : 'pac_cancel_uncertain' }) });
        throw error;
    }
}
