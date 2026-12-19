// @vitest-environment node
import { it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cancelWorkshopOrder, refundWorkshopOrder } from '@/actions/workshop';

const tx = vi.hoisted(() => ({
    $queryRaw: vi.fn(),
    workshopWorkOrder: { findFirst: async () => ({ estado: 'LISTA_PARA_ENTREGA', updatedAt: new Date(0) }) },
    workshopInvoice: { findFirst: vi.fn(async () => ({ id: 'invoice' })) },
    workshopPaymentNotice: { count: async () => 0 },
    workshopCashMovement: { findUnique: async () => null },
}));
vi.mock('@/lib/prisma', () => ({ prisma: { $transaction: (fn: (transaction: typeof tx) => unknown) => fn(tx) } }));
vi.mock('@/lib/auth', () => ({ auth: async () => ({ user: { id: 'owner', role: 'OWNER', organizationId: 'wolf' } }) }));
vi.mock('@/lib/modules', () => ({ assertModuleEnabled: vi.fn() }));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }));
it.each(['devolver', 'cancelar'])('bloquea %s tras tomar el bloqueo de la orden con factura activa', async action => {
    vi.clearAllMocks();
    const input = { requestKey: randomUUID(), amount: '10', method: 'EFECTIVO' as const, reason: 'Corrección de prueba', version: new Date(0).toISOString() };
    const request = action === 'devolver' ? refundWorkshopOrder('order', input)
        : cancelWorkshopOrder('order', { ...input, confirmed: true, returns: [] });
    await expect(request).rejects.toThrow('factura vigente o pendiente');
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.workshopInvoice.findFirst.mock.invocationCallOrder[0]);
    expect(tx.workshopInvoice.findFirst).toHaveBeenCalledWith({
        where: { organizationId: 'wolf', workOrderId: 'order', estado: { in: ['ENVIANDO', 'INCIERTA', 'TIMBRADA', 'CANCELACION_PENDIENTE'] } },
        select: { id: true },
    });
});
