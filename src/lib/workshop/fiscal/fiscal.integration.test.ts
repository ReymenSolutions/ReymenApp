// @vitest-environment node
import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { simulate, voidSimulation } from './simulation';
import { prepareInvoice, stampInvoice, cancelInvoice } from './service';
import { saveIssuerConfiguration } from './config';
import { FiscalProviderError, type FiscalDocument } from './provider';
const db = new PrismaClient(), suffix = randomUUID();
let a: string, b: string, orderId: string, configId: string, customerId: string;
const receiver = { rfc: 'AAA010101AAA', nombre: 'CLIENTE DE PRUEBA', regimenFiscal: '601', cpFiscal: '64000', usoCfdiDefault: 'G03' };
const doc: FiscalDocument = { id: 'pac-test', uuid: 'd86af809-d6b4-489a-a882-d99629bf0129', status: 'valid', cancellationStatus: 'none', total: '4400', livemode: false };
function provider() { let stored: FiscalDocument | null = null; return { find: vi.fn(async () => stored), issue: vi.fn(async () => { stored = doc; return doc; }), get: vi.fn(async () => doc), download: vi.fn(async (_id: string, f: string) => Buffer.from(f === 'pdf' ? '%PDF-test' : '<xml UUID="' + doc.uuid + '"/>')), cancel: vi.fn(async () => ({ ...doc, cancellationStatus: 'pending' })), email: vi.fn(async () => { }), store: (d: FiscalDocument) => { stored = d; } }; }
beforeAll(async () => {
    a = (await db.organization.create({ data: { name: 'Fiscal isolated A', n8nWebhookSecret: randomUUID(), slug: 'fiscal-a-' + suffix } })).id;
    b = (await db.organization.create({ data: { name: 'Fiscal isolated B', n8nWebhookSecret: randomUUID(), slug: 'fiscal-b-' + suffix } })).id;
    customerId = (await db.customer.create({ data: { organizationId: a, phone: '+528100000000', phoneKey: '8100000000', name: 'Sandbox' } })).id;
    const vehicle = await db.workshopVehicle.create({ data: { organizationId: a, customerId, marca: 'Prueba', modelo: 'Sandbox', anio: 2020, kilometrajeActual: 10 } });
    const quote = await db.workshopQuote.create({ data: { organizationId: a, customerId, vehicleId: vehicle.id, servicioTitulo: 'Prueba fiscal', estado: 'CONVERTIDA', subtotalNeto: '3793.10', iva: '606.90', total: '4400' } });
    const order = await db.workshopWorkOrder.create({ data: { organizationId: a, customerId, vehicleId: vehicle.id, quoteId: quote.id, folio: 'TEST-ONLY', kilometrajeIngreso: 10, estado: 'LISTA_PARA_ENTREGA', saldo: 0, anticipo: 4400, items: { create: { organizationId: a, tipo: 'SERVICIO', concepto: 'Servicio', cantidad: 1, unidad: 'serv', precioUnitarioNeto: '3793.10', importeNeto: '3793.10', ivaImporte: '606.90', importeConIva: '4400' } } } });
    orderId = order.id;
    await db.workshopCashMovement.create({ data: { organizationId: a, workOrderId: orderId, tipo: 'INGRESO', concepto: 'Pago prueba', monto: '4400', metodo: 'EFECTIVO' } });
    configId = (await db.organizationFiscalConfig.create({ data: { organizationId: a, rfc: 'EKU9003173C9', nombre: 'ESCUELA KEMPER URGATE', regimenFiscal: '601', cpFiscal: '64000', serie: 'T', providerOrganizationId: 'sandbox-org', credentialEnvRef: 'FACTURAPI_TEST_KEY_WOLF', defaults: {}, activo: true } })).id;
}, 30000);
afterAll(async () => {
    if (a) {
        await db.workshopFiscalLink.deleteMany({ where: { organizationId: a } });
        await db.workshopFiscalSimulation.deleteMany({ where: { organizationId: a } });
        await db.workshopInvoiceEvent.deleteMany({ where: { organizationId: a } });
        await db.workshopInvoiceItem.deleteMany({ where: { organizationId: a } });
        await db.workshopInvoice.deleteMany({ where: { organizationId: a } });
        await db.customerFiscalData.deleteMany({ where: { organizationId: a } });
        await db.organizationFiscalConfig.deleteMany({ where: { organizationId: a } });
        await db.workshopCashMovement.deleteMany({ where: { organizationId: a } });
        await db.workshopOrderItem.deleteMany({ where: { organizationId: a } });
        await db.workshopWorkOrder.deleteMany({ where: { organizationId: a } });
        await db.workshopQuote.deleteMany({ where: { organizationId: a } });
        await db.workshopVehicle.deleteMany({ where: { organizationId: a } });
        await db.customer.deleteMany({ where: { organizationId: a } });
        await db.auditLog.deleteMany({ where: { organizationId: a } });
        await db.user.deleteMany({ where: { organizationId: a } });
        await db.organization.delete({ where: { id: a } });
    }
    if (b)
        await db.organization.delete({ where: { id: b } });
    await db.$disconnect();
});
it('keeps one snapshot and stamps only once under concurrent double clicks', async () => {
    const actor = { organizationId: a, userId: 'owner-test' };
    const ids = await Promise.all([prepareInvoice(db, actor, orderId, configId, receiver), prepareInvoice(db, actor, orderId, configId, receiver)]);
    expect(ids[0]).toBe(ids[1]);
    expect((await db.organizationFiscalConfig.findUniqueOrThrow({ where: { id: configId } })).folioSiguiente).toBe(2);
    const p = provider();
    await Promise.all([stampInvoice(db, actor, ids[0], p), stampInvoice(db, actor, ids[0], p)]);
    expect(p.issue).toHaveBeenCalledTimes(1);
    const row = await db.workshopInvoice.findUniqueOrThrow({ where: { id: ids[0] } });
    expect(row.estado).toBe('TIMBRADA');
    expect(row.total.toFixed(2)).toBe('4400.00');
    expect(row.xmlBytes).not.toBeNull();
    await expect(prepareInvoice(db, { organizationId: b, userId: 'foreign' }, orderId, configId, receiver)).rejects.toThrow();
    await stampInvoice(db, { organizationId: b, userId: 'foreign' }, ids[0], p);
    expect(p.issue).toHaveBeenCalledTimes(1);
    await expect(db.workshopInvoiceEvent.create({ data: { organizationId: b, invoiceId: ids[0], tipo: 'ERROR', creadoPorId: 'foreign', detalle: {} } })).rejects.toThrow();
    // Cancellation is pending until PAC confirmation, and originals remain available.
    await cancelInvoice(db, actor, ids[0], '02', undefined, p);
    expect((await db.workshopInvoice.findUniqueOrThrow({ where: { id: ids[0] } })).estado).toBe('CANCELACION_PENDIENTE');
    p.get.mockResolvedValue({ ...doc, cancellationStatus: 'accepted' });
    await cancelInvoice(db, actor, ids[0], '02', undefined, p);
    expect((await db.workshopInvoice.findUniqueOrThrow({ where: { id: ids[0] } })).estado).toBe('CANCELADA');
    // Exercise corrected rejection and ambiguous timeout with the same retained capture.
    await db.workshopInvoice.update({ where: { id: ids[0] }, data: { estado: 'BORRADOR', providerId: null, uuid: null } });
    const rejected = provider();
    rejected.issue.mockRejectedValueOnce(new FiscalProviderError('REJECTED', 'fiscal_data_rejected'));
    await stampInvoice(db, actor, ids[0], rejected);
    expect((await db.workshopInvoice.findUniqueOrThrow({ where: { id: ids[0] } })).estado).toBe('ERROR');
    const corrected = await prepareInvoice(db, actor, orderId, configId, { ...receiver, cpFiscal: '64001' });
    expect(corrected).toBe(ids[0]);
    const capture = await db.workshopInvoice.findUniqueOrThrow({ where: { id: corrected } });
    expect((capture.receptor as {
        cpFiscal: string;
    }).cpFiscal).toBe('64001');
    const uncertain = provider();
    uncertain.issue.mockImplementationOnce(async () => { uncertain.store(doc); throw Error('network timeout'); });
    await stampInvoice(db, actor, corrected, uncertain);
    expect((await db.workshopInvoice.findUniqueOrThrow({ where: { id: corrected } })).estado).toBe('INCIERTA');
    await db.workshopInvoice.update({ where: { id: corrected }, data: { leaseUntil: new Date(0) } });
    await stampInvoice(db, actor, corrected, uncertain);
    expect(uncertain.issue).toHaveBeenCalledTimes(1);
    expect((await db.workshopInvoice.findUniqueOrThrow({ where: { id: corrected } })).idempotencyKey).toBe(capture.idempotencyKey);
}, 30000);
async function newPaidOrder() {
    const base = await db.workshopWorkOrder.findUniqueOrThrow({ where: { id: orderId }, select: { vehicleId: true } });
    const quote = await db.workshopQuote.create({ data: { organizationId: a, customerId, vehicleId: base.vehicleId, servicioTitulo: 'Caso adicional sandbox', estado: 'CONVERTIDA', subtotalNeto: '3793.10', iva: '606.90', total: '4400' } });
    const order = await db.workshopWorkOrder.create({ data: { organizationId: a, customerId, vehicleId: base.vehicleId, quoteId: quote.id, folio: 'TEST-' + randomUUID(), kilometrajeIngreso: 10, estado: 'LISTA_PARA_ENTREGA', saldo: 0, anticipo: 4400, items: { create: { organizationId: a, tipo: 'SERVICIO', concepto: 'Servicio', cantidad: 1, unidad: 'serv', precioUnitarioNeto: '3793.10', importeNeto: '3793.10', ivaImporte: '606.90', importeConIva: '4400' } } } });
    await db.workshopCashMovement.create({ data: { organizationId: a, workOrderId: order.id, tipo: 'INGRESO', concepto: 'Pago de prueba', monto: 4400, metodo: 'EFECTIVO' } });
    return order.id;
}
it('allows draft correction but binds stamping to the reviewed revision', async () => {
    const actor = { organizationId: a, userId: 'owner-test' }, source = await newPaidOrder();
    const id = await prepareInvoice(db, actor, source, configId, receiver), before = await db.workshopInvoice.findUniqueOrThrow({ where: { id } });
    const same = await prepareInvoice(db, { ...actor, userId: 'other-owner-test' }, source, configId, { ...receiver, cpFiscal: '64002' });
    const corrected = await db.workshopInvoice.findUniqueOrThrow({ where: { id } });
    expect(same).toBe(id);
    expect(corrected.folio).toBe(before.folio);
    expect(corrected.creadoPorId).toBe(before.creadoPorId);
    expect(corrected.revision).toBe(before.revision + 1);
    expect(corrected.receptor).toMatchObject({ cpFiscal: '64002' });
    const p = provider();
    const ownDoc = { ...doc, uuid: randomUUID() };
    p.issue.mockImplementationOnce(async () => { p.store(ownDoc); return ownDoc; });
    p.download.mockImplementation(async (_id: string, f: string) => Buffer.from(f === 'pdf' ? '%PDF-test' : '<xml UUID="' + ownDoc.uuid + '"/>'));
    await expect(stampInvoice(db, actor, id, p, before.revision)).rejects.toThrow('cambió');
    expect(p.issue).not.toHaveBeenCalled();
    await stampInvoice(db, actor, id, p, corrected.revision);
    expect(p.issue).toHaveBeenCalledTimes(1);
});
it('rechecks balance, cash and concepts before first issue instead of using stale approval', async () => {
    const actor = { organizationId: a, userId: 'owner-test' }, source = await newPaidOrder(), id = await prepareInvoice(db, actor, source, configId, receiver), p = provider();
    await db.workshopWorkOrder.update({ where: { id: source }, data: { saldo: 1 } });
    await expect(stampInvoice(db, actor, id, p)).rejects.toThrow('saldo');
    await db.workshopWorkOrder.update({ where: { id: source }, data: { saldo: 0 } });
    await db.workshopCashMovement.updateMany({ where: { organizationId: a, workOrderId: source }, data: { monto: 4399 } });
    await expect(stampInvoice(db, actor, id, p)).rejects.toThrow('completo');
    await db.workshopCashMovement.updateMany({ where: { organizationId: a, workOrderId: source }, data: { monto: 4400 } });
    await db.workshopOrderItem.updateMany({ where: { organizationId: a, workOrderId: source }, data: { concepto: 'Concepto modificado' } });
    await expect(stampInvoice(db, actor, id, p)).rejects.toThrow('conceptos');
    expect(p.find).not.toHaveBeenCalled();
    expect(p.issue).not.toHaveBeenCalled();
    expect((await db.workshopInvoice.findUniqueOrThrow({ where: { id } })).estado).toBe('BORRADOR');
});
it('recovers a cancel request that never reached PAC and preserves the requested motive', async () => {
    const actor = { organizationId: a, userId: 'owner-test' }, source = await newPaidOrder(), id = await prepareInvoice(db, actor, source, configId, receiver), p = provider();
    // Synthetic UUID must differ per invoice within a tenant, just as a PAC would generate it.
    const ownDoc = { ...doc, id: 'cancel-pac', uuid: randomUUID() };
    p.issue.mockImplementationOnce(async () => { p.store(ownDoc); return ownDoc; });
    p.download.mockImplementation(async (_id: string, f: string) => Buffer.from(f === 'pdf' ? '%PDF-test' : '<xml UUID="' + ownDoc.uuid + '"/>'));
    p.get.mockResolvedValue(ownDoc);
    p.cancel.mockResolvedValue({ ...ownDoc, cancellationStatus: 'pending' });
    await stampInvoice(db, actor, id, p);
    p.cancel.mockRejectedValueOnce(Error('synthetic connection loss'));
    const substitution = randomUUID();
    await expect(cancelInvoice(db, actor, id, '01', substitution, p)).rejects.toThrow('synthetic');
    expect((await db.workshopInvoice.findUniqueOrThrow({ where: { id } })).estado).toBe('CANCELACION_PENDIENTE');
    await cancelInvoice(db, actor, id, '01', substitution, p);
    expect(p.cancel).toHaveBeenCalledTimes(1);
    await db.workshopInvoice.update({ where: { id }, data: { leaseUntil: new Date(0) } });
    await cancelInvoice(db, actor, id, '01', substitution, p);
    expect(p.cancel).toHaveBeenCalledTimes(2);
    expect(p.cancel).toHaveBeenLastCalledWith(ownDoc.id, '01', substitution);
    p.get.mockResolvedValue({ ...ownDoc, cancellationStatus: 'accepted' });
    await cancelInvoice(db, actor, id, '01', substitution, p);
    const final = await db.workshopInvoice.findUniqueOrThrow({ where: { id } });
    expect(final.estado).toBe('CANCELADA');
    expect(final.cancelMotivo).toBe('01');
    expect(final.sustituyeUuid).toBe(substitution);
    expect(final.xmlBytes).not.toBeNull();
    expect(await db.workshopInvoiceEvent.count({ where: { organizationId: a, invoiceId: id, tipo: 'ERROR' } })).toBe(1);
});
it('fences an expired worker so its delayed rejection cannot overwrite a new attempt', async () => {
    const actor = { organizationId: a, userId: 'owner-test' }, source = await newPaidOrder(), id = await prepareInvoice(db, actor, source, configId, receiver);
    const first = provider(), second = provider();
    const ownDoc = { ...doc, id: 'fenced-pac', uuid: randomUUID() };
    let rejectOld!: (e: Error) => void, resolveNew!: (d: FiscalDocument) => void;
    first.issue.mockImplementation(() => new Promise((_resolve, reject) => { rejectOld = reject; }));
    second.issue.mockImplementation(() => new Promise(resolve => { resolveNew = resolve; }));
    second.download.mockImplementation(async (_id: string, f: string) => Buffer.from(f === 'pdf' ? '%PDF-test' : '<xml UUID="' + ownDoc.uuid + '"/>'));
    const oldAttempt = stampInvoice(db, actor, id, first);
    await vi.waitFor(() => expect(first.issue).toHaveBeenCalledTimes(1));
    await db.workshopInvoice.update({ where: { id }, data: { leaseUntil: new Date(0) } });
    const newAttempt = stampInvoice(db, actor, id, second);
    await vi.waitFor(() => expect(second.issue).toHaveBeenCalledTimes(1));
    rejectOld(new FiscalProviderError('REJECTED', 'fiscal_data_rejected'));
    await oldAttempt;
    expect((await db.workshopInvoice.findUniqueOrThrow({ where: { id } })).estado).toBe('ENVIANDO');
    resolveNew(ownDoc);
    await newAttempt;
    expect((await db.workshopInvoice.findUniqueOrThrow({ where: { id } })).estado).toBe('TIMBRADA');
});
it('allows correcting a draft-only PAC association while preserving reserved folios and freezing submitted issuers', async () => {
    const user = await db.user.create({ data: { email: 'config-' + suffix + '@example.invalid', role: 'OWNER', organizationId: a } }), actor = { organizationId: a, userId: user.id };
    const data = { rfc: 'AAA010101AAA', nombre: 'EMISOR SINTETICO', regimenFiscal: '601', cpFiscal: '64000', serie: 'CFG', folioSiguiente: 1, providerOrganizationId: 'placeholder-pac', credentialEnvRef: 'FACTURAPI_TEST_KEY_PLACEHOLDER', defaults: {}, activo: true };
    await saveIssuerConfiguration(db, actor, data);
    const cfg = await db.organizationFiscalConfig.findUniqueOrThrow({ where: { organizationId_rfc: { organizationId: a, rfc: data.rfc } } });
    const source = await newPaidOrder(), id = await prepareInvoice(db, actor, source, cfg.id, receiver), next = (await db.organizationFiscalConfig.findUniqueOrThrow({ where: { id: cfg.id } })).folioSiguiente;
    await saveIssuerConfiguration(db, actor, { ...data, folioSiguiente: next, providerOrganizationId: 'corrected-pac', credentialEnvRef: 'FACTURAPI_TEST_KEY_CORRECTED' });
    expect((await db.organizationFiscalConfig.findUniqueOrThrow({ where: { id: cfg.id } })).providerOrganizationId).toBe('corrected-pac');
    await expect(saveIssuerConfiguration(db, actor, { ...data, folioSiguiente: 1 })).rejects.toThrow('reservados');
    await db.workshopInvoice.update({ where: { id }, data: { estado: 'INCIERTA', providerId: 'pending-synthetic' } });
    await expect(saveIssuerConfiguration(db, actor, { ...data, folioSiguiente: next })).rejects.toThrow('identidad PAC');
    await db.workshopInvoice.update({ where: { id }, data: { estado: 'ERROR' } });
    await expect(prepareInvoice(db, actor, source, cfg.id, receiver)).rejects.toThrow('referencia PAC');
    await db.workshopInvoice.update({where:{id},data:{estado:'BORRADOR',providerId:null}});await db.workshopInvoiceEvent.create({data:{organizationId:a,invoiceId:id,tipo:'ERROR',creadoPorId:user.id,detalle:{code:'synthetic_prior_attempt'}}});await expect(saveIssuerConfiguration(db,actor,{...data,folioSiguiente:next})).rejects.toThrow('identidad PAC');
});

it('vincula PPD con dos pagos sin duplicarlos y aísla otra organización', async () => {
    const actor = { organizationId: a, userId: 'owner-test' };
    const source = await newPaidOrder();
    const first = await db.workshopCashMovement.findFirstOrThrow({ where: { organizationId: a, workOrderId: source } });
    await db.workshopCashMovement.update({ where: { id: first.id }, data: { monto: 1000 } });
    await db.workshopWorkOrder.update({ where: { id: source }, data: { saldo: 3400, anticipo: 1000, creditoAutorizadoEn: new Date() } });
    const input = { kind: 'PPD', orders: [source], configId, receiver };
    await expect(simulate(db, { ...actor, organizationId: b }, input)).rejects.toThrow();
    const preview = await simulate(db, actor, input);
    await expect(simulate(db, actor, input, 'obsoleta')).rejects.toThrow('vista previa');
    const [one, two] = await Promise.all([simulate(db, actor, input, preview.revision), simulate(db, actor, input, preview.revision)]);
    expect(one.id).toBeTruthy();
    expect(one.id).toBe(two.id);
    await expect(prepareInvoice(db, actor, source, configId, receiver)).rejects.toThrow('totalmente pagada');
    const payment = { kind: 'PAGO', orders: [source], configId, movement: first.id };
    const part = await simulate(db, actor, payment);
    const paid = await simulate(db, actor, payment, part.revision);
    expect((await simulate(db, actor, payment, part.revision)).id).toBe(paid.id);
    const last = await db.workshopCashMovement.create({ data: { organizationId: a, workOrderId: source, tipo: 'INGRESO', concepto: 'Liquidación', metodo: 'TRANSFERENCIA', monto: 3400, fecha: new Date(first.fecha.getTime() + 1000) } });
    await db.workshopWorkOrder.update({ where: { id: source }, data: { saldo: 0, anticipo: 4400 } });
    const final = { ...payment, movement: last.id };
    const next = await simulate(db, actor, final);
    const saved = await simulate(db, actor, final, next.revision);
    expect(JSON.parse(saved.summary).documento).toMatchObject({ uuidSimulado: one.id, parcialidad: 2, saldoAnterior: '3400.00', pagado: '3400.00', insoluto: '0.00' });
}, 30000);

it('congela dos órdenes en una global, excluye solicitud individual y permite facturar sin depender de la simulación', async () => {
    const actor = { organizationId: a, userId: 'owner-test' };
    const ids = [await newPaidOrder(), await newPaidOrder(), await newPaidOrder()];
    await db.workshopWorkOrder.updateMany({ where: { organizationId: a, id: { in: ids } },
        data: { estado: 'ENTREGADA', entregadaEn: new Date('2026-02-10T18:00:00Z') } });
    await db.workshopWorkOrder.update({ where: { id: ids[2] }, data: { facturaSolicitada: true } });
    const input = { kind: 'GLOBAL', orders: [], configId, day: '2026-02-10', receiver: {
        ...receiver, rfc: 'XAXX010101000', nombre: 'PUBLICO EN GENERAL', regimenFiscal: '616', usoCfdiDefault: 'S01',
    } };
    const preview = await simulate(db, actor, input);
    const [one, two] = await Promise.all([simulate(db, actor, input, preview.revision), simulate(db, actor, input, preview.revision)]);
    expect(one.id).toBeTruthy();
    expect(one.id).toBe(two.id);
    expect(JSON.parse(one.summary).total).toBe('8800.00');
    const links = await db.workshopFiscalLink.findMany({ where: { organizationId: a, simulationId: one.id } });
    expect(links.map(l => l.workOrderId).sort()).toEqual(ids.slice(0, 2).sort());
    await expect(prepareInvoice(db, actor, ids[0], configId, receiver)).resolves.toBeTruthy();
    await expect(simulate(db, actor, input)).rejects.toThrow('historial');
    await expect(voidSimulation(db, { ...actor, organizationId: b }, one.id!, 'Prueba de otra organización')).rejects.toThrow();
    await voidSimulation(db, actor, one.id!, 'Revisión del corte global');
    const archived = await db.workshopFiscalSimulation.findUniqueOrThrow({ where: { id: one.id! }, include: { links: true } });
    expect(archived.voidedById).toBe(actor.userId);
    expect(archived.links).toHaveLength(2);
    const replacement = await simulate(db, actor, input);
    expect(JSON.parse(replacement.summary).total).toBe('4400.00');
}, 30000);

it('reserva un anticipo y serializa dos aplicaciones iguales', async () => {
    const actor = { organizationId: a, userId: 'owner-test' };
    const source = await newPaidOrder();
    const { id: movement } = await db.workshopCashMovement.findFirstOrThrow({ where: { organizationId: a, workOrderId: source } });
    const input = { kind: 'ANTICIPO', orders: [source], configId, movement, unpriced: true, receiver, reason: 'Ejercicio de anticipo sin precio' };
    await simulate(db, actor, input, (await simulate(db, actor, input)).revision);
    const apply = { kind: 'APLICACION', orders: [source], configId, amount: '3000' };
    const preview = await simulate(db, actor, apply);
    const [one, two] = await Promise.all([simulate(db, actor, apply, preview.revision), simulate(db, actor, apply, preview.revision)]);
    expect(one.id).toBeTruthy();
    expect(one.id).toBe(two.id);
    expect(JSON.parse(one.summary).documento.remanente).toBe('1400.00');
    await expect(simulate(db, actor, apply)).rejects.toThrow('disponible');
}, 30000);

it('serializa notas y permite la cancelación del ingreso relacionado', async () => {
    const actor = { organizationId: a, userId: 'owner-test' }, source = await newPaidOrder();
    const id = await prepareInvoice(db, actor, source, configId, receiver);
    await db.workshopInvoice.update({ where: { id }, data: { estado: 'TIMBRADA', providerId: randomUUID(), uuid: randomUUID() } });
    const input = { kind: 'NOTA', orders: [source], configId, amount: '3000', reason: 'Descuento simulado' };
    const preview = await simulate(db, actor, input);
    const [one, two] = await Promise.all([simulate(db, actor, input, preview.revision), simulate(db, actor, input, preview.revision)]);
    expect(one.id).toBeTruthy();
    expect(one.id).toBe(two.id);
    await expect(simulate(db, actor, input)).rejects.toThrow('saldo');
    const pac = provider();
    const original = await db.workshopInvoice.findUniqueOrThrow({ where: { id } });
    const owned = { ...doc, id: original.providerId!, uuid: original.uuid! };
    pac.get.mockResolvedValue(owned);
    pac.cancel.mockResolvedValue({ ...owned, cancellationStatus: 'accepted' });
    await cancelInvoice(db, actor, id, '02', undefined, pac);
    expect(pac.cancel).toHaveBeenCalledTimes(1);
}, 30000);
