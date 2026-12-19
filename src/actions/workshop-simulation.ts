'use server';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { fiscalAccess } from '@/lib/workshop/fiscal/access';
import { simulate, SimulationError, type SimulationInput } from '@/lib/workshop/fiscal/simulation';
import { UserError } from '@/lib/user-error';

export async function simulateWorkshopDocument(input: SimulationInput, revision?: string) {
    try {
        const actor = await fiscalAccess();
        const result = await simulate(prisma, actor, input, revision);
        if (result.id) revalidatePath('/portal/workshop/invoices');
        return { ok: true as const, result };
    } catch (error) {
        const message = error instanceof SimulationError || error instanceof UserError ? error.message :
            'Revisa la orden, el emisor, los cobros y los documentos relacionados.';
        return { ok: false as const, message };
    }
}
