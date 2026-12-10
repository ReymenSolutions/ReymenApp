/** Read-only local/deployment preflight. Outputs names and instructions, never secret values. */
import { PrismaClient } from '@prisma/client';
import { fiscalEnvironmentReadiness, type FiscalReadinessCheck } from '../src/lib/workshop/fiscal/readiness';
import { assertIssuerBinding } from '../src/lib/workshop/fiscal/binding';
async function main() {
    const checks = fiscalEnvironmentReadiness(process.env);
    if (process.argv.includes('--database')) {
        const db = new PrismaClient();
        try {
            const orgId = process.env.WORKSHOP_FISCAL_WOLF_ORG_ID;
            const org = orgId ? await db.organization.findFirst({ where: { id: orgId, slug: 'taller-wolf', isActive: true }, select: { id: true } }) : null;
            checks.push({ name: 'database_pilot', ok: !!org, instruction: 'Verifica que Wolf exista activo con el ID/slug correctos. No se crea ni modifica ningún registro.' });
            if (org) {
                const modules = await db.organizationModule.count({ where: { organizationId: org.id, module: 'WORKSHOP', status: 'ACTIVE' } });
                checks.push({ name: 'database_modules', ok: modules === 1, instruction: 'Se requiere WORKSHOP activo; los receptores reutilizan los registros Customer del CRM.' });
                const configs = await db.organizationFiscalConfig.findMany({ where: { organizationId: org.id, activo: true }, select: { organizationId: true, rfc: true, pacEnvironment: true, providerOrganizationId: true, credentialEnvRef: true } });
                let matched = configs.length > 0;
                for (const c of configs) {
                    try {
                        assertIssuerBinding(c);
                        if (c.pacEnvironment !== 'sandbox')
                            matched = false;
                    }
                    catch {
                        matched = false;
                    }
                }
                checks.push({ name: 'database_issuers', ok: matched, instruction: 'Configura al menos un emisor sandbox activo y comprueba su asociación en el servidor.' });
            }
        }
        catch {
            checks.push({ name: 'database_access', ok: false, instruction: 'Revisa conexión y migración fiscal de esta base; no se imprime la URL ni el error del motor.' });
        }
        finally {
            await db.$disconnect();
        }
    }
    for (const check of checks)
        console.log(`${check.ok ? 'OK' : 'BLOQUEADO'} ${check.name}${check.ok ? '' : ': ' + check.instruction}`);
    const blocked = checks.filter((c: FiscalReadinessCheck) => !c.ok).length;
    console.log(blocked ? `Faltan ${blocked} condiciones. No se emitieron solicitudes al PAC ni cambios de datos.` : 'Preflight local correcto. Falta validar la integración contra el PAC sandbox; este reporte no acredita timbrado.');
    if (blocked)
        process.exitCode = 1;
}
main().catch(() => { console.error('No se completó el preflight fiscal; revisa el entorno sin compartir secretos.'); process.exitCode = 1; });
