import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '@/lib/user-error';
import { AppointmentDetail } from './AppointmentDetail';
import type { AgendaItem } from './presentation';

const mocks = vi.hoisted(() => ({ decide: vi.fn(), slots: vi.fn(), refresh: vi.fn(), success: vi.fn(), error: vi.fn(), prefs: { lang: 'es' } }));
vi.mock('next/link', () => ({ default: ({ href, children, ...props }: { href: string; children: ReactNode }) => <a href={href} {...props}>{children}</a> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock('@/context/preferences', () => ({ usePreferences: () => mocks.prefs }));
vi.mock('@/actions/appointments', () => ({ updateAppointmentStatus: vi.fn(), rescheduleAppointment: vi.fn() }));
vi.mock('@/actions/appointment-requests', () => ({ decideAppointment: mocks.decide, getAppointmentProposalSlots: mocks.slots }));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));

const item: AgendaItem = { id: 'a1', title: 'Visita al taller · recepción', description: 'Ruido al frenar', startTime: '2026-12-07T15:00:00Z', endTime: '2026-12-07T15:30:00Z', status: 'PENDING_APPROVAL', source: 'wolf_chat', contact: { id: 'l1', name: 'Luis Prueba', phone: '+528123456789', email: null }, vehicle: { marca: 'Nissan', modelo: 'Sentra', placas: null } };
const request = { id: 'r1', version: 3, status: 'PENDING' as const, createdAt: '2026-12-04T12:00:00Z', inReview: false, whatsappAllowed: false, samePhone: false };
const show = (extra: Partial<typeof request> | { status: 'PROPOSED' } = {}, canAuthorize = true) => render(<AppointmentDetail item={item} timezone="America/Monterrey" workshop canQuote={false} request={{ ...request, ...extra }} canAuthorize={canAuthorize} />);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => { vi.clearAllMocks(); mocks.prefs.lang = 'es'; mocks.decide.mockResolvedValue({ success: true, status: 'APPROVED' }); });

describe('decidir una cita por autorizar', () => {
  it('no ofrece acciones de cita en firme y aclara que no está confirmada', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Falta tu autorización' })).toBeVisible();
    expect(screen.getByText(/la cita no está confirmada/)).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Cambiar estado' })).toBeNull();
    for (const name of ['Confirmar', 'Cancelar', 'Reprogramar']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it.each([['PENDING', /Todavía no está confirmada/, /solicitud de cita/], ['PROPOSED', /Quedará confirmada cuando la aceptes en el chat/, /otra hora/]] as const)('deja escribirle por WhatsApp a mano (%s) sin decir que está confirmada, aunque no pueda decidir', (status, ...texts) => {
    show({ status } as { status: 'PROPOSED' }, false);
    const url = new URL(screen.getByRole('link', { name: 'Escribir por WhatsApp' }).getAttribute('href')!);
    expect(url.pathname).toBe('/528123456789');
    for (const text of texts) expect(url.searchParams.get('text')).toMatch(text);
    expect(screen.getByText(/solo.*si vuelve a abrir el chat/)).toBeVisible();
  });

  it('WhatsApp y teléfono son los de esta solicitud, no los del contacto guardado', () => {
    render(<AppointmentDetail item={{ ...item, requester: { name: 'Ana Otra', phone: '+528199990000' } }} timezone="America/Monterrey" workshop canQuote={false} request={request} canAuthorize />);
    const url = new URL(screen.getByRole('link', { name: 'Escribir por WhatsApp' }).getAttribute('href')!);
    expect(url.pathname).toBe('/528199990000');
    expect(url.searchParams.get('text')).toContain('Hola Ana Otra');
    expect(screen.getByRole('link', { name: '+528199990000' })).toHaveAttribute('href', 'tel:+528199990000');
    expect(screen.getByText(/El contacto guardado tiene \+528123456789/)).toBeVisible();
  });

  it.each([['uncertain', /No sabemos si el último aviso/], ['rejected', /no salió/]] as const)('avisa al equipo de un aviso %s', (trouble, text) => {
    render(<AppointmentDetail item={{ ...item, status: 'CONFIRMED' }} timezone="America/Monterrey" workshop canQuote={false} noticeTrouble={trouble} />);
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });

  it('autorizar pide confirmación y un doble toque manda una sola decisión con la versión vista', async () => {
    let finish!: () => void;
    mocks.decide.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    show(); click('Autorizar');
    expect(mocks.decide).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveTextContent('Luis Prueba verá su cita confirmada');
    const yes = screen.getByRole('button', { name: 'Sí, autorizar' });
    act(() => { yes.click(); yes.click(); });
    expect(mocks.decide).toHaveBeenCalledTimes(1);
    expect(mocks.decide).toHaveBeenCalledWith({ requestId: 'r1', version: 3, decision: { type: 'approve' } });
    await act(async () => finish());
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled());
    expect(mocks.success).toHaveBeenCalledWith('Cita confirmada');
  });

  it('volver no decide nada', () => {
    show(); click('Rechazar'); click('Volver');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.decide).not.toHaveBeenCalled();
  });

  it('si alguien se adelantó lo explica y actualiza la pantalla', async () => {
    mocks.decide.mockRejectedValue(new UserError('Esta solicitud ya cambió. Revisa cómo quedó antes de decidir.'));
    show(); click('Rechazar'); click('Sí, rechazar');
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Esta solicitud ya cambió. Revisa cómo quedó antes de decidir.'));
    expect(mocks.refresh).toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it('propone solo un horario que devolvió el servidor', async () => {
    mocks.slots.mockResolvedValue(['2026-12-08T16:00:00.000Z', '2026-12-08T16:30:00.000Z']);
    show(); click('Proponer otra hora');
    expect(screen.getByRole('button', { name: 'Proponer esta hora' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Día'), { target: { value: '2026-12-08' } });
    fireEvent.click(await screen.findByRole('button', { name: '10:30 AM' }));
    expect(mocks.slots).toHaveBeenCalledWith({ requestId: 'r1', day: '2026-12-08' });
    await act(async () => click('Proponer esta hora'));
    expect(mocks.decide).toHaveBeenCalledWith({ requestId: 'r1', version: 3, decision: { type: 'propose', startsAt: '2026-12-08T16:30:00.000Z' } });
  });

  it('con otra hora propuesta no se puede autorizar por el cliente', () => {
    show({ status: 'PROPOSED' });
    expect(screen.getByRole('heading', { name: 'Falta que el cliente acepte' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeVisible();
  });

  it('sin permiso se ve el estado pero no los botones', () => {
    show({}, false);
    expect(screen.queryByRole('button', { name: 'Autorizar' })).toBeNull();
    expect(screen.getByText('Solo el dueño, un administrador o el gerente puede decidir.')).toBeVisible();
  });

  it('avisa del plazo vencido y del teléfono repetido, también en inglés', () => {
    mocks.prefs.lang = 'en'; show({ inReview: true, samePhone: true });
    expect(screen.getByRole('heading', { name: 'Waiting for your approval' })).toBeVisible();
    expect(screen.getByText(/still under review/)).toBeVisible();
    expect(screen.getByText(/Another contact already has this phone number/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Suggest another time' })).toBeVisible();
  });
});
