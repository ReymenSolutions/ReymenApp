import { FacturapiProvider } from './provider';
type Issuer = {
    organizationId: string;
    rfc: string;
    providerOrganizationId: string;
    credentialEnvRef: string;
};
/** Trusted server-side association; a browser cannot select another tenant's environment secret. */
export function assertIssuerBinding(config: Issuer) {
    let bindings: Issuer[];
    try {
        bindings = JSON.parse(process.env.WORKSHOP_FISCAL_SANDBOX_ISSUERS ?? '[]');
    }
    catch {
        throw Error('Revisa la asociación fiscal sandbox en el servidor.');
    }
    if (!Array.isArray(bindings) || bindings.some(b => !b || typeof b.organizationId !== 'string' || typeof b.rfc !== 'string' || typeof b.providerOrganizationId !== 'string' || typeof b.credentialEnvRef !== 'string') || bindings.filter(b => b.organizationId === config.organizationId && b.rfc === config.rfc && b.providerOrganizationId === config.providerOrganizationId && b.credentialEnvRef === config.credentialEnvRef).length !== 1)
        throw Error('El emisor no tiene una credencial sandbox asociada en el servidor.');
    // One organization key must never be assigned to two tenant/RFC identities.
    if (bindings.some(b => (b.credentialEnvRef === config.credentialEnvRef || b.providerOrganizationId === config.providerOrganizationId) && (b.organizationId !== config.organizationId || b.rfc !== config.rfc || b.providerOrganizationId !== config.providerOrganizationId)))
        throw Error('La credencial fiscal tiene asociaciones incompatibles.');
}
export function fiscalProvider(config: Issuer) { assertIssuerBinding(config); return new FacturapiProvider(config.credentialEnvRef, config.providerOrganizationId); }
