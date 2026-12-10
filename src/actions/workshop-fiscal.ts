'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { fiscalAccess } from '@/lib/workshop/fiscal/access';
import { receiverSchema, seal, validateCsd } from '@/lib/workshop/fiscal/security';
import { defaultsSchema } from '@/lib/workshop/fiscal/snapshot';
import { fiscalProvider } from '@/lib/workshop/fiscal/binding';
import { prepareInvoice, stampInvoice, cancelInvoice } from '@/lib/workshop/fiscal/service';
import { revalidatePath } from 'next/cache';
const configSchema = receiverSchema.omit({ usoCfdiDefault: true }).extend({ serie: z.string().regex(/^[A-Z0-9-]{1,25}$/), folioSiguiente: z.coerce.number().int().min(1).max(2147483646), providerOrganizationId: z.string().regex(/^[a-zA-Z0-9_-]{5,100}$/), credentialEnvRef: z.string().regex(/^FACTURAPI_TEST_KEY_[A-Z0-9_]+$/), defaults: defaultsSchema, activo: z.boolean() });
async function internal_saveFiscalConfig(input: unknown) {
    const actor = await fiscalAccess(), d = configSchema.parse(input);
    await prisma.$transaction(async (tx) => {
        await tx.$queryRaw `SELECT id FROM "Organization" WHERE id=${actor.organizationId} FOR UPDATE`;
        const prior = await tx.organizationFiscalConfig.findUnique({ where: { organizationId_rfc: { organizationId: actor.organizationId, rfc: d.rfc } } });
        if (prior && await tx.workshopInvoice.count({ where: { organizationId: actor.organizationId, fiscalConfigId: prior.id } })) {
            if (prior.serie !== d.serie || prior.folioSiguiente !== d.folioSiguiente || prior.providerOrganizationId !== d.providerOrganizationId || prior.credentialEnvRef !== d.credentialEnvRef)
                throw Error('Emisor con facturas: no cambies serie, folio ni identidad PAC desde esta configuración.');
        }
        await tx.organizationFiscalConfig.upsert({ where: { organizationId_rfc: { organizationId: actor.organizationId, rfc: d.rfc } }, create: { organizationId: actor.organizationId, ...d }, update: d });
        await tx.auditLog.create({ data: { organizationId: actor.organizationId, userId: actor.userId, action: 'workshop.fiscal.config', resource: 'OrganizationFiscalConfig', metadata: { rfc: d.rfc, environment: 'sandbox' } } });
    });
    revalidatePath('/portal/workshop');
}
async function internal_uploadFiscalCsd(configId: string, form: FormData) {
    const actor = await fiscalAccess();
    const config = await prisma.organizationFiscalConfig.findFirst({ where: { id: configId, organizationId: actor.organizationId, pacEnvironment: 'sandbox' } });
    if (!config)
        throw Error('Emisor no disponible.');
    const cer = form.get('cer'), key = form.get('key'), password = form.get('password');
    if (!(cer instanceof File) || !(key instanceof File) || typeof password !== 'string' || cer.size > 32768 || key.size > 32768)
        throw Error('Revisa los archivos CSD de prueba.');
    const cb = Buffer.from(await cer.arrayBuffer()), kb = Buffer.from(await key.arrayBuffer()), pb = Buffer.from(password);
    try {
        const valid = validateCsd(cb, kb, password, config.rfc);
        const context = actor.organizationId + ':' + config.rfc;
        await prisma.organizationFiscalConfig.update({ where: { organizationId_id: { organizationId: actor.organizationId, id: config.id } }, data: { csdCerEncrypted: seal(cb, context + ':cer'), csdKeyEncrypted: seal(kb, context + ':key'), csdPasswordEncrypted: seal(pb, context + ':password'), csdSerial: valid.serial, csdExpiresAt: valid.expiresAt } });
        await prisma.auditLog.create({ data: { organizationId: actor.organizationId, userId: actor.userId, action: 'workshop.fiscal.csd', resource: 'OrganizationFiscalConfig', resourceId: config.id, metadata: { expiresAt: valid.expiresAt.toISOString() } } });
    }
    finally {
        cb.fill(0);
        kb.fill(0);
        pb.fill(0);
    }
    revalidatePath('/portal/workshop');
}
async function internal_prepareFiscalInvoice(orderId: string, configId: string, receiver: unknown) { const actor = await fiscalAccess(); const id = await prepareInvoice(prisma, actor, orderId, configId, receiverSchema.parse(receiver)); revalidatePath('/portal/workshop/invoices'); return id; }
async function ownedInvoice(id: string) {
    const actor = await fiscalAccess();
    const row = await prisma.workshopInvoice.findFirst({ where: { id, organizationId: actor.organizationId }, include: { fiscalConfig: true } });
    if (!row || row.fiscalConfig.pacEnvironment !== 'sandbox' || row.fiscalConfig.pacProvider !== 'FACTURAPI')
        throw Error('Factura no disponible.');
    return { actor, row };
}
async function internal_stampFiscalInvoice(id: string, confirmation: boolean, revision: number) {
    if (confirmation !== true)
        throw Error('Confirma la vista previa.');
    const { actor, row } = await ownedInvoice(id);
    if (!row.fiscalConfig.activo)
        throw Error('Emisor desactivado.');
    await stampInvoice(prisma, actor, id, fiscalProvider(row.fiscalConfig), z.number().int().min(1).parse(revision));
    revalidatePath('/portal/workshop');
}
async function internal_cancelFiscalInvoice(id: string, motive: string, substitution?: string) {
    const { actor, row } = await ownedInvoice(id);
    await cancelInvoice(prisma, actor, id, motive, substitution || undefined, fiscalProvider(row.fiscalConfig));
    revalidatePath('/portal/workshop');
}
async function internal_emailFiscalInvoice(id: string, email: string) {
    const to = z.string().email().max(254).parse(email), { actor, row } = await ownedInvoice(id);
    if (!row.providerId || !['TIMBRADA', 'CANCELADA', 'CANCELACION_PENDIENTE'].includes(row.estado))
        throw Error('Factura no emitida.');
    try {
        await fiscalProvider(row.fiscalConfig).email(row.providerId, to);
        await prisma.workshopInvoiceEvent.create({ data: { organizationId: actor.organizationId, invoiceId: id, tipo: 'REENVIO', detalle: { channel: 'email', status: 'accepted_by_provider' }, creadoPorId: actor.userId } });
    }
    catch (error) {
        await prisma.workshopInvoiceEvent.create({ data: { organizationId: actor.organizationId, invoiceId: id, tipo: 'ERROR', detalle: { operation: 'email', code: 'pac_email_failed' }, creadoPorId: actor.userId } });
        throw error;
    }
}
async function internal_shareFiscalInvoice(id: string) {
    const { actor, row } = await ownedInvoice(id);
    if (!row.uuid || !row.xmlBytes || !row.pdfBytes)
        throw Error('Factura sin documentos disponibles.');
    const { signFiscalFile } = await import('@/lib/workshop/fiscal/share');
    const { getAppUrl } = await import('@/lib/app-url');
    const origin = new URL(getAppUrl());
    if (process.env.NODE_ENV === 'production' && origin.protocol !== 'https:')
        throw Error('Configura la URL HTTPS de Reymen antes de compartir.');
    const links = Object.fromEntries((['xml', 'pdf'] as const).map(format => [format, getAppUrl() + `/api/workshop/invoices/${encodeURIComponent(id)}/${format}?token=` + signFiscalFile({ organizationId: actor.organizationId, invoiceId: id, format })]));
    await prisma.workshopInvoiceEvent.create({ data: { organizationId: actor.organizationId, invoiceId: id, tipo: 'REENVIO', detalle: { channel: 'whatsapp', status: 'temporary_links_prepared' }, creadoPorId: actor.userId } });
    return links;
}
async function internal_saveFiscalClassification(type: 'part' | 'order', id: string, input: unknown) {
    const actor = await fiscalAccess(), d = z.object({ claveProdServ: z.string().regex(/^\d{8}$/), claveUnidad: z.string().regex(/^[A-Z0-9]{2,3}$/), objetoImp: z.literal('02') }).parse(input);
    await prisma.$transaction(async (tx) => {
        if (type === 'part') {
            const result = await tx.workshopPart.updateMany({ where: { id, organizationId: actor.organizationId }, data: d });
            if (!result.count)
                throw Error('Refacción no disponible.');
        }
        else if (type === 'order') {
            const line = await tx.workshopOrderItem.findFirst({ where: { id, organizationId: actor.organizationId }, select: { workOrderId: true } });
            if (!line)
                throw Error('Concepto no disponible.');
            await tx.$queryRaw `SELECT id FROM "WorkshopWorkOrder" WHERE id=${line.workOrderId} AND "organizationId"=${actor.organizationId} FOR UPDATE`;
            if (await tx.workshopInvoice.count({ where: { organizationId: actor.organizationId, workOrderId: line.workOrderId, estado: { not: 'ERROR' } } }))
                throw Error('Ya existe una vista previa o factura: no cambies su clasificación.');
            await tx.workshopOrderItem.updateMany({ where: { id, organizationId: actor.organizationId }, data: d });
        }
        else
            throw Error('Tipo no válido.');
        await tx.auditLog.create({ data: { organizationId: actor.organizationId, userId: actor.userId, action: 'workshop.fiscal.classification', resource: type, resourceId: id, metadata: d } });
    });
    revalidatePath('/portal/workshop');
}
// Return curated action errors so production Next.js does not replace correctable errors with a digest.
async function fiscalResult<T>(fn: () => Promise<T>): Promise<{
    ok: true;
    value: T;
} | {
    ok: false;
    error: string;
}> {
    try {
        return { ok: true, value: await fn() };
    }
    catch (error) {
        if (error instanceof z.ZodError)
            return { ok: false, error: 'Revisa los campos fiscales y sus formatos.' };
        if (error instanceof Error && ['Error', 'UserError', 'FiscalProviderError'].includes(error.name))
            return { ok: false, error: error.message };
        return { ok: false, error: 'No se completó la operación fiscal. Conserva tu captura y vuelve a consultar su estado.' };
    }
}
export async function saveFiscalConfig(...args: Parameters<typeof internal_saveFiscalConfig>) { return fiscalResult(() => internal_saveFiscalConfig(...args)); }
export async function uploadFiscalCsd(...args: Parameters<typeof internal_uploadFiscalCsd>) { return fiscalResult(() => internal_uploadFiscalCsd(...args)); }
export async function prepareFiscalInvoice(...args: Parameters<typeof internal_prepareFiscalInvoice>) { return fiscalResult(() => internal_prepareFiscalInvoice(...args)); }
export async function stampFiscalInvoice(...args: Parameters<typeof internal_stampFiscalInvoice>) { return fiscalResult(() => internal_stampFiscalInvoice(...args)); }
export async function cancelFiscalInvoice(...args: Parameters<typeof internal_cancelFiscalInvoice>) { return fiscalResult(() => internal_cancelFiscalInvoice(...args)); }
export async function emailFiscalInvoice(...args: Parameters<typeof internal_emailFiscalInvoice>) { return fiscalResult(() => internal_emailFiscalInvoice(...args)); }
export async function shareFiscalInvoice(...args: Parameters<typeof internal_shareFiscalInvoice>) { return fiscalResult(() => internal_shareFiscalInvoice(...args)); }
export async function saveFiscalClassification(...args: Parameters<typeof internal_saveFiscalClassification>) { return fiscalResult(() => internal_saveFiscalClassification(...args)); }
