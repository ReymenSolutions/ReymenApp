// @vitest-environment node
import { expect, it, vi, afterEach } from 'vitest';
import { Prisma } from '@prisma/client';
import { prepareFiscalInvoice, stampFiscalInvoice, cancelFiscalInvoice } from '@/actions/workshop-fiscal';
import { GET } from '@/app/api/workshop/invoices/[id]/[format]/route';

const mock = vi.hoisted(() => ({ db: {}, auth: vi.fn(), provider: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: mock.db }));
vi.mock('@/lib/auth', () => ({ auth: mock.auth }));
vi.mock('@/lib/modules', () => ({ assertModuleEnabled: vi.fn() }));
vi.mock('@/lib/workshop/fiscal/binding', () => ({ fiscalProvider: mock.provider }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it.each([[false, undefined], [true, undefined], [false, '04'], [false, '28']] as const)('flujo fiscal por acciones y descargas con respuesta perdida = %s, tarjeta %s', async (lost, card) => {
    vi.stubEnv('WORKSHOP_FISCAL_SANDBOX_ENABLED', 'true');
    vi.stubEnv('WORKSHOP_FISCAL_WOLF_ORG_ID', 'wolf');
    const login = (role = 'OWNER', organizationId = 'wolf') => mock.auth.mockResolvedValue({ user: { id: 'owner', role, organizationId } });
    login();
    const receiver = { rfc: 'AAA010101AAA', nombre: 'CLIENTE DE PRUEBA', regimenFiscal: '601', cpFiscal: '64000', usoCfdiDefault: 'G03' };
    const config = { ...receiver, id: 'issuer', activo: true, pacEnvironment: 'sandbox', pacProvider: 'FACTURAPI', defaults: {}, serie: 'T', folioSiguiente: 1 };
    const D = Prisma.Decimal;
    const order = { id: 'order', estado: 'LISTA_PARA_ENTREGA', saldo: new D(0), customerId: 'customer',
        items: [{ tipo: 'SERVICIO', concepto: 'Servicio', cantidad: new D(1), precioUnitarioNeto: new D(100),
            importeNeto: new D(100), ivaImporte: new D(16), importeConIva: new D(116) }],
        cashMovements: [{ tipo: 'INGRESO', metodo: card ? 'TARJETA' : 'EFECTIVO', monto: new D(116) }] };
    const row: Record<string, unknown> = { revision: 1, fiscalConfig: config, leaseUntil: null };
    const events = vi.fn();
    // Doble transaccional en memoria. La contención real se prueba en fiscal.integration.
    let queue = Promise.resolve<unknown>(null);
    Object.assign(mock.db, {
        $transaction: (run: (tx: object) => Promise<unknown>) => queue = queue.catch(() => null).then(() => run(mock.db)),
        $queryRaw: vi.fn(), user: { findFirst: () => ({ id: 'owner' }) }, organization: { findFirst: () => ({ id: 'wolf' }) },
        workshopWorkOrder: { findFirst: () => order }, workshopPaymentNotice: { count: () => 0 },
        organizationFiscalConfig: { findFirst: () => config, update: vi.fn() },
        workshopFiscalLink: { findFirst: () => { throw Error("Una simulación no condiciona el PUE"); } },
        workshopInvoice: {
            findFirst: ({ where }: { where: { organizationId: string; id?: string } }) =>
                row.id && where.organizationId === row.organizationId && (!where.id || where.id === row.id) ? { ...row } : null,
            findFirstOrThrow: () => ({ ...row }),
            create: ({ data }: { data: object }) => Object.assign(row, data),
            updateMany: ({ where, data }: { where: { OR?: object[] }; data: { estado?: string } }) => {
                if (where.OR && data.estado === 'ENVIANDO' && row.estado !== 'BORRADOR' &&
                    !(row.estado === 'INCIERTA' && Number(row.leaseUntil) <= Date.now())) return { count: 0 };
                Object.assign(row, data);
                return { count: 1 };
            },
        },
        workshopInvoiceItem: { createMany: ({ data }: { data: object[] }) => { row.items = data; } },
        customerFiscalData: { updateMany: vi.fn(), upsert: vi.fn() }, workshopInvoiceEvent: { create: events },
    });
    const doc = { id: 'pac', uuid: crypto.randomUUID(), status: 'valid', cancellationStatus: 'none', total: '116', livemode: false };
    let issued = false;
    const pac = {
        find: vi.fn(async () => issued ? doc : null), get: vi.fn(async () => doc),
        issue: vi.fn(async () => { issued = true; if (lost) throw Error('timeout'); return doc; }),
        download: vi.fn(async (_id: string, format: string) => Buffer.from(format === 'pdf' ? '%PDF-simulado' : '<xml UUID="' + doc.uuid + '"/>')),
        cancel: vi.fn(async () => ({ ...doc, status: 'canceled', cancellationStatus: 'accepted' })),
    };
    mock.provider.mockReturnValue(pac);
    if (card) expect((await prepareFiscalInvoice('order', config.id, receiver)).ok).toBe(false);
    const preview = await prepareFiscalInvoice('order', config.id, receiver, card);
    expect(row.emisor).toMatchObject({ predeterminados: [{ concepto: 'Servicio', claveProdServ: '78181500', claveUnidad: 'E48' }] });
    expect(row.payload).not.toHaveProperty('predeterminados');
    expect(row.formaPago).toBe(card ?? '01');
    expect(order.cashMovements[0].metodo).toBe(card ? 'TARJETA' : 'EFECTIVO');
    expect(preview.ok).toBe(true);
    if (!preview.ok) throw Error(preview.error);
    const id = preview.value;
    expect(row).toMatchObject({ estado: 'BORRADOR', receptor: receiver, folio: 1, total: new D(116) });
    expect((await stampFiscalInvoice(id, false, 1)).ok).toBe(false);
    expect(pac.issue).not.toHaveBeenCalled();
    const stamp = () => stampFiscalInvoice(id, true, 1);
    // Un borrador anterior al cambio puede contener un envío cuyo total difiera de Caja.
    const payload = row.payload as { items: { product: { price: number } }[] };
    const stale = structuredClone(payload);
    stale.items[0].product.price = 100.01;
    row.payload = stale;
    expect(await stamp()).toMatchObject({ ok: false, error: expect.stringContaining('116.01') });
    expect(row.estado).toBe('BORRADOR');
    expect(pac.find).not.toHaveBeenCalled();
    expect(pac.issue).not.toHaveBeenCalled();
    row.payload = payload;
    const download = (format: string) => GET(new Request('https://local.invalid/api/workshop/invoices/' + id + '/' + format),
        { params: Promise.resolve({ id, format }) });
    for (const [role, org] of [['OWNER', 'other'], ['AGENT', 'wolf']]) {
        login(role, org);
        expect((await stamp()).ok).toBe(false);
        expect((await download('xml')).status).toBe(404);
        expect((await cancelFiscalInvoice(id, '02')).ok).toBe(false);
    }
    login();
    expect((await Promise.all([stamp(), stamp()])).every(r => r.ok)).toBe(true);
    if (lost) {
        expect(row.estado).toBe('INCIERTA');
        row.leaseUntil = new Date(0);
        expect((await stamp()).ok).toBe(true);
    }
    expect(pac.issue).toHaveBeenCalledTimes(1);
    expect(row).toMatchObject({ estado: 'TIMBRADA', uuid: doc.uuid, providerId: doc.id });
    for (const format of ['pdf', 'xml']) {
        const response = await download(format);
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toContain('no-store');
        expect(await response.text()).toContain(format === 'pdf' ? '%PDF-' : doc.uuid);
    }
    expect((await cancelFiscalInvoice(id, '02')).ok).toBe(true);
    expect(pac.cancel).toHaveBeenCalledWith(doc.id, '02', undefined);
    expect(row).toMatchObject({ estado: 'CANCELADA', cancelMotivo: '02' });
    expect(events.mock.calls.map(([call]) => call.data.tipo)).toEqual(expect.arrayContaining(['BORRADOR', 'TIMBRADO', 'CANCELACION_SOLICITADA', 'CANCELACION']));
});
