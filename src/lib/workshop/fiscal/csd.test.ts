// @vitest-environment node
import { generateKeyPairSync } from 'node:crypto';
import forge from 'node-forge';
import { it, expect, vi } from 'vitest';
import { validateCsd, seal, unseal } from './security';
it('validates RFC, expiry, encrypted private-key password and pair without a real CSD', () => {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const cert = forge.pki.createCertificate();
    cert.publicKey = forge.pki.publicKeyFromPem(pair.publicKey.export({ format: 'pem', type: 'spki' }) as string);
    cert.serialNumber = '01';
    cert.validity.notBefore = new Date('2020-01-01');
    cert.validity.notAfter = new Date('2030-01-01');
    cert.setSubject([{ name: 'commonName', value: 'SYNTHETIC TEST CERTIFICATE' }, { type: '2.5.4.5', value: 'AAA010101AAA' }]);
    cert.setIssuer([{ name: 'commonName', value: 'TEST ONLY' }]);
    cert.sign(forge.pki.privateKeyFromPem(pair.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string), forge.md.sha256.create());
    const cer = Buffer.from(forge.pki.certificateToPem(cert)), key = pair.privateKey.export({ format: 'der', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase: 'synthetic-password' });
    const valid = validateCsd(cer, key, 'synthetic-password', 'AAA010101AAA', new Date('2026-01-01'));
    expect(valid.expiresAt.getUTCFullYear()).toBe(2030);
    expect(() => validateCsd(cer, key, 'wrong', 'AAA010101AAA', new Date('2026-01-01'))).toThrow();
    expect(() => validateCsd(cer, key, 'synthetic-password', 'BBB010101AAA', new Date('2026-01-01'))).toThrow();
    expect(() => validateCsd(cer, key, 'synthetic-password', 'AAA010101AAA', new Date('2031-01-01'))).toThrow();
    vi.stubEnv('WORKSHOP_FISCAL_ENCRYPTION_KEY', 'af'.repeat(32));
    const sealed = seal(key, 'tenant:rfc:key');
    expect(unseal(sealed, 'tenant:rfc:key')).toEqual(key);
    vi.unstubAllEnvs();
});
