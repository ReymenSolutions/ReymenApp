import { createHmac, timingSafeEqual } from 'node:crypto';
type Claims = {
    organizationId: string;
    invoiceId: string;
    format: 'xml' | 'pdf';
    expires: number;
};
function key() {
    const k = process.env.WORKSHOP_FISCAL_SHARE_KEY ?? '';
    if (!/^[a-f0-9]{64}$/i.test(k))
        throw Error('Configura la llave de enlaces fiscales privados.');
    return Buffer.from(k, 'hex');
}
export function signFiscalFile(claims: Omit<Claims, 'expires'>, now = Date.now()) { const payload = Buffer.from(JSON.stringify({ ...claims, expires: now + 15 * 60000 })).toString('base64url'); return payload + '.' + createHmac('sha256', key()).update(payload).digest('base64url'); }
export function verifyFiscalFile(token: string, expected: Omit<Claims, 'expires'>, now = Date.now()): boolean {
    try {
        if (token.length > 1200)
            return false;
        const [p, s, ...extra] = token.split('.');
        if (extra.length || !p || !s)
            return false;
        const a = Buffer.from(s, 'base64url'), b = createHmac('sha256', key()).update(p).digest();
        if (a.length !== b.length || !timingSafeEqual(a, b))
            return false;
        const c = JSON.parse(Buffer.from(p, 'base64url').toString()) as Claims;
        return c.organizationId === expected.organizationId && c.invoiceId === expected.invoiceId && c.format === expected.format && Number.isFinite(c.expires) && c.expires > now && c.expires <= now + 15 * 60000;
    }
    catch {
        return false;
    }
}
