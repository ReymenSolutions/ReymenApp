// @vitest-environment node
import { Prisma, type PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { acceptDocument, cancelInvoice, stampInvoice } from './service';
import { FiscalProviderError } from './provider';
import { assertPacTotal, projectedPacTotal, fiscalSnapshot } from './snapshot';

const d = (v: string) => new Prisma.Decimal(v);
const actor = { organizationId: 'wolf', userId: 'owner' };
const doc = { id: 'pac', uuid: 'documento', status: 'valid', cancellationStatus: 'none', total: '232.07', livemode: false };
function fixture() {
    const row = { id: 'inv', organizationId: 'wolf', estado: 'ENVIANDO', total: d('232.06'), fiscalConfig: { activo: false },
        providerId: null as string | null, uuid: null as string | null, leaseUntil: new Date(0), updatedAt: new Date(0) };
    const events = vi.fn();
    const db = {
        $transaction: async (run: (tx: unknown) => unknown) => run(db),
        $queryRaw: vi.fn(),
        workshopFiscalLink: { findFirst: vi.fn() },
        workshopInvoice: {
            findFirst: async () => ({ ...row }), findFirstOrThrow: async () => ({ ...row }),
            updateMany: async ({ data }: { data: object }) => { Object.assign(row, data); return { count: 1 }; },
        },
        workshopInvoiceEvent: { create: events },
    } as unknown as PrismaClient;
    const provider = { find: vi.fn(), issue: vi.fn(), email: vi.fn(), download: vi.fn(),
        get: vi.fn(async () => doc), cancel: vi.fn(async () => ({ ...doc, status: 'canceled' })) };
    return { row, db, events, provider };
}

it('respeta el redondeo de 100.03 cotizados más 100.03 adicionales y rechaza IVA incorrecto', () => {
    const item = { tipo: 'SERVICIO' as const, concepto: 'Servicio', cantidad: d('1'), precioUnitarioNeto: d('100.03'),
        importeNeto: d('100.03'), ivaImporte: d('16'), importeConIva: d('116.03'), claveProdServ: null, claveUnidad: null, objetoImp: null };
    const extra = { ...item, requestKey: 'extra' };
    const result = fiscalSnapshot([item, extra], {});
    expect(result.iva.toFixed(2)).toBe('32.00');
    expect(result.total.toFixed(2)).toBe('232.06');
    expect(() => fiscalSnapshot([item, item], {})).toThrow('IVA');
    expect(() => fiscalSnapshot([item, { ...extra, ivaImporte: d('16.01'), importeConIva: d('116.04') }], {})).toThrow('IVA');
});

it('guarda la identidad del PAC con total distinto y permite cancelar sin emitir de nuevo', async () => {
    const { row, db, provider } = fixture();
    await acceptDocument(db, actor, row.id, doc, provider);
    expect(row).toMatchObject({ estado: 'INCIERTA', providerId: doc.id, uuid: doc.uuid, errorCode: 'pac_total_mismatch' });
    await cancelInvoice(db, actor, row.id, '02', undefined, provider);
    expect(row.estado).toBe('CANCELADA');
    expect(provider.issue).not.toHaveBeenCalled();
});
it('concilia por ID incluso con emisor inactivo y reconoce canceled sin otra emisión', async () => {
    const { row, db, provider } = fixture();
    await acceptDocument(db, actor, row.id, doc, provider);
    provider.get.mockResolvedValueOnce({ ...doc, status: 'canceled' });
    await stampInvoice(db, actor, row.id, provider);
    expect(provider.get).toHaveBeenCalledWith(doc.id);
    expect(row.estado).toBe('CANCELADA');
    expect(provider.issue).not.toHaveBeenCalled();
});
it('un emisor inactivo nunca reenvía si la búsqueda no encuentra resultados', async () => {
    const { row, db, provider } = fixture();
    await stampInvoice(db, actor, row.id, provider);
    expect(provider.issue).not.toHaveBeenCalled();
    expect(row.estado).toBe('INCIERTA');
});
it.each(['400', '404', '422', '409', '429', '500', '503', 'timeout'])('cancelación con respuesta %s', async status => {
    const { row, db, provider, events } = fixture();
    Object.assign(row, { estado: 'TIMBRADA', providerId: doc.id, uuid: doc.uuid, total: d(doc.total) });
    provider.cancel.mockRejectedValueOnce(new FiscalProviderError('UNCERTAIN', 'pac_http_' + status));
    const result = cancelInvoice(db, actor, row.id, '02', undefined, provider);
    if (['400', '404', '422'].includes(status)) {
        await result;
        expect(provider.get).toHaveBeenCalledTimes(2);
        expect(row).toMatchObject({ estado: 'TIMBRADA', cancelMotivo: null, sustituyeUuid: null, leaseUntil: null });
        expect(events).toHaveBeenLastCalledWith({ data: expect.objectContaining({ detalle: { status: 'rejected', motive: '02' } }) });
    } else {
        await expect(result).rejects.toThrow();
        expect(provider.get).toHaveBeenCalledTimes(1);
        expect(row.estado).toBe('CANCELACION_PENDIENTE');
    }
});

it('un envío idéntico tiene una sola proyección aunque cambie el origen del concepto', () => {
    const line = { quantity: 1, product: { price: 100.03, tax_included: false, taxability: '02', taxes: [{ type: 'IVA', rate: 0.16 }] } };
    const payload = { items: [line, line] };
    expect(projectedPacTotal(payload).toFixed(2)).toBe('232.07');
    expect(() => assertPacTotal(payload, d('232.07'))).not.toThrow();
    expect(() => assertPacTotal(payload, d('232.06'))).toThrow(/232.07.*232.06/);
    expect(projectedPacTotal({ items: [{ ...line, quantity: 1.333, product: { ...line.product, price: 10.01 } }] }).toFixed(2)).toBe('15.48');
});

it('no marca la cancelación como solicitada si falta su estado y permite reintentar', async () => {
    const { db, row, provider } = fixture();
    Object.assign(row, { estado: 'TIMBRADA', providerId: doc.id, uuid: doc.uuid, total: d(doc.total) });
    provider.get.mockResolvedValueOnce({ ...doc, cancellationStatus: 'unknown' });
    await expect(cancelInvoice(db, actor, row.id, '02', undefined, provider)).rejects.toThrow('No se envió');
    expect(row.estado).toBe('TIMBRADA');
    expect(provider.cancel).not.toHaveBeenCalled();
    await cancelInvoice(db, actor, row.id, '02', undefined, provider);
    expect(provider.cancel).toHaveBeenCalledTimes(1);
    expect(row.estado).toBe('CANCELADA');
});

it('conserva la identidad incierta y explica por qué no reenvía un intento anterior desfasado', async () => {
    const { row, db, provider } = fixture();
    const item = { quantity: 1, product: { price: 100.03, tax_included: false, taxability: '02', taxes: [{ type: 'IVA', rate: 0.16 }] } };
    Object.assign(row, { estado: 'INCIERTA', fiscalConfig: { activo: true }, payload: { items: [item, item] } });
    await expect(stampInvoice(db, actor, row.id, provider)).rejects.toThrow(/232.07.*232.06/);
    expect(row).toMatchObject({ estado: 'INCIERTA', errorCode: 'pac_projection_mismatch' });
    expect(provider.find).toHaveBeenCalledOnce();
    expect(provider.issue).not.toHaveBeenCalled();
});

it('al perder la respuesta de cancelación no cambia el motivo ni reenvía si falta el estado', async () => {
    const { db, row, provider } = fixture();
    Object.assign(row, { estado: 'TIMBRADA', providerId: doc.id, uuid: doc.uuid, total: d(doc.total) });
    provider.cancel.mockRejectedValueOnce(new FiscalProviderError('UNCERTAIN', 'pac_connection_uncertain'));
    await expect(cancelInvoice(db, actor, row.id, '02', undefined, provider)).rejects.toThrow();
    provider.get.mockResolvedValueOnce({ ...doc, cancellationStatus: 'unknown' });
    await expect(cancelInvoice(db, actor, row.id, '02', undefined, provider)).rejects.toThrow('solicitud anterior');
    expect(row).toMatchObject({ estado: 'CANCELACION_PENDIENTE', cancelMotivo: '02' });
    expect(provider.cancel).toHaveBeenCalledTimes(1);
});

it('admite reintentar la cancelación rechazada de un documento con total distinto', async () => {
    const { db, row, provider } = fixture();
    await acceptDocument(db, actor, row.id, doc, provider);
    provider.get.mockResolvedValueOnce({ ...doc, cancellationStatus: 'rejected' });
    await cancelInvoice(db, actor, row.id, '02', undefined, provider);
    expect(provider.cancel).toHaveBeenCalledOnce();
    expect(row.estado).toBe('CANCELADA');
});
