import { test, expect, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { generateKeyPairSync } from 'node:crypto';
import forge from 'node-forge';
import { seedFiscalBrowser, assertFiscalDisposable, FISCAL_BROWSER_ORG, FISCAL_BROWSER_PASSWORD } from '../scripts/fixtures/workshop-fiscal-e2e';
test.describe('Workshop fiscal sandbox browser acceptance', () => {
    test.skip(process.env.FISCAL_E2E_DISPOSABLE !== 'true', 'Requires explicit disposable fiscal_browser_test DB and a local app with sandbox flags.');
    test.describe.configure({ mode: 'serial' });
    test.setTimeout(60000);
    test.beforeEach(async () => {
        assertFiscalDisposable();
        const db = new PrismaClient();
        try {
            await db.rateLimitHit.deleteMany({ where: { key: { startsWith: 'login:' } } });
        }
        finally {
            await db.$disconnect();
        }
    });
    let issued: string, pending: string, draft: string, unpaidOrder: string;
    test.beforeAll(async () => {
        assertFiscalDisposable();
        const base = new URL(process.env.E2E_BASE_URL ?? 'http://localhost:3000');
        if (!['localhost', '127.0.0.1'].includes(base.hostname))
            throw Error('Fiscal acceptance never runs against remote apps.');
        const db = new PrismaClient();
        try {
            if (!await db.organization.findUnique({ where: { id: FISCAL_BROWSER_ORG } }))
                await seedFiscalBrowser();
            const rows = await db.workshopInvoice.findMany({ where: { organizationId: FISCAL_BROWSER_ORG }, select: { id: true, order: { select: { folio: true } } } });
            issued = rows.find(r => r.order.folio === 'TEST-issued')!.id;
            pending = rows.find(r => r.order.folio === 'TEST-pending')!.id;
            draft = rows.find(r => r.order.folio === 'TEST-draft')!.id;
            unpaidOrder = 'cfiscalbrowserorderunpaid';
        }
        finally {
            await db.$disconnect();
        }
    });
    async function login(page: Page, email: string) { await page.goto('/login'); await page.locator('input[type=email]').fill(email); await page.locator('input[type=password]').fill(FISCAL_BROWSER_PASSWORD); await page.locator('button[type=submit]').click(); await page.waitForURL(u => u.pathname.startsWith('/portal'), { timeout: 30000 }); }
    async function noOverflow(page: Page) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true); }
    function contrast(a: number[], b: number[]) {
        const lum = (v: number[]) => { const n = v.slice(0, 3).map(x => { const c = x / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return n[0] * .2126 + n[1] * .7152 + n[2] * .0722; };
        const x = lum(a), y = lum(b);
        return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
    }
    for (const theme of ['light', 'dark'])
        test(`global ${theme} theme: mobile and desktop list, detail, preview and configuration`, async ({ page }, testInfo) => {
            await login(page, `owner-${theme}@fiscal.invalid`);
            for (const width of [390, 1440]) {
                await page.setViewportSize({ width, height: 900 });
                await page.goto('/portal/workshop/invoices');
                await expect(page.getByRole('heading', { name: 'Facturación', exact: true })).toBeVisible();
                expect(await page.locator('html').evaluate(e => e.classList.contains('dark'))).toBe(theme === 'dark');
                await noOverflow(page);
                const pill = page.getByText('TIMBRADA', { exact: true }).filter({ visible: true });
                const c = await pill.evaluate(e => { const s = getComputedStyle(e); const rgb = (color: string) => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1; const ctx = canvas.getContext('2d')!; ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data]; }; return { color: rgb(s.color), bg: rgb(s.backgroundColor) }; });
                expect(contrast(c.color, c.bg)).toBeGreaterThanOrEqual(4.5);
                await page.locator('input[name=q]').fill('AAA010101AAA');
                await page.getByRole('button', { name: 'Buscar', exact: true }).click();
                await expect(page.getByText('TIMBRADA', { exact: true }).filter({ visible: true })).toBeVisible();
                await page.goto('/portal/workshop/invoices?invoiceId=' + issued);
                await noOverflow(page);
                await expect(page.getByText('Subtotal $3793.10 + IVA $606.90 = Total $4400.00', { exact: true }).filter({ visible: true })).toBeVisible();
                const response = await page.request.get(`/api/workshop/invoices/${issued}/pdf`);
                expect(response.status()).toBe(200);
                expect(response.headers()['cache-control']).toBe('private, no-store');
                await page.screenshot({ path: testInfo.outputPath(`fiscal-${theme}-${width}.png`), fullPage: true });
                await page.goto('/portal/workshop/invoices?invoiceId=' + draft);
                await expect(page.getByRole('button', { name: 'Timbrar en sandbox' })).toBeDisabled();
                await noOverflow(page);
                await page.goto('/portal/workshop/invoices?settings=1');
                await expect(page.getByRole('heading', { name: 'CSD de prueba · cifrado local', exact: true }).first()).toBeVisible();
                await expect(page.locator('input[name=password]:visible').first()).toHaveValue('');
                await noOverflow(page);
            }
        });
    test('preserves receiver data on an unpaid order without calling PAC', async ({ page }) => {
        await login(page, 'owner-light@fiscal.invalid');
        await page.goto('/portal/workshop/invoices?orderId=' + unpaidOrder);
        await page.getByLabel('CP fiscal', { exact: true }).filter({ visible: true }).fill('64001');
        await page.getByRole('button', { name: 'Preparar vista previa' }).click();
        await expect(page.locator('form [role=alert]').filter({ visible: true })).toContainText('totalmente pagada');
        await expect(page.getByLabel('CP fiscal', { exact: true }).filter({ visible: true })).toHaveValue('64001');
    });
    test('pending cancellation retains the originally requested motive and substitute after reload', async ({ page }) => {
        await login(page, 'owner-dark@fiscal.invalid');
        await page.goto('/portal/workshop/invoices?invoiceId=' + pending);
        await expect(page.getByLabel('Motivo SAT').filter({ visible: true })).toHaveValue('01');
        await expect(page.getByLabel('Motivo SAT').filter({ visible: true })).toBeDisabled();
        await expect(page.getByLabel('UUID sustituto (obligatorio para motivo 01)').filter({ visible: true })).toHaveValue('33333333-3333-4333-8333-333333333333');
    });
    test('WhatsApp file capabilities download without login and reject tampering', async ({ page, browser }) => {
        await login(page, 'owner-light@fiscal.invalid');
        await page.goto('/portal/workshop/invoices?invoiceId=' + issued);
        await page.getByRole('button', { name: 'Preparar enlaces para WhatsApp' }).click();
        const link = page.getByRole('link', { name: 'Abrir WhatsApp con los enlaces' });
        await expect(link).toBeVisible();
        const text = new URL((await link.getAttribute('href'))!).searchParams.get('text')!;
        const pdf = text.match(/PDF: (\S+)/)![1];
        const anonymous = await browser.newContext();
        try {
            const response = await anonymous.request.get(pdf);
            expect(response.status()).toBe(200);
            expect(response.headers()['content-type']).toContain('application/pdf');
            const invalid = new URL(pdf);
            invalid.searchParams.set('token', 'invalid');
            expect((await anonymous.request.get(invalid.toString())).status()).toBe(404);
            const xmlSwap = new URL(pdf);
            xmlSwap.pathname = xmlSwap.pathname.replace('/pdf', '/xml');
            expect((await anonymous.request.get(xmlSwap.toString())).status()).toBe(404);
        }
        finally {
            await anonymous.close();
        }
    });
    test('draft edits refresh the preview and clear prior confirmation', async ({ page }) => {
        await login(page, 'owner-light@fiscal.invalid');
        await page.goto('/portal/workshop/invoices?invoiceId=' + draft);
        await page.getByRole('checkbox').check();
        await expect(page.getByRole('button', { name: 'Timbrar en sandbox' })).toBeEnabled();
        await page.getByLabel('CP fiscal', { exact: true }).filter({ visible: true }).fill('64003');
        await page.getByRole('button', { name: 'Preparar vista previa' }).click();
        await expect(page.getByText(/AAA010101AAA · CP 64003/).filter({ visible: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Timbrar en sandbox' })).toBeDisabled();
        await expect(page.getByRole('checkbox')).not.toBeChecked();
    });
    test('Owner uploads synthetic CSD encrypted locally without returning its password', async ({ page }) => {
        await login(page, 'owner-light@fiscal.invalid');
        await page.goto('/portal/workshop/invoices?settings=1');
        const pair = generateKeyPairSync('rsa', { modulusLength: 2048 }), cert = forge.pki.createCertificate();
        cert.publicKey = forge.pki.publicKeyFromPem(pair.publicKey.export({ format: 'pem', type: 'spki' }) as string);
        cert.serialNumber = '01';
        cert.validity.notBefore = new Date('2020-01-01');
        cert.validity.notAfter = new Date('2030-01-01');
        cert.setSubject([{ name: 'commonName', value: 'SYNTHETIC E2E ONLY' }, { type: '2.5.4.5', value: 'EKU9003173C9' }]);
        cert.setIssuer([{ name: 'commonName', value: 'TEST ONLY' }]);
        cert.sign(forge.pki.privateKeyFromPem(pair.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string), forge.md.sha256.create());
        const password = 'synthetic-e2e-csd-password', cer = Buffer.from(forge.pki.certificateToPem(cert)), key = pair.privateKey.export({ format: 'der', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase: password });
        await page.locator('input[name=cer]:visible').first().setInputFiles({ name: 'synthetic.cer', mimeType: 'application/octet-stream', buffer: cer });
        await page.locator('input[name=key]:visible').first().setInputFiles({ name: 'synthetic.key', mimeType: 'application/octet-stream', buffer: key });
        await page.locator('input[name=password]:visible').first().fill(password);
        await page.getByRole('button', { name: 'Validar y cifrar CSD de prueba' }).click();
        await expect(page.getByText(/Certificado: 01/).filter({ visible: true })).toBeVisible();
        await expect(page.locator('input[name=password]:visible').first()).toHaveValue('');
        const db = new PrismaClient();
        try {
            const row = await db.organizationFiscalConfig.findUniqueOrThrow({ where: { id: 'cfiscalbrowserconfig00001' }, select: { csdPasswordEncrypted: true, csdCerEncrypted: true, csdKeyEncrypted: true } });
            expect(row.csdPasswordEncrypted).toMatch(/^v1\./);
            expect(row.csdPasswordEncrypted).not.toContain(password);
            expect(row.csdCerEncrypted).not.toContain('BEGIN CERTIFICATE');
            expect(row.csdKeyEncrypted).not.toBe(key.toString('base64'));
        }
        finally {
            await db.$disconnect();
        }
        expect(await page.content()).not.toContain(password);
    });
    test('mechanic and foreign owner cannot open fiscal pages or download private files', async ({ browser }) => {
        for (const email of ['mechanic@fiscal.invalid', 'foreign@fiscal.invalid']) {
            const c = await browser.newContext(), page = await c.newPage();
            try {
                await login(page, email);
                await page.goto('/portal/workshop/invoices');
                await expect(page).not.toHaveURL(/\/workshop\/invoices/);
                await expect(page.getByRole('navigation', { name: 'Secciones del taller' })).toBeVisible();
                expect((await page.request.get(`/api/workshop/invoices/${issued}/pdf`)).status()).toBe(404);
                await expect(page.getByRole('link', { name: 'Facturación', exact: true })).toHaveCount(0);
            }
            finally {
                await c.close();
            }
        }
    });
});
