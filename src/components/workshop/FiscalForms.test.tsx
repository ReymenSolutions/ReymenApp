import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
const mock = vi.hoisted(() => ({ prepare: vi.fn(), stamp: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mock.push, refresh: mock.refresh }) }));
vi.mock('@/actions/workshop-fiscal', () => ({ prepareFiscalInvoice: mock.prepare, stampFiscalInvoice: mock.stamp }));
import { FiscalPrepare, FiscalActions } from './FiscalForms';
afterEach(() => vi.clearAllMocks());
it('keeps entered fiscal data on a correctable rejection and supports retry', async () => {
    mock.prepare.mockResolvedValueOnce({ ok: false, error: 'Revisa CP fiscal' }).mockResolvedValueOnce({ ok: true, value: 'invoice' });
    render(<FiscalPrepare orderId="order" configs={[{ id: 'issuer', rfc: 'EKU9003173C9' }]} receiver={{ rfc: 'AAA010101AAA', nombre: 'Cliente', regimenFiscal: '601', cpFiscal: '64000', usoCfdiDefault: 'G03' }}/>);
    fireEvent.change(screen.getByLabelText('CP fiscal'), { target: { value: '64001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preparar vista previa' }));
    await screen.findByText('Revisa CP fiscal');
    expect(screen.getByLabelText('CP fiscal')).toHaveValue('64001');
    expect(screen.getByLabelText('Nombre / razón social')).toHaveValue('Cliente');
    await waitFor(() => expect(screen.getByRole('button', {name:'Preparar vista previa'})).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Preparar vista previa' }));
    await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/portal/workshop/invoices?invoiceId=invoice'));
});
it('requires explicit preview confirmation before any sandbox issuance', () => { render(<FiscalActions id="invoice" state="BORRADOR" revision={1}/>); expect(screen.getByRole('button', { name: 'Timbrar en sandbox' })).toBeDisabled(); expect(mock.stamp).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('checkbox')); expect(screen.getByRole('button', { name: 'Timbrar en sandbox' })).toBeEnabled(); });

it('muestra en inglés el formulario y los errores de acceso fiscal', async () => {
    mock.prepare.mockResolvedValueOnce({ ok: false, error: 'Se requiere un Owner activo de esta organización.' });
    render(<FiscalPrepare es={false} orderId="order" configs={[{ id: 'issuer', rfc: 'test' }]}
        receiver={{ rfc: '', nombre: '', regimenFiscal: '', cpFiscal: '', usoCfdiDefault: '' }}/>);
    expect(screen.getByLabelText('Tax postal code')).toBeRequired();
    fireEvent.submit(screen.getByRole('button', { name: 'Prepare preview' }).closest('form')!);
    expect(await screen.findByText('An active owner of this organization is required.')).toBeVisible();
});
