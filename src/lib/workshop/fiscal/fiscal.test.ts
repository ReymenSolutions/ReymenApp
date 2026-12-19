// @vitest-environment node
import { afterEach, describe, it, expect, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { fiscalSnapshot, paymentForm } from './snapshot';
import { seal, unseal, validateCsd } from './security';
import { signFiscalFile, verifyFiscalFile } from './share';
import { FacturapiProvider, FiscalProviderError } from './provider';
const D = (n: string) => new Prisma.Decimal(n);
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe('fiscal sandbox invariants', () => {
    it('matches the actual net source at the cent without leaking costs', () => { const s = fiscalSnapshot([{ tipo: 'SERVICIO', concepto: 'Servicio', cantidad: D('1'), precioUnitarioNeto: D('3793.10'), importeNeto: D('3793.10'), ivaImporte: D('606.90'), importeConIva: D('4400'), claveProdServ: null, claveUnidad: null, objetoImp: null }], {}); expect(s.subtotalNeto.toFixed(2)).toBe('3793.10'); expect(s.iva.toFixed(2)).toBe('606.90'); expect(s.total.toFixed(2)).toBe('4400.00'); expect(s.items[0].claveProdServ).toBe('78181500'); });
    it('does not issue PUE for partial collection or infer credit/debit', () => { expect(() => paymentForm([{ tipo: 'INGRESO', metodo: 'EFECTIVO', monto: D('100') }], D('4400'), null)).toThrow('completo'); expect(() => paymentForm([{ tipo: 'INGRESO', metodo: 'TARJETA', monto: D('4400') }], D('4400'), null)).toThrow('crédito'); expect(paymentForm([{ tipo: 'INGRESO', metodo: 'TARJETA', monto: D('4400') }], D('4400'), '28')).toBe('28'); });
    it('binds CSD ciphertext to issuer/tenant/field and rejects tampering', () => { vi.stubEnv('WORKSHOP_FISCAL_ENCRYPTION_KEY', 'ab'.repeat(32)); const secret = Buffer.from('test-password'), sealed = seal(secret, 'org:rfc:password'); expect(sealed).not.toContain('test-password'); expect(unseal(sealed, 'org:rfc:password')).toEqual(secret); expect(() => unseal(sealed, 'other:rfc:password')).toThrow(); expect(() => validateCsd(Buffer.from('invalid'), Buffer.from('invalid'), 'test', 'AAA010101AAA')).toThrow('CSD inválido'); });
    it('expires signed downloads and prevents file/organization substitution', () => { vi.stubEnv('WORKSHOP_FISCAL_SHARE_KEY', 'cd'.repeat(32)); const c = { organizationId: 'a', invoiceId: 'invoice', format: 'pdf' as const }; const token = signFiscalFile(c, 1000); expect(verifyFiscalFile(token, c, 1001)).toBe(true); expect(verifyFiscalFile(token, { ...c, format: 'xml' }, 1001)).toBe(false); expect(verifyFiscalFile(token, { ...c, organizationId: 'b' }, 1001)).toBe(false); expect(verifyFiscalFile(token, c, 901001)).toBe(false); });
    it('rejects live keys and any live or mismatched organization response', async () => { vi.stubEnv('FACTURAPI_TEST_KEY_WOLF', 'sk_live_forbidden'); expect(() => new FacturapiProvider('FACTURAPI_TEST_KEY_WOLF', 'org')).toThrow(); vi.stubEnv('FACTURAPI_TEST_KEY_WOLF', 'sk_test_fake'); vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'doc', status: 'valid', livemode: false, organization: 'foreign', total: 4400 }))); await expect(new FacturapiProvider('FACTURAPI_TEST_KEY_WOLF', 'org').get('doc')).rejects.toBeInstanceOf(FiscalProviderError); });
    it('treats idempotency 409 as uncertain and filters reconciliation by exact external ID', async () => { vi.stubEnv('FACTURAPI_TEST_KEY_WOLF', 'sk_test_fake'); const fetcher = vi.fn(async () => new Response('{}', { status: 409 })); vi.stubGlobal('fetch', fetcher); const provider = new FacturapiProvider('FACTURAPI_TEST_KEY_WOLF', 'org'); await expect(provider.issue({ external_id: 'invoice', idempotency_key: 'stable' })).rejects.toMatchObject({ kind: 'UNCERTAIN' }); });
});
it('pins sandbox credentials to a tenant/RFC in trusted environment configuration', async () => { const { assertIssuerBinding } = await import('./binding'); const c = { organizationId: 'wolf', rfc: 'AAA010101AAA', providerOrganizationId: 'org', credentialEnvRef: 'FACTURAPI_TEST_KEY_WOLF' }; expect(() => assertIssuerBinding(c)).toThrow(); vi.stubEnv('WORKSHOP_FISCAL_SANDBOX_ISSUERS', JSON.stringify([c])); expect(() => assertIssuerBinding(c)).not.toThrow(); expect(() => assertIssuerBinding({ ...c, organizationId: 'foreign' })).toThrow(); vi.stubEnv('WORKSHOP_FISCAL_SANDBOX_ISSUERS', JSON.stringify([c, { ...c, rfc: 'BBB010101AAA' }])); expect(() => assertIssuerBinding(c)).toThrow('incompatibles'); });
it('returns a field-specific code without exposing the rejected PAC payload', async () => { vi.stubEnv('FACTURAPI_TEST_KEY_WOLF', 'sk_test_fake'); vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: 'zip does not match sensitive-receiver-data' }, { status: 400 }))); await expect(new FacturapiProvider('FACTURAPI_TEST_KEY_WOLF', 'org').issue({})).rejects.toMatchObject({ kind: 'REJECTED', safeCode: 'fiscal_postal_code_rejected', message: 'fiscal_postal_code_rejected' }); });
it('reconciles only the exact external reference and accepts an empty successful email response', async () => {
    vi.stubEnv('FACTURAPI_TEST_KEY_WOLF', 'sk_test_fake');
    const raw = { id: 'doc', uuid: '11111111-1111-4111-8111-111111111111', status: 'valid', livemode: false, organization: 'org', total: 4400, external_id: 'invoice' };
    const fetcher = vi.fn(async () => Response.json({ data: [raw], total_results: 1 }));
    vi.stubGlobal('fetch', fetcher);
    const p = new FacturapiProvider('FACTURAPI_TEST_KEY_WOLF', 'org');
    expect((await p.find('invoice'))?.id).toBe('doc');
    await expect(p.find('foreign')).rejects.toMatchObject({ kind: 'UNCERTAIN', safeCode: 'pac_reference_mismatch' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    await expect(p.email('doc', 'synthetic@example.invalid')).resolves.toBeUndefined();
});

it('rejects inconsistent per-line amounts even when the invoice grand total balances',()=>{
 const line={tipo:'SERVICIO' as const,concepto:'Servicio',cantidad:D('1'),precioUnitarioNeto:D('100'),importeNeto:D('100'),ivaImporte:D('16'),importeConIva:D('116'),claveProdServ:null,claveUnidad:null,objetoImp:null};
 expect(()=>fiscalSnapshot([{...line,importeNeto:D('200'),ivaImporte:D('32'),importeConIva:D('232')},{...line,precioUnitarioNeto:D('200')}],{})).toThrow('por concepto');
 expect(()=>fiscalSnapshot([{...line,ivaImporte:D('-1'),importeConIva:D('99')}],{})).toThrow('por concepto');
});
