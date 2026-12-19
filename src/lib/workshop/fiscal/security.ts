import { createCipheriv, createDecipheriv, randomBytes, X509Certificate, createPrivateKey, createPublicKey, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
export const receiverSchema = z.object({
    rfc: z.string().trim().toUpperCase().regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/),
    nombre: z.string().trim().min(2).max(254),
    regimenFiscal: z.string().regex(/^\d{3}$/),
    cpFiscal: z.string().regex(/^\d{5}$/),
    usoCfdiDefault: z.string().regex(/^[A-Z]{1,2}\d{2}$/),
});
export type Receiver = z.infer<typeof receiverSchema>;
function encryptionKey() {
    const raw = process.env.WORKSHOP_FISCAL_ENCRYPTION_KEY ?? '';
    if (!/^[a-fA-F0-9]{64}$/.test(raw))
        throw Error('Configura la llave fiscal de cifrado de 32 bytes fuera de la base de datos.');
    return Buffer.from(raw, 'hex');
}
/** Authenticated tenant/issuer/field binding prevents ciphertext swapping. */
export function seal(value: Buffer, context: string): string {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
    cipher.setAAD(Buffer.from(context));
    const encrypted = Buffer.concat([cipher.update(value), cipher.final()]);
    return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.');
}
export function unseal(value: string, context: string): Buffer {
    const [version, iv, tag, encrypted] = value.split('.');
    if (version !== 'v1' || !iv || !tag || !encrypted)
        throw Error('Cifrado fiscal inválido.');
    const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
    cipher.setAAD(Buffer.from(context));
    cipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([cipher.update(Buffer.from(encrypted, 'base64')), cipher.final()]);
}
export function validateCsd(cer: Buffer, key: Buffer, password: string, rfc: string, now = new Date()) {
    if (!cer.length || !key.length || cer.length > 32768 || key.length > 32768 || !password || password.length > 256)
        throw Error('Revisa los archivos CSD y su contraseña.');
    try {
        const certificate = new X509Certificate(cer);
        if (certificate.publicKey.asymmetricKeyType !== 'rsa' || (certificate.publicKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048)
            throw Error();
        const from = new Date(certificate.validFrom), expiresAt = new Date(certificate.validTo);
        if (now < from || now >= expiresAt)
            throw Error();
        const subjects: string[] = certificate.subject.toUpperCase().match(/[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}/g) ?? [];
        if (!subjects.includes(rfc.toUpperCase()))
            throw Error();
        const privateKey = createPrivateKey({ key, format: 'der', type: 'pkcs8', passphrase: password });
        const a = certificate.publicKey.export({ format: 'der', type: 'spki' }), b = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
        if (a.length !== b.length || !timingSafeEqual(a, b))
            throw Error();
        // RFC/vigencia/key match do not prove SAT CSD status or distinguish every FIEL policy.
        return { serial: certificate.serialNumber, expiresAt };
    }
    catch {
        throw Error('CSD inválido: comprueba RFC, vigencia, pareja cer/key y contraseña.');
    }
}
