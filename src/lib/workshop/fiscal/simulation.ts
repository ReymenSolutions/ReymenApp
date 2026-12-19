import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { fiscalSnapshot, paymentForm } from './snapshot';
import { receiverSchema } from './security';
import type { FiscalActor } from './service';

const D = Prisma.Decimal;
const inputSchema = z.object({
    kind: z.enum(['PPD', 'PAGO', 'ANTICIPO', 'APLICACION', 'NOTA']),
    configId: z.string().min(1),
    orders: z.array(z.string().min(1)).min(1).max(100),
    reason: z.string().trim().min(10).max(500).optional(),
    amount: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/).optional(),
    unpriced: z.literal(true).optional(),
    movement: z.string().optional(),
    card: z.enum(['04', '28']).optional(),
    receiver: receiverSchema.optional(),
});
export type SimulationInput = z.input<typeof inputSchema>;
export type SimulationResult = { revision: string; summary: string; id?: string };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const snapshot = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonObject;
const money = (n: Prisma.Decimal) => n.toFixed(2);
export class SimulationError extends Error {}
function requireValid(ok: unknown, message = 'Revisa la orden, el emisor, los cobros y los documentos relacionados.'): asserts ok {
    if (!ok) throw new SimulationError(message);
}

export function installment(total: Prisma.Decimal, amounts: Prisma.Decimal[], paid: Prisma.Decimal) {
    const before = amounts.reduce((balance, amount) => balance.minus(amount), total);
    requireValid(amounts.every(n => n.gt(0)) && paid.gt(0) && paid.lte(before));
    return { parcialidad: amounts.length + 1, saldoAnterior: money(before), pagado: money(paid), insoluto: money(before.minus(paid)) };
}

export async function simulate(db: PrismaClient, actor: FiscalActor, raw: unknown, revision?: string): Promise<SimulationResult> {
    const input = inputSchema.parse(raw);
    const { organizationId, userId } = actor;
    const ids = [...new Set(input.orders)].sort();
    requireValid(ids.length === input.orders.length && ids.length === 1);
    const { kind, configId, card } = input;
    return db.$transaction(async tx => {
        // El mismo bloqueo que PUE y Caja, siempre por ID ascendente.
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "WorkshopWorkOrder"
            WHERE "organizationId" = ${organizationId} AND id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
        requireValid(locked.length === ids.length);
        await tx.$queryRaw`SELECT id FROM "OrganizationFiscalConfig" WHERE "organizationId" = ${organizationId} AND id = ${configId} FOR UPDATE`;
        const config = await tx.organizationFiscalConfig.findFirst({ where: { organizationId, id: configId,
            activo: true, pacEnvironment: 'sandbox', pacProvider: 'FACTURAPI' } });
        requireValid(config);
        if (kind === 'NOTA') {
            await tx.$queryRaw`SELECT id FROM "WorkshopInvoice" WHERE "organizationId" = ${organizationId}
                AND "workOrderId" = ${ids[0]} AND estado = 'TIMBRADA' FOR UPDATE`;
        }
        const orders = await tx.workshopWorkOrder.findMany({ where: { organizationId, id: { in: ids } }, orderBy: { id: 'asc' },
            include: {
                items: { where: { organizationId }, orderBy: { id: 'asc' }, include: { part: { select: { claveProdServ: true, claveUnidad: true, objetoImp: true } } } },
                cashMovements: { where: { organizationId }, orderBy: [{ fecha: 'asc' }, { id: 'asc' }] },
                paymentNotices: { where: { organizationId, reviewedAt: null }, select: { id: true } },
                invoices: { where: { organizationId, estado: { not: 'CANCELADA' } } },
                fiscalLinks: { include: { simulation: true }, orderBy: { simulationId: 'asc' } },
            } });
        requireValid(orders.length === ids.length);
        const order = orders[0];
        const prior = order.fiscalLinks.map(link => link.simulation);
        const existing = prior.find(d => d.revision === revision && d.fiscalConfigId === configId && d.tipo === kind);
        if (existing && (existing.snapshot as Prisma.JsonObject).request === hash(input))
            return { id: existing.id, revision: existing.revision, summary: JSON.stringify(existing.snapshot, null, 2) };
        requireValid(orders.every(o => ['LISTA_PARA_ENTREGA', 'ENTREGADA'].includes(o.estado) &&
            !o.paymentNotices.length && (kind === 'NOTA' || !o.invoices.length) && o.cashMovements.every(m => m.tipo === 'INGRESO' && m.monto.gt(0))));
        const details = orders.map(o => {
            const totals = fiscalSnapshot(o.items, config.defaults);
            const paid = o.cashMovements.reduce((sum, m) => sum.plus(m.monto), new D(0));
            requireValid(totals.total.gt(0) && paid.plus(o.saldo).eq(totals.total) && o.saldo.gte(0));
            return { id: o.id, folio: o.folio, customerId: o.customerId, ...totals };
        });
        const base = details[0];
        let operationKey: string;
        let amount: Prisma.Decimal;
        let document: object;
        if (kind === 'NOTA') {
            const original = order.invoices[0];
            requireValid(order.invoices.length === 1 && original.estado === 'TIMBRADA' && original.uuid &&
                original.fiscalConfigId === configId && original.total.eq(base.total) && input.reason && input.amount &&
                prior.every(d => d.tipo === 'NOTA'), 'Selecciona una factura timbrada del mismo emisor e indica el motivo.');
            const credited = prior.reduce((sum, d) => sum.plus(d.total), new D(0));
            amount = new D(input.amount);
            const accumulated = credited.plus(amount);
            requireValid(amount.gt(0) && accumulated.lte(original.total), 'El importe supera el saldo acreditable de la factura.');
            // Distribución acumulada para que el último ajuste absorba los centavos.
            const tax = (gross: Prisma.Decimal) => original.iva.mul(gross).div(original.total).toDecimalPlaces(2, D.ROUND_HALF_UP);
            const iva = tax(accumulated).minus(tax(credited));
            operationKey = 'NOTA:' + original.id + ':' + prior.length;
            document = { tipo: 'EGRESO', uuidOrigen: original.uuid, receptor: original.receptor, motivo: input.reason,
                neto: money(amount.minus(iva)), iva: money(iva), acumulado: money(accumulated), disponible: money(original.total.minus(accumulated)) };
        } else if (kind === 'ANTICIPO') {
            const movement = order.cashMovements.find(m => m.id === input.movement);
            requireValid(!prior.length && input.unpriced && input.reason && input.receiver && movement,
                'Confirma con el contador que al cobrar faltaba determinar el servicio o precio.');
            operationKey = 'ANTICIPO:' + movement.id;
            amount = movement.monto;
            document = { movimiento: movement.id, fecha: movement.fecha, receptor: input.receiver,
                forma: paymentForm([movement], amount, card ?? null), motivo: input.reason, remanente: money(amount) };
        } else if (kind === 'APLICACION') {
            const advance = prior.find(d => d.tipo === 'ANTICIPO' && d.fiscalConfigId === configId);
            requireValid(advance && input.amount && order.saldo.eq(0));
            const applied = prior.filter(d => d.tipo === 'APLICACION');
            const balance = applied.reduce((remaining, d) => remaining.minus(d.total), advance.total);
            amount = new D(input.amount);
            requireValid(amount.gt(0) && amount.lte(balance) && advance.total.lte(base.total),
                'La aplicación debe ser positiva y no superar el anticipo disponible.');
            operationKey = 'APLICACION:' + advance.id + ':' + applied.length;
            document = { anticipoSimulado: advance.id, orden: base.folio, totalOperacion: money(base.total),
                disponible: money(balance), aplicado: money(amount), remanente: money(balance.minus(amount)),
                importeSinAnticipoAplicado: money(base.total.minus(advance.total).plus(balance).minus(amount)) };
        } else if (kind === 'PPD') {
            requireValid(!prior.length && order.saldo.gt(0) && order.creditoAutorizadoEn && input.receiver,
                'PPD requiere crédito autorizado, saldo pendiente y receptor confirmado.');
            operationKey = 'PPD:' + order.id;
            amount = base.total;
            document = { metodo: 'PPD', forma: '99', receptor: input.receiver, conceptos: base };
        } else {
            const ppd = prior.find(d => d.tipo === 'PPD' && d.fiscalConfigId === configId);
            const receipts = prior.filter(d => d.tipo === 'PAGO');
            const movement = order.cashMovements[receipts.length];
            requireValid(ppd && ppd.total.eq(base.total) && movement && movement.id === input.movement &&
                order.cashMovements.slice(0, receipts.length).every(m => receipts.some(d => d.operationKey === 'PAGO:' + m.id)),
                'Elige el siguiente abono confirmado de la factura PPD en orden cronológico.');
            operationKey = 'PAGO:' + movement.id;
            amount = movement.monto;
            document = { uuidSimulado: ppd.id, movimiento: movement.id, fecha: movement.fecha,
                forma: paymentForm([movement], amount, card ?? null),
                ...installment(ppd.total, receipts.map(d => d.total), amount) };
        }
        const data = { tipo: kind, ambiente: 'SIMULADO', moneda: 'MXN', emisor: { id: config.id, rfc: config.rfc, nombre: config.nombre },
            total: money(amount), documento: document, request: hash(input) };
        const current = hash(data);
        const summary = JSON.stringify(data, null, 2);
        if (revision === undefined) return { revision: current, summary };
        requireValid(current === revision, 'La vista previa cambió. Vuelve a prepararla.');
        const saved = await tx.workshopFiscalSimulation.create({ data: {
            organizationId, fiscalConfigId: configId, tipo: kind, revision, operationKey, total: amount,
            snapshot: snapshot(data), creadoPorId: userId,
        } });
        await tx.workshopFiscalLink.createMany({ data: ids.map(workOrderId => ({ organizationId, workOrderId, simulationId: saved.id })) });
        return { id: saved.id, revision, summary };
    });
}
