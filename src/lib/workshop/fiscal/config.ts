import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { FiscalActor } from './service';
import { receiverSchema } from './security';
import { defaultsSchema } from './snapshot';
export const configSchema = receiverSchema.omit({ usoCfdiDefault: true }).extend({ serie: z.string().regex(/^[A-Z0-9-]{1,25}$/), folioSiguiente: z.coerce.number().int().min(1).max(2147483646), providerOrganizationId: z.string().regex(/^[a-zA-Z0-9_-]{5,100}$/), credentialEnvRef: z.string().regex(/^FACTURAPI_TEST_KEY_[A-Z0-9_]+$/), defaults: defaultsSchema, activo: z.boolean() });
export async function saveIssuerConfiguration(db: PrismaClient, actor: FiscalActor, input: unknown) {
    const d = configSchema.parse(input);
    await db.$transaction(async (tx) => {
        // Serialize config writers without locking Organization against invoice FK inserts.
        await tx.$executeRaw `SELECT pg_advisory_xact_lock(hashtext(${actor.organizationId + ':fiscal:' + d.rfc}))`;
        let prior = await tx.organizationFiscalConfig.findUnique({ where: { organizationId_rfc: { organizationId: actor.organizationId, rfc: d.rfc } } });
        if (prior) {
            await tx.$queryRaw `SELECT id FROM "OrganizationFiscalConfig" WHERE id=${prior.id} AND "organizationId"=${actor.organizationId} FOR UPDATE`;
            prior = await tx.organizationFiscalConfig.findUniqueOrThrow({ where: { id: prior.id } });
            const count = await tx.workshopInvoice.count({ where: { organizationId: actor.organizationId, fiscalConfigId: prior.id } });
            if (count && (prior.serie !== d.serie || prior.folioSiguiente !== d.folioSiguiente))
                throw Error('El emisor tiene folios reservados. No cambies serie ni siguiente folio.');
            const identityChanged = prior.providerOrganizationId !== d.providerOrganizationId || prior.credentialEnvRef !== d.credentialEnvRef;
            if (identityChanged && await tx.workshopInvoice.count({ where: { organizationId: actor.organizationId, fiscalConfigId: prior.id, OR: [{ estado: { not: 'BORRADOR' } }, { providerId: { not: null } }, { uuid: { not: null } }, {events:{some:{tipo:{notIn:['BORRADOR','CORRECCION']}}}}] } }))
                throw Error('No cambies la identidad PAC de un emisor con intentos de emisión. Primero concilia los resultados existentes.');
        }
        await tx.organizationFiscalConfig.upsert({ where: { organizationId_rfc: { organizationId: actor.organizationId, rfc: d.rfc } }, create: { organizationId: actor.organizationId, ...d }, update: d });
        await tx.auditLog.create({ data: { organizationId: actor.organizationId, userId: actor.userId, action: 'workshop.fiscal.config', resource: 'OrganizationFiscalConfig', metadata: { rfc: d.rfc, environment: 'sandbox' } } });
    });
}
