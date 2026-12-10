// @vitest-environment node
import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { prepareInvoice, stampInvoice, cancelInvoice } from './service';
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
