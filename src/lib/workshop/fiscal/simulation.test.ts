import { Prisma } from '@prisma/client';
import { it, expect } from 'vitest';
import { installment } from './simulation';
const d = (v: string) => new Prisma.Decimal(v);

it('calcula parcialidades y saldo insoluto al centavo sin permitir excedentes', () => {
    expect(installment(d('100'), [], d('33.33'))).toEqual({ parcialidad: 1, saldoAnterior: '100.00', pagado: '33.33', insoluto: '66.67' });
    expect(installment(d('100'), [d('33.33'), d('33.33')], d('33.34'))).toEqual({ parcialidad: 3, saldoAnterior: '33.34', pagado: '33.34', insoluto: '0.00' });
    expect(() => installment(d('100'), [d('99')], d('1.01'))).toThrow();
    expect(() => installment(d('100'), [], d('0'))).toThrow();
});

import type { PrismaClient, WorkshopFiscalSimulation } from '@prisma/client';
import { simulate, type SimulationInput } from './simulation';

const actor = { organizationId: 'wolf', userId: 'owner' };
const receiver = { rfc: 'AAA010101AAA', nombre: 'CLIENTE DE PRUEBA', regimenFiscal: '601', cpFiscal: '64000', usoCfdiDefault: 'G03' };
const input = { configId: 'issuer', orders: ['order'] };
function fixture() {
    const order = { id: 'order', folio: 'A', customerId: 'customer', estado: 'LISTA_PARA_ENTREGA', creditoAutorizadoEn: new Date(0),
        saldo: d('66'), paymentNotices: [], invoices: [] as object[], fiscalLinks: [] as { simulation: WorkshopFiscalSimulation }[],
        items: [{ tipo: 'SERVICIO', concepto: 'Servicio', cantidad: d('1'), precioUnitarioNeto: d('100'), importeNeto: d('100'),
            ivaImporte: d('16'), importeConIva: d('116') }],
        cashMovements: [{ id: 'first', tipo: 'INGRESO', metodo: 'EFECTIVO', monto: d('50'), fecha: new Date(0) }] };
    const db = {
        $transaction: (run: (tx: unknown) => unknown) => run(db),
        $queryRaw: () => [order], $executeRaw: () => 1,
        organization: { findUniqueOrThrow: () => ({ timezone: 'America/Mexico_City' }) },
        organizationFiscalConfig: { findFirst: () => ({ id: 'issuer', defaults: {} }) },
        workshopWorkOrder: { findMany: () => [order] },
        workshopFiscalSimulation: {
            findUnique: () => order.fiscalLinks.find(link => link.simulation.tipo === 'GLOBAL')?.simulation,
            create: ({ data }: { data: WorkshopFiscalSimulation }) => {
            const simulation = { ...data, id: crypto.randomUUID() };
            order.fiscalLinks.push({ simulation });
            return simulation;
        } },
        workshopFiscalLink: { createMany: () => undefined },
    } as unknown as PrismaClient;
    const confirm = async (request: SimulationInput) => {
        const preview = await simulate(db, actor, request);
        expect(preview.id).toBeUndefined();
        return simulate(db, actor, request, preview.revision);
    };
    return { order, db, confirm };
}

it('simula PPD, un abono y la liquidación sin duplicar la parcialidad', async () => {
    const { db, order, confirm } = fixture();
    const ppd = await confirm({ ...input, kind: 'PPD', receiver });
    const request = { ...input, kind: 'PAGO', movement: 'first' } as const;
    const first = await confirm(request);
    expect((await simulate(db, actor, request, first.revision)).id).toBe(first.id);
    expect(JSON.parse(first.summary).documento).toMatchObject({ uuidSimulado: ppd.id, parcialidad: 1, insoluto: '66.00' });
    order.cashMovements.push({ id: 'last', tipo: 'INGRESO', metodo: 'TARJETA', monto: d('66'), fecha: new Date(1000) });
    order.saldo = d('0');
    const last = await confirm({ ...request, movement: 'last', card: '28' });
    expect(JSON.parse(last.summary).documento).toMatchObject({ forma: '28', parcialidad: 2, saldoAnterior: '66.00', insoluto: '0.00' });
    expect(order.fiscalLinks).toHaveLength(3);
});

it('exige justificación para un anticipo y conserva el remanente sin duplicar el cobro', async () => {
    const { db, order, confirm } = fixture();
    const advance = { ...input, kind: 'ANTICIPO', movement: 'first', receiver } as const;
    await expect(confirm(advance)).rejects.toThrow('contador');
    const saved = await confirm({ ...advance, unpriced: true, reason: 'Prueba de servicio sin definir' });
    expect(saved.id).toBeTruthy();
    order.saldo = d('0');
    order.cashMovements.push({ ...order.cashMovements[0], id: 'second', monto: d('66') });
    const apply = { ...input, kind: 'APLICACION', amount: '30' } as const;
    const first = await confirm(apply);
    expect(JSON.parse(first.summary).documento.remanente).toBe('20.00');
    expect((await simulate(db, actor, apply, first.revision)).id).toBe(first.id);
    await expect(confirm(apply)).rejects.toThrow('disponible');
    const final = await confirm({ ...apply, amount: '20' });
    expect(JSON.parse(final.summary).documento.remanente).toBe('0.00');
    expect(order.cashMovements).toHaveLength(2);
});

it('vincula la nota al UUID original y limita el egreso acumulado con IVA', async () => {
    const { db, order, confirm } = fixture();
    const note = { ...input, kind: 'NOTA', reason: 'Descuento de prueba', amount: '58' } as const;
    await expect(confirm(note)).rejects.toThrow('timbrada');
    order.saldo = d('0');
    order.cashMovements[0].monto = d('116');
    const uuid = crypto.randomUUID();
    order.invoices.push({ id: 'original', estado: 'TIMBRADA', uuid, fiscalConfigId: input.configId, receptor: receiver, iva: d('16'), total: d('116') });
    const first = await confirm(note);
    expect(JSON.parse(first.summary).documento).toMatchObject({ uuidOrigen: uuid, neto: '50.00', iva: '8.00', disponible: '58.00' });
    expect((await simulate(db, actor, note, first.revision)).id).toBe(first.id);
    await expect(confirm({ ...note, amount: '58.01' })).rejects.toThrow('saldo');
    expect(JSON.parse((await confirm(note)).summary).documento.disponible).toBe('0.00');
});

it('excluye solicitudes individuales y fechas ajenas y evita repetir el corte global', async () => {
    const { db, order, confirm } = fixture();
    const global = { configId: 'issuer', orders: [], kind: 'GLOBAL', day: '2026-01-02',
        receiver: { ...receiver, rfc: 'XAXX010101000', nombre: 'PUBLICO EN GENERAL', regimenFiscal: '616', usoCfdiDefault: 'S01' } } as const;
    Object.assign(order, { estado: 'ENTREGADA', entregadaEn: new Date('2026-01-03T05:30:00Z'), facturaSolicitada: true,
        creditoAutorizadoEn: null, saldo: d('0') });
    order.cashMovements[0].monto = d('116');
    const request: SimulationInput = { ...global, orders: [] };
    await expect(confirm(request)).rejects.toThrow();
    Object.assign(order, { facturaSolicitada: false });
    await expect(confirm({ ...request, day: '2026-01-03' })).rejects.toThrow();
    await expect(confirm({ ...request, day: '2026-02-30' })).rejects.toThrow();
    const saved = await confirm(request);
    expect(JSON.parse(saved.summary).documento).toMatchObject({ periodo: request.day, neto: '100.00', iva: '16.00' });
    expect(saved.summary).not.toContain('customerId');
    expect((await simulate(db, actor, request, saved.revision)).id).toBe(saved.id);
    await expect(confirm(request)).rejects.toThrow('historial');
    expect(order.fiscalLinks).toHaveLength(1);
});
