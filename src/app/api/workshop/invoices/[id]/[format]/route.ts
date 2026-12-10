import { fiscalAccess } from '@/lib/workshop/fiscal/access';
import { verifyFiscalFile } from '@/lib/workshop/fiscal/share';
import { prisma } from '@/lib/prisma';
import { hasModule } from '@/lib/modules';
export const runtime = 'nodejs';
export async function GET(request: Request, { params }: {
    params: Promise<{
        id: string;
        format: string;
    }>;
}) {
    const { id, format } = await params;
    if (!['pdf', 'xml'].includes(format))
        return new Response(null, { status: 404 });
    const url = new URL(request.url), token = url.searchParams.get('token');
    let orgId: string;
    try {
        if (token) {
            orgId = process.env.WORKSHOP_FISCAL_WOLF_ORG_ID ?? '';
            if (process.env.WORKSHOP_FISCAL_SANDBOX_ENABLED !== 'true' || !orgId || !verifyFiscalFile(token, { organizationId: orgId, invoiceId: id, format: format as 'xml' | 'pdf' }) || !await hasModule(orgId, 'WORKSHOP') || !await prisma.organization.count({ where: { id: orgId, slug: 'taller-wolf', isActive: true } }))
                return new Response(null, { status: 404 });
        }
        else {
            orgId = (await fiscalAccess()).organizationId;
        }
    }
    catch {
        return new Response(null, { status: 404 });
    }
    const row = await prisma.workshopInvoice.findFirst({ where: { id, organizationId: orgId, estado: { in: ['TIMBRADA', 'CANCELADA', 'CANCELACION_PENDIENTE'] } }, select: { xmlBytes: true, pdfBytes: true, folio: true, serie: true } });
    const bytes = format === 'xml' ? row?.xmlBytes : row?.pdfBytes;
    if (!bytes)
        return new Response(null, { status: 404 });
    return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': format === 'xml' ? 'application/xml' : 'application/pdf', 'Content-Disposition': `attachment; filename="factura-${row!.folio}.${format}"`, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' } });
}
