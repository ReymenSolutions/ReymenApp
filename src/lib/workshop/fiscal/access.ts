import { auth } from '@/lib/auth';
import { assertModuleEnabled } from '@/lib/modules';
import { prisma } from '@/lib/prisma';
import { UserError } from '@/lib/user-error';
export async function fiscalAccess() {
    const session = await auth();
    const orgId = session?.user.organizationId;
    if (!orgId || session.user.role !== 'OWNER')
        throw new UserError('Facturación disponible solo para Owner.');
    await assertModuleEnabled(orgId, 'WORKSHOP');
    if (process.env.WORKSHOP_FISCAL_SANDBOX_ENABLED !== 'true' || !process.env.WORKSHOP_FISCAL_WOLF_ORG_ID || orgId !== process.env.WORKSHOP_FISCAL_WOLF_ORG_ID)
        throw new UserError('Facturación sandbox no habilitada para esta organización.');
    const org = await prisma.organization.findFirst({ where: { id: orgId, slug: 'taller-wolf', isActive: true }, select: { id: true } });
    if (!org)
        throw new UserError('Organización fiscal no disponible.');
    return { organizationId: orgId, userId: session.user.id };
}
