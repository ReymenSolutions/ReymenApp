import { defineConfig } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import base from './playwright.config';
import { assertFiscalDisposable, FISCAL_BROWSER_ORG } from './scripts/fixtures/workshop-fiscal-e2e';
assertFiscalDisposable();
const port = Number(process.env.FISCAL_E2E_PORT ?? 3107);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error('Invalid local fiscal test port.');
const url = `http://127.0.0.1:${port}`;
export default defineConfig({ ...base,
    testMatch: 'workshop-fiscal.spec.ts',
    workers: 1,
    retries: 0,
    use: { ...base.use, baseURL: url, trace: 'off' },
    webServer: { command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`, url, timeout: 120000, reuseExistingServer: false, env: {
        // Sin asociaciones PAC heredadas / Never inherit PAC issuer bindings.
        WORKSHOP_FISCAL_SANDBOX_ISSUERS: '[]',
        NEXT_TELEMETRY_DISABLED: '1',
        DATABASE_URL: process.env.DATABASE_URL!, AUTH_SECRET: randomBytes(32).toString('hex'), AUTH_TRUST_HOST: 'true', NEXTAUTH_URL: url, NEXT_PUBLIC_APP_URL: url, WORKSHOP_FISCAL_SANDBOX_ENABLED: 'true', WORKSHOP_FISCAL_WOLF_ORG_ID: FISCAL_BROWSER_ORG, WORKSHOP_FISCAL_ENCRYPTION_KEY: randomBytes(32).toString('hex'), WORKSHOP_FISCAL_SHARE_KEY: randomBytes(32).toString('hex') } },
});
