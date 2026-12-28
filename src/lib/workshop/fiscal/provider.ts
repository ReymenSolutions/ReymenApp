import { Prisma } from '@prisma/client';
export type FiscalDocument = {
    id: string;
    uuid: string | null;
    status: string;
    cancellationStatus: string;
    total: string;
    livemode: boolean;
};
export interface FiscalProvider {
    find(externalId: string): Promise<FiscalDocument | null>;
    issue(payload: Prisma.JsonObject): Promise<FiscalDocument>;
    get(id: string): Promise<FiscalDocument>;
    download(id: string, format: 'xml' | 'pdf'): Promise<Buffer>;
    cancel(id: string, motive: string, substitution?: string): Promise<FiscalDocument>;
    email(id: string, email: string): Promise<void>;
}
export class FiscalProviderError extends Error {
    constructor(public readonly kind: 'REJECTED' | 'UNCERTAIN' | 'CONFIGURATION', public readonly safeCode: string) { super(safeCode); }
}
/** Per-issuer sandbox keys only. Never follows redirects or accepts arbitrary API origins. */
export class FacturapiProvider implements FiscalProvider {
    private readonly key: string;
    constructor(credentialEnvRef: string, private readonly organizationId: string) {
        if (!/^FACTURAPI_TEST_KEY_[A-Z0-9_]+$/.test(credentialEnvRef))
            throw new FiscalProviderError('CONFIGURATION', 'sandbox_key_missing');
        this.key = process.env[credentialEnvRef] ?? '';
        if (!this.key.startsWith('sk_test_'))
            throw new FiscalProviderError('CONFIGURATION', 'sandbox_key_missing');
    }
    private async request(path: string, method = 'GET', body?: unknown, binary = false) {
        try {
            const response = await fetch('https://www.facturapi.io/v2' + path, { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000), headers: { 'Accept-Language': 'es', Authorization: `Bearer ${this.key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
            if (!response.ok) {
                // Only documented validation failures are safe to correct/reissue. Do not expose raw PAC payloads.
                const rejected = method === 'POST' && path === '/invoices' && [400, 422].includes(response.status);
                let code = `pac_http_${response.status}`;
                if (rejected) {
                    let detail = '';
                    try {
                        detail = JSON.stringify(await response.json()).toLowerCase();
                    }
                    catch { }
                    code = /zip|postal/.test(detail) ? 'fiscal_postal_code_rejected' : /tax_system|r[eé]gimen/.test(detail) ? 'fiscal_regime_rejected' : /tax_id|rfc/.test(detail) ? 'fiscal_rfc_rejected' : /legal_name|raz[oó]n social/.test(detail) ? 'fiscal_legal_name_rejected' : 'fiscal_data_rejected';
                }
                throw new FiscalProviderError(rejected ? 'REJECTED' : 'UNCERTAIN', code);
            }
            if (binary) {
                const reader = response.body?.getReader();
                if (!reader)
                    throw Error();
                const chunks: Uint8Array[] = [];
                let size = 0;
                while (true) {
                    const next = await reader.read();
                    if (next.done)
                        break;
                    size += next.value.length;
                    if (size > 12 * 1024 * 1024) {
                        await reader.cancel();
                        throw Error();
                    }
                    chunks.push(next.value);
                }
                return Buffer.concat(chunks);
            }
            if (method === 'POST' && path.endsWith('/email'))
                return null;
            return await response.json();
        }
        catch (error) {
            if (error instanceof FiscalProviderError)
                throw error;
            throw new FiscalProviderError('UNCERTAIN', 'pac_connection_uncertain');
        }
    }
    private document(raw: Record<string, unknown>): FiscalDocument {
        if (typeof raw.id !== 'string' || !['valid', 'pending', 'canceled'].includes(String(raw.status)) || raw.livemode !== false || raw.organization !== this.organizationId)
            throw new FiscalProviderError('UNCERTAIN', 'sandbox_response_invalid');
        return { id: raw.id, uuid: typeof raw.uuid === 'string' ? raw.uuid : null, status: String(raw.status), cancellationStatus: String(raw.cancellation_status ?? 'unknown'), total: String(raw.total), livemode: false };
    }
    async find(externalId: string) {
        const result = await this.request('/invoices?external_id=' + encodeURIComponent(externalId));
        if (!Array.isArray(result.data) || result.data.length > 1 || result.total_results > 1 || result.has_more === true)
            throw new FiscalProviderError('UNCERTAIN', 'pac_reconciliation_ambiguous');
        if (result.data.length && result.data[0].external_id !== externalId)
            throw new FiscalProviderError('UNCERTAIN', 'pac_reference_mismatch');
        return result.data.length ? this.document(result.data[0]) : null;
    }
    async issue(payload: Prisma.JsonObject) { const raw = await this.request('/invoices', 'POST', payload); if (raw.external_id !== payload.external_id)
        throw new FiscalProviderError('UNCERTAIN', 'pac_reference_mismatch'); return this.document(raw); }
    async get(id: string) { const doc = this.document(await this.request('/invoices/' + encodeURIComponent(id))); if (doc.id !== id)
        throw new FiscalProviderError('UNCERTAIN', 'pac_reference_mismatch'); return doc; }
    async download(id: string, format: 'xml' | 'pdf') { return await this.request('/invoices/' + encodeURIComponent(id) + '/' + format, 'GET', undefined, true) as Buffer; }
    async cancel(id: string, motive: string, substitution?: string) { const q = new URLSearchParams({ motive, ...(substitution ? { substitution } : {}) }); const doc = this.document(await this.request('/invoices/' + encodeURIComponent(id) + '?' + q, 'DELETE')); if (doc.id !== id)
        throw new FiscalProviderError('UNCERTAIN', 'pac_reference_mismatch'); return doc; }
    async email(id: string, email: string) { await this.request('/invoices/' + encodeURIComponent(id) + '/email', 'POST', { email }); }
}
