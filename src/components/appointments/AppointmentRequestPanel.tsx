'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/context/preferences';
import { decideAppointment, getAppointmentProposalSlots } from '@/actions/appointment-requests';
import { getErrorMessage } from '@/lib/user-error';
import type { StaffRequestView } from '@/lib/workshop/appointment-requests';
import { appointmentWhatsapp, clock, dayKey, timeRange, type AgendaItem } from './presentation';
import s from './appointments.module.css';

type Step = 'approve' | 'reject' | 'propose';

/** Decisión sobre una cita que pidió el cliente. Cada acción se confirma y viaja con la versión que se está viendo. */
export function AppointmentRequestPanel({ item, request, timezone, canAuthorize }: { item: AgendaItem; request: StaffRequestView; timezone: string; canAuthorize: boolean }) {
  const { lang } = usePreferences(); const es = lang === 'es';
  const router = useRouter();
  const [step, setStep] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  // El estado tarda un render en deshabilitar el botón; la referencia frena el segundo toque de inmediato.
  const locked = useRef(false);
  const [day, setDay] = useState(''), [slots, setSlots] = useState<string[] | null>(null), [slot, setSlot] = useState(''), [loadError, setLoadError] = useState('');
  const loading = useRef(0);
  const waiting = request.status === 'PROPOSED';
  const date = (iso: string) => new Intl.DateTimeFormat(es ? 'es-MX' : 'en-US', { timeZone: timezone, dateStyle: 'full' }).format(new Date(iso));
  const when = `${date(item.startTime)}, ${timeRange(item, timezone)}`;
  const whatsapp = appointmentWhatsapp(item, timezone, es, request.status);
  const who = item.requester?.name || item.contact?.name || (es ? 'El cliente' : 'The customer');

  const open = (next: Step) => { setStep(next); setDay(''); setSlots(null); setSlot(''); setLoadError(''); };
  async function loadSlots(value: string) {
    const turn = ++loading.current;
    setDay(value); setSlot(''); setSlots(null); setLoadError('');
    if (!value) return;
    try {
      const free = await getAppointmentProposalSlots({ requestId: request.id, day: value });
      if (turn === loading.current) setSlots(free);
    } catch (error) {
      if (turn === loading.current) setLoadError(getErrorMessage(error, es ? 'No se pudieron consultar los horarios' : 'Could not load available times'));
    }
  }
  async function confirm() {
    if (locked.current || !step || (step === 'propose' && !slot)) return;
    locked.current = true; setBusy(true);
    try {
      await decideAppointment({ requestId: request.id, version: request.version, decision: step === 'propose' ? { type: 'propose', startsAt: slot } : { type: step } });
      setStep(null);
      router.refresh();
      toast.success({ approve: es ? 'Cita confirmada' : 'Appointment confirmed', reject: es ? 'Solicitud rechazada' : 'Request declined', propose: es ? 'Propuesta guardada; falta que el cliente la acepte' : 'Suggestion saved; the customer still has to accept it' }[step]);
    } catch (error) {
      // Si alguien se adelantó, se muestra cómo quedó.
      router.refresh();
      toast.error(getErrorMessage(error, es ? 'No se pudo guardar la decisión' : 'Could not save the decision'));
    } finally { locked.current = false; setBusy(false); }
  }

  const copy = {
    approve: { title: es ? '¿Autorizar esta cita?' : 'Approve this appointment?', text: es ? `${who} verá su cita confirmada para el ${when}.` : `${who} will see the appointment confirmed for ${when}.`, action: es ? 'Sí, autorizar' : 'Yes, approve' },
    reject: { title: es ? '¿Rechazar esta solicitud?' : 'Decline this request?', text: es ? `Se libera el horario del ${when} y ${who} verá que no pueden recibirlo. No se puede deshacer.` : `The time on ${when} will be released and ${who} will see that the shop can’t take it. This can’t be undone.`, action: es ? 'Sí, rechazar' : 'Yes, decline' },
    propose: { title: es ? 'Proponer otra hora' : 'Suggest another time', text: es ? `Ahora tiene apartado el ${when}. Al proponer, se aparta la hora nueva y se libera esta. Quedará confirmada cuando el cliente la acepte.` : `${when} is currently held. Suggesting a new time holds it and releases this one. It will be confirmed once the customer accepts.`, action: es ? 'Proponer esta hora' : 'Suggest this time' },
  };

  return <section className={`${s.card} ${s.request}`} aria-labelledby="appointment-request-title">
    <h2 id="appointment-request-title">{waiting ? (es ? 'Falta que el cliente acepte' : 'Waiting for the customer') : (es ? 'Falta tu autorización' : 'Waiting for your approval')}</h2>
    <p>{waiting ? (es ? 'Le propusiste esta hora. Está apartada, pero la cita no está confirmada.' : 'You suggested this time. It is held, but the appointment is not confirmed.') : (es ? 'El cliente pidió este horario. Está apartado, pero la cita no está confirmada.' : 'The customer requested this time. It is held, but the appointment is not confirmed.')}</p>
    {request.inReview && !waiting && <p className={s.warning}>{es ? 'Ya pasó el tiempo de respuesta: al cliente se le avisó que sigue en revisión.' : 'The response time has passed: the customer was told it is still under review.'}</p>}
    {request.samePhone && <p className={s.warning}>{es ? 'Ya hay otro contacto con este teléfono. Revisa si es la misma persona.' : 'Another contact already has this phone number. Check whether it is the same person.'}</p>}
    <p className={s.warning}>{waiting ? (es ? 'El cliente solo ve la propuesta si vuelve a abrir el chat del sitio. Avísale por WhatsApp para que la acepte ahí.' : 'The customer only sees the suggestion if they open the website chat again. Message them on WhatsApp so they accept it there.') : (es ? 'El cliente verá tu respuesta solo si vuelve a abrir el chat del sitio. Después de decidir, avísale por WhatsApp.' : 'The customer will see your answer only if they open the website chat again. After you decide, message them on WhatsApp.')}</p>
    {whatsapp ? <a className={s.secondary} href={whatsapp} target="_blank" rel="noopener noreferrer">{es ? 'Escribir por WhatsApp' : 'Message on WhatsApp'}</a> : <p className={s.muted}>{es ? 'No hay un teléfono válido para escribirle.' : 'There is no valid phone number to message.'}</p>}
    {canAuthorize ? <div className={s.requestActions}>
      {!waiting && <button className={s.primary} disabled={busy} onClick={() => open('approve')}>{es ? 'Autorizar' : 'Approve'}</button>}
      <button className={s.secondary} disabled={busy} onClick={() => open('propose')}>{es ? 'Proponer otra hora' : 'Suggest another time'}</button>
      <button className={s.secondary} disabled={busy} onClick={() => open('reject')}>{es ? 'Rechazar' : 'Decline'}</button>
    </div> : <p className={s.muted}>{es ? 'Solo el dueño, un administrador o el gerente puede decidir.' : 'Only the owner, an administrator or the manager can decide.'}</p>}

    <Dialog open={!!step} onOpenChange={(value) => { if (!value && !locked.current) setStep(null); }}>
      {step && <DialogContent>
        <DialogHeader><DialogTitle>{copy[step].title}</DialogTitle><DialogDescription>{copy[step].text}</DialogDescription></DialogHeader>
        {step === 'propose' && <div className="space-y-3 py-2">
          <label className="block text-sm font-medium">{es ? 'Día' : 'Day'}
            <input type="date" className="mt-1 block min-h-11 w-full rounded-md border border-slate-300 px-3 text-base" min={dayKey(new Date(), timezone)} value={day} onChange={(e) => loadSlots(e.target.value)} />
          </label>
          <div role="status" className="text-sm text-slate-500">{loadError || (day && slots === null ? (es ? 'Consultando horarios…' : 'Loading times…') : slots?.length === 0 ? (es ? 'No hay horarios libres ese día. Prueba otro.' : 'No times are available that day. Try another.') : '')}</div>
          {!!slots?.length && <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto" role="group" aria-label={es ? 'Horarios libres' : 'Available times'}>
            {slots.map((value) => <button key={value} type="button" aria-pressed={slot === value} onClick={() => setSlot(value)} className={`min-h-11 rounded-md border px-2 text-sm ${slot === value ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300'}`}>{clock(value, timezone)}</button>)}
          </div>}
        </div>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setStep(null)}>{es ? 'Volver' : 'Back'}</Button>
          <Button type="button" variant={step === 'reject' ? 'destructive' : 'default'} disabled={busy || (step === 'propose' && !slot)} onClick={confirm}>{busy ? (es ? 'Guardando…' : 'Saving…') : copy[step].action}</Button>
        </DialogFooter>
      </DialogContent>}
    </Dialog>
  </section>;
}
