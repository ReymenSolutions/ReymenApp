/** Synthetic fixtures, only on an explicitly named disposable local database. Never runs as an app seed. */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { prepareInvoice } from '../../src/lib/workshop/fiscal/service';
export const FISCAL_BROWSER_ORG = 'cfiscalbrowser000000000001';
export const FISCAL_BROWSER_PASSWORD = 'synthetic-e2e-password';
export function assertFiscalDisposable() {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (process.env.FISCAL_E2E_DISPOSABLE !== 'true' || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/fiscal_browser_test')
        throw Error('Fiscal browser fixtures require an explicit local disposable fiscal_browser_test database.');
}
export async function seedFiscalBrowser() {
    assertFiscalDisposable();
    const db = new PrismaClient();
    try {
        await db.organization.create({ data: { id: FISCAL_BROWSER_ORG, name: 'Wolf · PRUEBA SINTÉTICA', slug: 'taller-wolf', n8nWebhookSecret: randomBytes(32).toString('hex') } });
        await db.organizationModule.createMany({ data: [{ organizationId: FISCAL_BROWSER_ORG, module: 'WORKSHOP' }, { organizationId: FISCAL_BROWSER_ORG, module: 'CRM' }] });
        const hash = await bcrypt.hash(FISCAL_BROWSER_PASSWORD, 10);
        for (const [email, role, theme] of [['owner-light@fiscal.invalid', 'OWNER', 'light'], ['owner-dark@fiscal.invalid', 'OWNER', 'dark'], ['mechanic@fiscal.invalid', 'AGENT', 'light']] as const)
            await db.user.create({ data: { email, name: 'Usuario sintético', passwordHash: hash, role, theme, organizationId: FISCAL_BROWSER_ORG } });
        const owner = await db.user.findUniqueOrThrow({ where: { email: 'owner-light@fiscal.invalid' } });
        const config = await db.organizationFiscalConfig.create({ data: { id: 'cfiscalbrowserconfig00001', organizationId: FISCAL_BROWSER_ORG, rfc: 'EKU9003173C9', nombre: 'EMISOR SINTÉTICO SANDBOX', regimenFiscal: '601', cpFiscal: '64000', serie: 'TEST', providerOrganizationId: 'synthetic-org', credentialEnvRef: 'FACTURAPI_TEST_KEY_SYNTHETIC', defaults: {}, activo: true } });
        const customer = await db.customer.create({ data: { organizationId: FISCAL_BROWSER_ORG, phone: '+528100000000', phoneKey: '8100000000', name: 'CLIENTE SINTÉTICO' } });
        const vehicle = await db.workshopVehicle.create({ data: { organizationId: FISCAL_BROWSER_ORG, customerId: customer.id, marca: 'Auto', modelo: 'de prueba', placas: 'TEST000', anio: 2020, kilometrajeActual: 100 } });
        const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
        pdf.addPage().drawText('SANDBOX SYNTHETIC DOCUMENT - NO FISCAL VALIDITY', { x: 30, y: 700, size: 12, font });
        const pdfBytes = await pdf.save();
        const receiver = { rfc: 'AAA010101AAA', nombre: 'RECEPTOR SINTÉTICO', regimenFiscal: '601', cpFiscal: '64000', usoCfdiDefault: 'G03' };
        const ids: Record<string, string> = {};
        for (const kind of ['issued', 'pending', 'draft', 'unpaid']) {
            const quote = await db.workshopQuote.create({ data: { organizationId: FISCAL_BROWSER_ORG, customerId: customer.id, vehicleId: vehicle.id, servicioTitulo: 'Servicio sintético', estado: 'CONVERTIDA', subtotalNeto: '3793.10', iva: '606.90', total: '4400' } });
            const order = await db.workshopWorkOrder.create({ data: { id: 'cfiscalbrowserorder' + kind, organizationId: FISCAL_BROWSER_ORG, quoteId: quote.id, customerId: customer.id, vehicleId: vehicle.id, folio: 'TEST-' + kind, kilometrajeIngreso: 100, estado: 'LISTA_PARA_ENTREGA', saldo: kind === 'unpaid' ? 4400 : 0, anticipo: kind === 'unpaid' ? 0 : 4400, items: { create: { organizationId: FISCAL_BROWSER_ORG, tipo: 'SERVICIO', concepto: 'Servicio sintético de prueba, sin validez fiscal', cantidad: 1, unidad: 'serv', precioUnitarioNeto: '3793.10', importeNeto: '3793.10', ivaImporte: '606.90', importeConIva: '4400' } } } });
            ids[kind + 'Order'] = order.id;
            if (kind === 'unpaid')
                continue;
            await db.workshopCashMovement.create({ data: { organizationId: FISCAL_BROWSER_ORG, workOrderId: order.id, tipo: 'INGRESO', concepto: 'Pago sintético', metodo: 'EFECTIVO', monto: 4400 } });
            const id = await prepareInvoice(db, { organizationId: FISCAL_BROWSER_ORG, userId: owner.id }, order.id, config.id, receiver);
            ids[kind] = id;
            if (kind !== 'draft') {
                const uuid = kind === 'issued' ? '11111111-1111-4111-8111-111111111111' : '22222222-2222-4222-8222-222222222222';
                await db.workshopInvoice.update({ where: { id }, data: { estado: kind === 'issued' ? 'TIMBRADA' : 'CANCELACION_PENDIENTE', providerId: 'synthetic-' + kind, uuid, pdfBytes: new Uint8Array(pdfBytes), xmlBytes: new TextEncoder().encode(`<synthetic-document UUID="${uuid}">SIN VALIDEZ FISCAL</synthetic-document>`), timbradaEn: new Date(), ...(kind === 'pending' ? { cancelMotivo: '01', sustituyeUuid: '33333333-3333-4333-8333-333333333333' } : {}) } });
            }
        }
        const foreign = await db.organization.create({ data: { name: 'Otro cliente sintético', slug: 'fiscal-browser-foreign', n8nWebhookSecret: randomBytes(32).toString('hex') } });
        await db.organizationModule.create({ data: { organizationId: foreign.id, module: 'WORKSHOP' } });
        await db.user.create({ data: { email: 'foreign@fiscal.invalid', name: 'Owner ajeno', passwordHash: hash, role: 'OWNER', organizationId: foreign.id } });
        return ids;
    }
    finally {
        await db.$disconnect();
    }
}
