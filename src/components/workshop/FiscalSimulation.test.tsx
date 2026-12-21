import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { FiscalSimulation } from './FiscalSimulation';

const mock = vi.hoisted(() => ({ run: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mock.refresh }) }));
vi.mock('@/actions/workshop-simulation', () => ({ simulateWorkshopDocument: mock.run }));
vi.mock('@/actions/workshop-fiscal', () => ({}));

it('exige una vista previa nueva al cambiar el corte y confirma la revisión mostrada', async () => {
    const result = { revision: 'primera', summary: JSON.stringify({ documento: { periodo: '2026-01-02', iva: '16.00' } }) };
    mock.run.mockResolvedValueOnce({ ok: true, result })
        .mockResolvedValueOnce({ ok: true, result: { ...result, revision: 'segunda' } })
        .mockResolvedValueOnce({ ok: true, result: { ...result, id: 'simulada' } });
    render(<FiscalSimulation es={false} configs={[{ id: 'issuer', rfc: 'test' }]} payments={[]}
        receiver={{ rfc: 'XAXX010101000', nombre: 'PUBLICO EN GENERAL', cpFiscal: '64000', regimenFiscal: '616', usoCfdiDefault: 'S01' }}/>);
    fireEvent.click(screen.getByText('Simulate daily global invoice'));
    const date = screen.getByLabelText('Delivery day in workshop time');
    fireEvent.change(date, { target: { value: '2026-01-02' } });
    fireEvent.click(screen.getByText('Preview simulation'));
    expect(await screen.findByText('VAT', {}, { timeout: 5000 })).toBeVisible();
    expect(mock.run).toHaveBeenCalledWith(expect.objectContaining({ kind: 'GLOBAL', day: '2026-01-02' }), undefined);
    fireEvent.change(date, { target: { value: '2026-01-03' } });
    expect(screen.queryByText('Confirm simulation')).toBeNull();
    fireEvent.click(screen.getByText('Preview simulation'));
    // El botón sigue bloqueado mientras termina la vista previa; un clic antes de tiempo se ignora.
    const confirm = await screen.findByText('Confirm simulation', {}, { timeout: 5000 });
    await waitFor(() => expect(confirm).toBeEnabled(), { timeout: 5000 });
    fireEvent.click(confirm);
    expect(await screen.findByText(/Simulation saved/, {}, { timeout: 5000 })).toBeVisible();
    expect(mock.run).toHaveBeenLastCalledWith(expect.objectContaining({ day: '2026-01-03' }), 'segunda');
});
