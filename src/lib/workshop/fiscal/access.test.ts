// @vitest-environment node
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
const mock = vi.hoisted(() => ({ auth: vi.fn(), module: vi.fn(), org: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: mock.auth }));
vi.mock('@/lib/modules', () => ({ assertModuleEnabled: mock.module }));
vi.mock('@/lib/prisma', () => ({ prisma: { organization: { findFirst: mock.org } } }));
import { fiscalAccess } from './access';
beforeEach(() => { vi.stubEnv('WORKSHOP_FISCAL_SANDBOX_ENABLED', 'true'); vi.stubEnv('WORKSHOP_FISCAL_WOLF_ORG_ID', 'wolf'); mock.module.mockResolvedValue(undefined); mock.org.mockResolvedValue({ id: 'wolf' }); });
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
it('allows only configured Wolf OWNER, not mechanic/admin or another tenant', async () => { for (const role of ['AGENT', 'MANAGER', 'ADMIN', 'SUPER_ADMIN']) {
    mock.auth.mockResolvedValue({ user: { id: 'user', role, organizationId: 'wolf' } });
    await expect(fiscalAccess()).rejects.toThrow('Owner');
} mock.auth.mockResolvedValue({ user: { id: 'owner', role: 'OWNER', organizationId: 'other' } }); await expect(fiscalAccess()).rejects.toThrow('organización'); mock.auth.mockResolvedValue({ user: { id: 'owner', role: 'OWNER', organizationId: 'wolf' } }); expect(await fiscalAccess()).toEqual({ organizationId: 'wolf', userId: 'owner' }); expect(mock.module).toHaveBeenCalledWith('wolf', 'WORKSHOP'); });
it('fails closed without entitlement or sandbox flag', async () => { mock.auth.mockResolvedValue({ user: { id: 'owner', role: 'OWNER', organizationId: 'wolf' } }); mock.module.mockRejectedValueOnce(Error('module off')); await expect(fiscalAccess()).rejects.toThrow('module off'); vi.stubEnv('WORKSHOP_FISCAL_SANDBOX_ENABLED', 'false'); await expect(fiscalAccess()).rejects.toThrow('habilitada'); });
