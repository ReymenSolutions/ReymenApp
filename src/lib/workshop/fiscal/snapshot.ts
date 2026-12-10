import { Prisma, type WorkshopItemType } from '@prisma/client';
import { z } from 'zod';
import { calculateNetLines } from '../money';
export const defaultsSchema = z.object({ serviceProduct: z.string().regex(/^\d{8}$/).default('78181500'), serviceUnit: z.string().regex(/^[A-Z0-9]{2,3}$/).default('E48'), partProduct: z.string().regex(/^\d{8}$/).nullable().default(null), partUnit: z.string().regex(/^[A-Z0-9]{2,3}$/).default('H87'), objetoImp: z.literal('02').default('02'), iva: z.literal('0.16').default('0.16'), cardPaymentForm: z.enum(['04', '28']).nullable().default(null) });
export type SourceLine = {
    tipo: WorkshopItemType;
    concepto: string;
    cantidad: Prisma.Decimal;
    precioUnitarioNeto: Prisma.Decimal;
    importeNeto: Prisma.Decimal;
    ivaImporte: Prisma.Decimal;
    importeConIva: Prisma.Decimal;
    claveProdServ: string | null;
    claveUnidad: string | null;
    objetoImp: string | null;
    part?: {
        claveProdServ: string | null;
        claveUnidad: string | null;
        objetoImp: string | null;
    } | null;
};
export function fiscalSnapshot(lines: SourceLine[], defaults: unknown) {
    const d = defaultsSchema.parse(defaults);
    const totals = calculateNetLines(lines.map(i => ({ cantidad: i.cantidad.toString(), precioUnitarioNeto: i.precioUnitarioNeto.toFixed(2) })));
    if(lines.some((line,index)=>!line.importeNeto.eq(totals.lines[index].importeNeto)||line.ivaImporte.lt(0)||!line.importeConIva.eq(line.importeNeto.plus(line.ivaImporte)))) throw Error('Los importes por concepto no son consistentes. Revisa la orden antes de facturar.');
    const sourceNet = lines.reduce((s, l) => s.plus(l.importeNeto), new Prisma.Decimal(0));
    const sourceIva = lines.reduce((s, l) => s.plus(l.ivaImporte), new Prisma.Decimal(0));
    const sourceTotal = lines.reduce((s, l) => s.plus(l.importeConIva), new Prisma.Decimal(0));
    if (!totals.subtotalNeto.eq(sourceNet) || !totals.iva.eq(sourceIva) || !totals.total.eq(sourceTotal))
        throw Error('Los impuestos o importes de la orden no coinciden con IVA 16%. Revisa la orden antes de facturar.');
    const items = lines.map(l => {
        const claveProdServ = l.claveProdServ ?? l.part?.claveProdServ ?? (l.tipo === 'REFACCION' ? d.partProduct : d.serviceProduct);
        const claveUnidad = l.claveUnidad ?? l.part?.claveUnidad ?? (l.tipo === 'REFACCION' ? d.partUnit : d.serviceUnit);
        const objetoImp = l.objetoImp ?? l.part?.objetoImp ?? d.objetoImp;
        if (!claveProdServ || !/^\d{8}$/.test(claveProdServ) || !claveUnidad || !/^[A-Z0-9]{2,3}$/.test(claveUnidad) || objetoImp !== '02')
            throw Error('Valida las claves SAT de cada concepto con el contador. Esta fase soporta objeto 02 e IVA 16%.');
        return { concepto: l.concepto, claveProdServ, claveUnidad, objetoImp, cantidad: l.cantidad, valorUnitarioNeto: l.precioUnitarioNeto, importeNeto: l.importeNeto, ivaImporte: l.ivaImporte };
    });
    return { items, subtotalNeto: sourceNet, iva: sourceIva, total: sourceTotal };
}
export function paymentForm(payments: {
    tipo: string;
    metodo: string;
    monto: Prisma.Decimal;
}[], total: Prisma.Decimal, card: string | null) {
    const byMethod = new Map<string, Prisma.Decimal>();
    let paid = new Prisma.Decimal(0);
    for (const p of payments) {
        const amount = p.tipo === 'INGRESO' ? p.monto : p.monto.negated();
        paid = paid.plus(amount);
        byMethod.set(p.metodo, (byMethod.get(p.metodo) ?? new Prisma.Decimal(0)).plus(amount));
    }
    if (!paid.eq(total))
        throw Error('PUE requiere cobro completo confirmado en Caja, descontando devoluciones.');
    const positive = [...byMethod].filter(([, amount]) => amount.gt(0));
    if (!positive.length)
        throw Error('No hay cobro confirmado.');
    // Largest paid amount per SAT payment-form convention; ties require explicit resolution.
    positive.sort((a, b) => b[1].comparedTo(a[1]));
    if (positive.length > 1 && positive[0][1].eq(positive[1][1]))
        throw Error('Cobro mixto con importes iguales: valida la forma de pago fiscal antes de continuar.');
    const method = positive[0][0];
    if (method === 'EFECTIVO')
        return '01';
    if (method === 'TRANSFERENCIA')
        return '03';
    if (method === 'TARJETA' && ['04', '28'].includes(card ?? ''))
        return card!;
    throw Error('Configura si Tarjeta corresponde a crédito (04) o débito (28); Caja no los distingue.');
}
