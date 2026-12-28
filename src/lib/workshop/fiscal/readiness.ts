export type FiscalReadinessCheck = {
    name: string;
    ok: boolean;
    instruction: string;
};
type Env = Record<string, string | undefined>;
export function fiscalEnvironmentReadiness(env: Env): FiscalReadinessCheck[] {
    const checks: FiscalReadinessCheck[] = [];
    const add = (name: string, ok: boolean, instruction: string) => checks.push({ name, ok, instruction });
    add('sandbox_flag', env.WORKSHOP_FISCAL_SANDBOX_ENABLED === 'true', 'Define WORKSHOP_FISCAL_SANDBOX_ENABLED=true solo en el entorno de prueba.');
    add('pilot_organization', !!env.WORKSHOP_FISCAL_WOLF_ORG_ID && /^[a-z0-9]{10,80}$/.test(env.WORKSHOP_FISCAL_WOLF_ORG_ID), 'Configura el ID interno exacto de Wolf en WORKSHOP_FISCAL_WOLF_ORG_ID.');
    add('csd_encryption_key', /^[a-f0-9]{64}$/i.test(env.WORKSHOP_FISCAL_ENCRYPTION_KEY ?? ''), 'Configura WORKSHOP_FISCAL_ENCRYPTION_KEY (32 bytes hex) por canal seguro.');
    add('download_signing_key', /^[a-f0-9]{64}$/i.test(env.WORKSHOP_FISCAL_SHARE_KEY ?? '') && env.WORKSHOP_FISCAL_SHARE_KEY !== env.WORKSHOP_FISCAL_ENCRYPTION_KEY, 'Configura una WORKSHOP_FISCAL_SHARE_KEY independiente (32 bytes hex).');
    let validUrl = false;
    try {
        const url = new URL(env.NEXT_PUBLIC_APP_URL ?? '');
        validUrl = url.protocol === 'https:' || (env.NODE_ENV !== 'production' && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
    }
    catch { }
    add('public_url', validUrl, 'Configura NEXT_PUBLIC_APP_URL con HTTPS; HTTP solo se admite para desarrollo local.');
    type Issuer = {
        organizationId: string;
        rfc: string;
        providerOrganizationId: string;
        credentialEnvRef: string;
    };
    let issuers: Partial<Issuer>[] = [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(env.WORKSHOP_FISCAL_SANDBOX_ISSUERS ?? '[]');
        if (Array.isArray(parsed))
            issuers = parsed;
    }
    catch { }
    const valid = Array.isArray(issuers) && issuers.length > 0 && issuers.every(i => i && typeof i === 'object' && i.organizationId === env.WORKSHOP_FISCAL_WOLF_ORG_ID && typeof i.rfc === 'string' && /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(i.rfc) && typeof i.providerOrganizationId === 'string' && /^[a-zA-Z0-9_-]{5,100}$/.test(i.providerOrganizationId) && typeof i.credentialEnvRef === 'string' && /^FACTURAPI_TEST_KEY_[A-Z0-9_]+$/.test(i.credentialEnvRef));
    const unique = valid && new Set(issuers.map(i => i.rfc)).size === issuers.length && new Set(issuers.map(i => i.credentialEnvRef)).size === issuers.length && new Set(issuers.map(i => i.providerOrganizationId)).size === issuers.length;
    add('issuer_bindings', !!unique, 'Configura WORKSHOP_FISCAL_SANDBOX_ISSUERS con una asociación única por RFC, ID PAC y referencia de credencial de prueba.');
    const testKeys = !!unique && issuers.every(i => (env[i.credentialEnvRef ?? ''] ?? '').startsWith('sk_test_'));
    add('pac_test_keys', testKeys, 'Carga las claves sandbox en las variables FACTURAPI_TEST_KEY_* asociadas; nunca claves live ni secretos en el chat.');
    return checks;
}
