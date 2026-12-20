import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { fiscalSnapshot, paymentForm } from './snapshot';
import { localDateString, localParts } from '@/lib/business-day';
import { workshopDateFilter } from '../date-filters';
import { receiverSchema } from './security';
import type { FiscalActor } from './service';

const D = Prisma.Decimal;
const inputSchema = z.object({
    kind: z.enum(['PPD', 'PAGO', 'ANTICIPO', 'APLICACION', 'NOTA', 'GLOBAL']),
    configId: z.string().min(1),
    orders: z.array(z.string().min(1)).max(1),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    reason: z.string().trim().min(10).max(500).optional(),
    amount: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/).optional(),
    unpriced: z.literal(true).optional(),
    movement: z.string().optional(),
    creditForm: z.string().regex(/^\d{2}$/).optional(),
    card: z.enum(['04', '28']).optional(),
    receiver: receiverSchema.optional(),
});
export type SimulationInput = z.input<typeof inputSchema>;
export type SimulationResult = { revision: string; summary: string; id?: string };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const snapshot = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonObject;
const money = (n: Prisma.Decimal) => n.toFixed(2);
export class SimulationError extends Error {
    constructor(message: string, readonly issues: { folio: string; reason: string }[] = []) { super(message); }
}

export function paymentTax(total: Prisma.Decimal, iva: Prisma.Decimal, before: Prisma.Decimal, paid: Prisma.Decimal) {
    requireValid(total.gt(0) && iva.gte(0) && iva.lte(total) && before.gte(0) && paid.gt(0) && before.plus(paid).lte(total));
    const accumulated = (gross: Prisma.Decimal) => iva.mul(gross).div(total).toDecimalPlaces(2, D.ROUND_HALF_UP);
    const tax = accumulated(before.plus(paid)).minus(accumulated(before));
    return { baseDR: money(paid.minus(tax)), ivaDR: money(tax), objetoImpDR: '02', tasa: '0.160000' };
}

export function paymentDeadline(date: Date, zone: string) {
    const { year, month } = localParts(date, zone);
    return new Date(Date.UTC(year, month, 5)).toISOString().slice(0, 10);
}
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

    const { kind, configId, card } = input;
    return db.$transaction(async tx => {
        let ids = input.orders;
        let range: ReturnType<typeof workshopDateFilter> | undefined;
        const { timezone } = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } });
        if (kind === 'GLOBAL') {
            requireValid(input.day && !ids.length);
            range = workshopDateFilter(input.day, input.day, timezone);
            requireValid(range.gte && range.lt && range.lt <= new Date(), 'Selecciona un día cerrado del taller.');
            const key = 'GLOBAL:' + input.day;
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId + ':' + key}))`;
            const previous = await tx.workshopFiscalSimulation.findUnique({
                where: { organizationId_operationKey: { organizationId, operationKey: key } },
            });
            if (previous) {
                requireValid(previous.revision === revision && (previous.snapshot as Prisma.JsonObject).request === hash(input),
                    'El día ya tiene una factura global simulada. Revisa el historial.');
                return { revision: previous.revision, id: previous.id, summary: JSON.stringify(previous.snapshot, null, 2) };
            }
            const candidates = await tx.workshopWorkOrder.findMany({
                where: { organizationId, estado: 'ENTREGADA', entregadaEn: range },
                select: { id: true }, orderBy: { id: 'asc' },
            });
            requireValid(candidates.length, 'Se requieren de 1 a 100 órdenes elegibles en el día.');
            ids = candidates.map(c => c.id);
        } else requireValid(ids.length === 1);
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
        const loaded = await tx.workshopWorkOrder.findMany({ where: { organizationId, id: { in: ids } }, orderBy: { id: 'asc' },
            include: {
                items: { where: { organizationId }, orderBy: { id: 'asc' }, include: { part: { select: { claveProdServ: true, claveUnidad: true, objetoImp: true } } } },
                cashMovements: { where: { organizationId }, orderBy: [{ fecha: 'asc' }, { id: 'asc' }] },
                paymentNotices: { where: { organizationId, reviewedAt: null }, select: { id: true } },
                invoices: { where: { organizationId, ...(kind === 'GLOBAL' ? {} : { estado: { not: 'CANCELADA' } }) },
                    select: { id: true, estado: true, uuid: true, fiscalConfigId: true, total: true, iva: true, receptor: true } },
                fiscalLinks: { include: { simulation: true }, orderBy: { simulationId: 'asc' } },
            } });
        requireValid(loaded.length === ids.length);
        const excluded: { folio: string; reason: string }[] = [];
        const issues: typeof excluded = [];
        const orders = loaded.filter(o => {
            if (kind !== 'GLOBAL') return true;
            const reason = o.facturaSolicitada ? 'Solicitud individual' :
                o.invoices.some(i => i.estado !== 'CANCELADA') ? 'Factura individual existente' :
                o.invoices.length ? 'Factura cancelada, revisar con contador' :
                o.fiscalLinks.some(l => !l.simulation.voidedAt) ? 'Otra simulación activa' :
                o.creditoAutorizadoEn ? 'Crédito, revisar con contador' :
                !o.saldo.eq(0) ? 'Saldo pendiente' :
                o.paymentNotices.length ? 'Aviso de cobro pendiente' :
                o.cashMovements.some(m => m.tipo !== 'INGRESO') ? 'Devolución registrada' : null;
            if (reason) excluded.push({ folio: o.folio, reason });
            return !reason;
        });
        if (!orders.length || orders.length > 100)
            throw new SimulationError('Se requieren de 1 a 100 órdenes elegibles en el día.', excluded);
        ids = orders.map(o => o.id);
        const order = orders[0];
        const prior = order.fiscalLinks.map(link => link.simulation).filter(d => !d.voidedAt);
        const existing = prior.find(d => d.revision === revision && d.fiscalConfigId === configId && d.tipo === kind);
        if (existing && (existing.snapshot as Prisma.JsonObject).request === hash(input))
            return { id: existing.id, revision: existing.revision, summary: JSON.stringify(existing.snapshot, null, 2) };
        requireValid(orders.every(o => ['LISTA_PARA_ENTREGA', 'ENTREGADA'].includes(o.estado) &&
            !o.paymentNotices.length && (kind === 'NOTA' || !o.invoices.length) && o.cashMovements.every(m => m.tipo === 'INGRESO')));
        const details = orders.flatMap(o => {
            try {
                requireValid(o.cashMovements.every(m => m.monto.gt(0)), 'Revisa los cobros con importe cero o negativo.');
                const totals = fiscalSnapshot(o.items, config.defaults);
                const paid = o.cashMovements.reduce((sum, m) => sum.plus(m.monto), new D(0));
                requireValid(totals.total.gt(0) && paid.plus(o.saldo).eq(totals.total) && o.saldo.gte(0),
                    'El total no cuadra con Caja y el saldo.');
                return [{ id: o.id, folio: o.folio, customerId: o.customerId, ...totals }];
            } catch (error) {
                if (kind !== 'GLOBAL') throw error;
                const reason = error instanceof SimulationError ? error.message : error instanceof Error && /^(Valida las claves SAT|Los impuestos|Los importes|El total no cuadra|La cotización necesita)/.test(error.message)
                    ? error.message : 'Revisa los importes y las claves SAT.';
                issues.push({ folio: o.folio, reason });
                return [];
            }
        });
        if (issues.length) throw new SimulationError('Corrige las órdenes antes de confirmar la global.', [...issues, ...excluded]);
        const base = details[0];
        let operationKey: string;
        let amount: Prisma.Decimal;
        let document: object;
        if (kind === 'GLOBAL') {
            requireValid(orders.every(o => o.estado === 'ENTREGADA' && o.saldo.eq(0) && !o.facturaSolicitada &&
                !o.creditoAutorizadoEn && o.fiscalLinks.every(link => link.simulation.voidedAt) && o.entregadaEn && range?.gte && range.lt &&
                o.entregadaEn >= range.gte && o.entregadaEn < range.lt));
            operationKey = 'GLOBAL:' + input.day;
            amount = details.reduce((sum, d) => sum.plus(d.total), new D(0));
            const movements = orders.flatMap(o => o.cashMovements);
            const cards = movements.filter(m => m.metodo === 'TARJETA');
            if (cards.length > 1 || (cards.length && !card)) {
                const reason = cards.length > 1 ? 'Hay varias tarjetas sin clasificar. Revisar con contador antes de agrupar.'
                    : 'Elige si Tarjeta corresponde a crédito (04) o débito (28); Caja no los distingue.';
                const affected = orders.filter(o => o.cashMovements.some(m => m.metodo === 'TARJETA'));
                throw new SimulationError(reason, [...affected.map(o => ({ folio: o.folio, reason: 'Cobro con tarjeta' })), ...excluded]);
            }
            let forma: string;
            try {
                forma = paymentForm(movements, amount, card ?? null);
            } catch {
                throw new SimulationError('Revisa la forma de pago predominante del corte.',
                    [...orders.map(o => ({ folio: o.folio, reason: 'Cobro incluido en el corte' })), ...excluded]);
            }
            requireValid(range?.lt && input.day && /^\d{5}$/.test(config.cpFiscal));
            const deadline = new Date(range.lt.getTime() + 86400000);
            document = { periodo: input.day, periodicidad: '01', mes: input.day.slice(5, 7), anio: input.day.slice(0, 4),
                receptor: { rfc: 'XAXX010101000', nombre: 'PUBLICO EN GENERAL', cpFiscal: config.cpFiscal, regimenFiscal: '616', usoCfdiDefault: 'S01' },
                limiteGlobal: deadline.toISOString(), fueraDePlazo: new Date() > deadline, excluidas: excluded,
                forma,
                tarjeta: movements.some(m => m.metodo === 'TARJETA') ? card : null,
                neto: money(details.reduce((sum, d) => sum.plus(d.subtotalNeto), new D(0))),
                iva: money(details.reduce((sum, d) => sum.plus(d.iva), new D(0))),
                operaciones: details.map(({ folio, subtotalNeto, iva, total }) => ({ folio, claveProdServ: '01010101', claveUnidad: 'ACT', cantidad: 1, concepto: 'Venta', subtotalNeto, iva, total })) };
        } else if (kind === 'NOTA') {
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
            document = { tipo: 'EGRESO', metodo: 'PUE', relacion: '01', forma: input.creditForm ?? 'REVISAR', uuidOrigen: original.uuid, receptor: original.receptor, motivo: input.reason,
                neto: money(amount.minus(iva)), iva: money(iva), acumulado: money(accumulated), disponible: money(original.total.minus(accumulated)) };
        } else if (kind === 'ANTICIPO') {
            const movement = order.cashMovements.find(m => m.id === input.movement);
            requireValid(!prior.length && input.unpriced && input.reason && input.receiver && movement,
                'Confirma con el contador que al cobrar faltaba determinar el servicio o precio.');
            operationKey = 'ANTICIPO:' + movement.id;
            amount = movement.monto;
            document = { claveProdServ: '84111506', claveUnidad: 'ACT', movimiento: movement.id, fecha: movement.fecha, receptor: input.receiver,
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
            document = { relacion: '07', forma: '30', anticipoSimulado: advance.id, orden: base.folio, totalOperacion: money(base.total),
                disponible: money(balance), aplicado: money(amount), remanente: money(balance.minus(amount)),
                importeSinAnticipoAplicado: money(base.total.minus(advance.total).plus(balance).minus(amount)) };
        } else if (kind === 'PPD') {
            requireValid(!prior.length && order.saldo.gt(0) && order.creditoAutorizadoEn && input.receiver,
                'PPD requiere crédito autorizado, saldo pendiente y receptor confirmado.');
            requireValid(input.receiver.rfc !== 'XAXX010101000', 'El público en general no admite PPD individual. Revisar con contador.');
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
            const frozen = (ppd.snapshot as Prisma.JsonObject).documento as Prisma.JsonObject;
            requireValid((frozen.receptor as Prisma.JsonObject).rfc !== 'XAXX010101000', 'El público en general no admite PPD individual. Revisar con contador.');
            const original = frozen.conceptos as Prisma.JsonObject;
            const before = receipts.reduce((sum, d) => sum.plus(d.total), new D(0));
            const deadline = paymentDeadline(movement.fecha, timezone);
            document = { ...paymentTax(ppd.total, new D(String(original.iva)), before, amount),
                limitePago: deadline, fueraDePlazo: localDateString(new Date(), timezone) > deadline,
                cobroPrevio: movement.fecha < ppd.createdAt, uuidSimulado: ppd.id, movimiento: movement.id, fecha: movement.fecha,
                forma: paymentForm([movement], amount, card ?? null),
                ...installment(ppd.total, receipts.map(d => d.total), amount) };
        }
        const data = { tipo: kind, ambiente: 'SIMULADO', timezone, moneda: 'MXN', emisor: { id: config.id, rfc: config.rfc, nombre: config.nombre },
            total: money(amount), documento: document, request: hash(input) };
        // Una vista previa anterior a una anulación no puede recrear el documento.
        const archived = orders.flatMap(o => o.fiscalLinks.filter(l => l.simulation.voidedAt).map(l => l.simulation.id));
        const current = hash({ data, archived });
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

export async function voidSimulation(db: PrismaClient, actor: FiscalActor, id: string, rawReason: string) {
    const reason = z.string().trim().min(10).max(500).parse(rawReason);
    const { organizationId } = actor;
    return db.$transaction(async tx => {
        const row = await tx.workshopFiscalSimulation.findFirst({ where: { organizationId, id },
            include: { links: { select: { workOrderId: true } } } });
        requireValid(row && row.links.length);
        if (row.voidedAt) return;
        if (row.tipo === 'GLOBAL')
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId + ':' + row.operationKey}))`;
        const ids = row.links.map(l => l.workOrderId);
        await tx.$queryRaw`SELECT id FROM "WorkshopWorkOrder" WHERE "organizationId" = ${organizationId}
            AND id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
        const active = await tx.workshopFiscalSimulation.findMany({ where: {
            organizationId, voidedAt: null, links: { some: { workOrderId: { in: ids } } },
        } });
        if (!active.some(d => d.id === id)) return;
        const sequence = (d: typeof active[number]) => d.tipo === 'PAGO'
            ? Number((d.snapshot as { documento: { parcialidad: number } }).documento.parcialidad)
            : Number(d.operationKey.split(':').at(-1));
        const dependent = active.some(d => (row.tipo === 'PPD' && d.tipo === 'PAGO') ||
            (row.tipo === 'ANTICIPO' && d.tipo === 'APLICACION') ||
            (['PAGO', 'NOTA', 'APLICACION'].includes(row.tipo) && d.tipo === row.tipo && sequence(d) > sequence(row)));
        requireValid(!dependent, 'Anula primero las simulaciones dependientes, empezando por la última.');
        await tx.workshopFiscalSimulation.updateMany({ where: { organizationId, id, voidedAt: null }, data: {
            voidedAt: new Date(), voidedById: actor.userId, voidReason: reason,
            operationKey: row.operationKey + ':VOID:' + id,
        } });
    });
}
