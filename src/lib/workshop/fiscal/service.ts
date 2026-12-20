import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { receiverSchema, type Receiver } from './security';
import { PacProjectionError, assertPacTotal, fiscalSnapshot, paymentForm, defaultsSchema } from './snapshot';
import { FiscalProviderError, type FiscalProvider, type FiscalDocument } from './provider';
export type FiscalActor = {
    organizationId: string;
    userId: string;
};
const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonObject;
function event(actor: FiscalActor, id: string, tipo: string, detalle: Prisma.InputJsonObject = {}) { return { organizationId: actor.organizationId, invoiceId: id, creadoPorId: actor.userId, tipo, detalle }; }
/** Transactional snapshot and identity shared by order and its converted quote. */
export async function prepareInvoice(db: PrismaClient, actor: FiscalActor, orderId: string, configId: string, receiver: Receiver, card?: string) {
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
        const form = paymentForm(order.cashMovements, totals.total, card ?? null);
        if (prior && prior.fiscalConfigId !== config.id)
            throw Error('La corrección debe usar el mismo emisor.');
        const id = prior?.id ?? randomUUID(), key = randomUUID(), folio = prior?.folio ?? config.folioSiguiente;
        const payload = { type: 'I', payment_method: 'PUE', payment_form: form, currency: 'MXN', series: config.serie, folio_number: folio, external_id: id, idempotency_key: key, use: r.usoCfdiDefault, customer: { legal_name: r.nombre, tax_id: r.rfc, tax_system: r.regimenFiscal, address: { zip: r.cpFiscal } }, items: totals.items.map(i => ({ quantity: i.cantidad.toNumber(), product: { description: i.concepto, product_key: i.claveProdServ, unit_key: i.claveUnidad, price: i.valorUnitarioNeto.toNumber(), tax_included: false, taxability: i.objetoImp, taxes: [{ type: 'IVA', rate: 0.16 }] } })) };
        assertPacTotal(payload, totals.total);
        // Guardar el origen de las propuestas junto con el emisor de esta revisión.
        // Las claves del catálogo y de la orden pueden cambiar después de preparar.
        const predeterminados = totals.items.flatMap((item, index) => {
            const line = order.items[index];
            const producto = line.claveProdServ ?? line.part?.claveProdServ;
            const unidad = line.claveUnidad ?? line.part?.claveUnidad;
            return producto && unidad ? [] : [{ concepto: item.concepto,
                claveProdServ: producto ? null : item.claveProdServ, claveUnidad: unidad ? null : item.claveUnidad }];
        });
        const data = { fiscalConfigId: config.id, customerId: order.customerId, vehicleId: order.vehicleId, workOrderId: order.id, quoteId: order.quoteId, serie: config.serie, folio, formaPago: form, usoCfdi: r.usoCfdiDefault, subtotalNeto: totals.subtotalNeto, iva: totals.iva, total: totals.total, emisor: json({ rfc: config.rfc, nombre: config.nombre, regimenFiscal: config.regimenFiscal, cpFiscal: config.cpFiscal, predeterminados }), receptor: json(r), payload: json(payload), idempotencyKey: key, estado: 'BORRADOR', errorCode: null, creadoPorId: prior?.creadoPorId ?? actor.userId };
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
        await tx.workshopInvoiceEvent.create({ data: event(actor, id, prior ? 'CORRECCION' : 'BORRADOR', { formaPago: form }) });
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
            const form = paymentForm(order.cashMovements, fresh.total, current.formaPago);
            assertPacTotal(current.payload, fresh.total);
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
    const row = await db.workshopInvoice.findFirst({ where: { id, organizationId: actor.organizationId, estado: 'ENVIANDO', leaseUntil: attemptLease }, include: { fiscalConfig: { select: { activo: true } } } });
    if (!row)
        return;
    try {
        // Search first on every attempt. 409 is never treated as an ordinary validation error.
        const existing = row.providerId ? await provider.get(row.providerId) : await provider.find(id);
        if (!existing && (!row.fiscalConfig.activo || row.uuid))
            throw new FiscalProviderError('UNCERTAIN', 'pac_reconciliation_required');
        if (Date.now() >= attemptLease.getTime())
            throw new FiscalProviderError('UNCERTAIN', 'attempt_lease_expired');
        if (!existing) assertPacTotal(row.payload, row.total);
        const doc = existing ?? await provider.issue(row.payload as Prisma.JsonObject);
        await acceptDocument(db, actor, id, doc, provider, attemptLease);
    }
    catch (error) {
        const rejected = error instanceof FiscalProviderError && error.kind === 'REJECTED' && !row.providerId && !row.uuid;
        const code = error instanceof PacProjectionError ? 'pac_projection_mismatch'
            : error instanceof FiscalProviderError ? error.safeCode : 'pac_result_uncertain';
        await db.$transaction(async (tx) => {
            const changed = await tx.workshopInvoice.updateMany({ where: { id, organizationId: actor.organizationId, estado: 'ENVIANDO', leaseUntil: attemptLease }, data: { estado: rejected ? 'ERROR' : 'INCIERTA', errorCode: code, leaseUntil: new Date(Date.now() + 90000) } });
            if (changed.count)
                await tx.workshopInvoiceEvent.create({ data: event(actor, id, 'ERROR', { code }) });
        });
        // Un intento antiguo puede seguir sin conciliar. Explicar por qué se bloquea
        // el reenvío sin liberar la identidad para otra emisión.
        if (error instanceof PacProjectionError) throw error;
    }
}
export async function acceptDocument(db: PrismaClient, actor: FiscalActor, id: string, doc: FiscalDocument, provider: FiscalProvider, attemptLease?: Date) {
    const row = await db.workshopInvoice.findFirstOrThrow({ where: { id, organizationId: actor.organizationId } });
    if (doc.livemode !== false || !doc.id || (row.providerId && row.providerId !== doc.id) || (row.uuid && doc.uuid !== row.uuid))
        throw new FiscalProviderError('UNCERTAIN', 'pac_reference_mismatch');
    const where = { id, organizationId: actor.organizationId, estado: { in: ['ENVIANDO', 'INCIERTA'] }, ...(attemptLease ? { leaseUntil: attemptLease } : {}) };
    const canceled = doc.status === 'canceled' || doc.cancellationStatus === 'accepted';
    const mismatch = !/^\d+(?:\.\d+)?$/.test(doc.total) || !new Prisma.Decimal(doc.total).eq(row.total);
    const code = mismatch ? 'pac_total_mismatch' : doc.status !== 'valid' || !doc.uuid ? 'pac_pending' : null;
    // Fijar la identidad antes de descargar. Un fallo de red nunca permite otra emisión.
    const pinned = await db.$transaction(async tx => {
        const result = await tx.workshopInvoice.updateMany({ where, data: {
            providerId: doc.id, uuid: doc.uuid,
            ...(canceled ? { estado: 'CANCELADA', canceladaEn: new Date(), leaseUntil: null, errorCode: null }
                : code ? { estado: 'INCIERTA', errorCode: code, leaseUntil: new Date() } : {}),
        } });
        if (result.count && (canceled || code))
            await tx.workshopInvoiceEvent.create({ data: event(actor, id, canceled ? 'CANCELACION' : 'ERROR',
                { providerId: doc.id, uuid: doc.uuid, code: canceled ? 'pac_canceled' : code, totalPac: doc.total }) });
        return result.count;
    });
    if (!pinned || canceled || code || !doc.uuid) return;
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
    const row = await db.workshopInvoice.findFirst({ where: { id, organizationId: actor.organizationId, OR: [{ estado: { in: ['TIMBRADA', 'CANCELACION_PENDIENTE'] } }, { estado: 'INCIERTA', errorCode: 'pac_total_mismatch', uuid: { not: null } }] } });
    if (!row?.providerId)
        throw Error('Factura no disponible para cancelar.');
    // Persist request before external mutation. Pending requests are reconciled with GET, not canceled twice.
    if (row.estado === 'CANCELACION_PENDIENTE' && (row.cancelMotivo !== motive || row.sustituyeUuid !== (substitution ?? null)))
        throw Error('Ya existe una solicitud de cancelación con otro motivo.');
    if (substitution && substitution.toLowerCase() === row.uuid?.toLowerCase())
        throw Error('El UUID sustituto debe ser distinto del comprobante cancelado.');
    const mismatch = row.errorCode === 'pac_total_mismatch';
    let guard = { id, organizationId: actor.organizationId, estado: row.estado, leaseUntil: row.leaseUntil, updatedAt: row.updatedAt };
    try {
        const verify = (d: FiscalDocument) => {
            if (d.id !== row.providerId || d.livemode !== false || !row.uuid || d.uuid !== row.uuid || (!mismatch && !new Prisma.Decimal(d.total).eq(row.total)))
                throw new FiscalProviderError('UNCERTAIN', 'pac_cancel_document_mismatch');
        };
        let doc = await provider.get(row.providerId);
        verify(doc);
        if (doc.status !== 'canceled' && !['none', 'pending', 'accepted', 'rejected', 'expired'].includes(doc.cancellationStatus))
            throw Error(row.estado === 'CANCELACION_PENDIENTE'
                ? 'El PAC no confirmó el estado de la solicitud anterior. Vuelve a consultarlo.'
                : 'No se envió la cancelación. El PAC no indicó su estado. Vuelve a intentarlo.');
        if (doc.status !== 'valid' && doc.status !== 'canceled' && doc.cancellationStatus === 'none')
            throw Error('No se envió la cancelación. El PAC no indicó su estado. Vuelve a intentarlo.');
        const retryable = doc.status === 'valid' && (doc.cancellationStatus === 'none' ||
            (row.estado !== 'CANCELACION_PENDIENTE' && ['rejected', 'expired'].includes(doc.cancellationStatus)));
        let validationRejected = false;
        if (retryable) {
            const now = new Date();
            if (row.estado === 'CANCELACION_PENDIENTE' && row.leaseUntil && row.leaseUntil > now) return;
            const leaseUntil = new Date(now.getTime() + 90000);
            const claimed = await db.$transaction(async tx => {
                await tx.$queryRaw`SELECT id FROM "WorkshopInvoice" WHERE id = ${id} AND "organizationId" = ${actor.organizationId} FOR UPDATE`;
                return tx.workshopInvoice.updateMany({ where: guard, data: {
                    estado: 'CANCELACION_PENDIENTE', cancelMotivo: motive, sustituyeUuid: substitution ?? null, leaseUntil, updatedAt: now,
                } });
            });
            if (!claimed.count) return;
            guard = { ...guard, estado: 'CANCELACION_PENDIENTE', leaseUntil, updatedAt: now };
            await db.workshopInvoiceEvent.create({ data: event(actor, id, 'CANCELACION_SOLICITADA', { motive }) });
            try {
                doc = await provider.cancel(row.providerId, motive, substitution);
            } catch (error) {
                if (!(error instanceof FiscalProviderError) || !['pac_http_400', 'pac_http_404', 'pac_http_422'].includes(error.safeCode)) throw error;
                doc = await provider.get(row.providerId);
                validationRejected = doc.status === 'valid' && doc.cancellationStatus === 'none';
            }
            verify(doc);
        }
        const accepted = doc.status === 'canceled' || doc.cancellationStatus === 'accepted';
        const rejected = !accepted && (validationRejected || ['rejected', 'expired'].includes(doc.cancellationStatus));
        await db.$transaction(async (tx) => {
            const changed = await tx.workshopInvoice.updateMany({ where: guard, data: {
                estado: accepted ? 'CANCELADA' : rejected ? (mismatch ? 'INCIERTA' : 'TIMBRADA') : 'CANCELACION_PENDIENTE',
                cancelMotivo: rejected ? null : motive, sustituyeUuid: rejected ? null : substitution ?? null,
                canceladaEn: accepted ? new Date() : null,
                ...(accepted || rejected ? { leaseUntil: rejected && mismatch ? new Date() : null } : {}),
                ...(accepted ? { errorCode: null } : rejected && !mismatch ? { errorCode: 'pac_cancel_rejected' } : {}),
            } });
            if (changed.count)
                await tx.workshopInvoiceEvent.create({ data: event(actor, id, 'CANCELACION', { status: validationRejected ? 'rejected' : doc.cancellationStatus, motive }) });
        });
    }
    catch (error) {
        await db.workshopInvoiceEvent.create({ data: event(actor, id, 'ERROR', { operation: 'cancel', code: error instanceof FiscalProviderError ? error.safeCode : 'pac_cancel_uncertain' }) });
        throw error;
    }
}
