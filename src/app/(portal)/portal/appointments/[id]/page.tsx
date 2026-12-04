import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { requireModule } from '@/lib/modules';
import { prisma } from '@/lib/prisma';
import { getServerLang } from '@/lib/i18n-server';
import { getAppointmentDetail } from '@/lib/appointments/detail';
import { formatDateTimeInTz } from '@/lib/utils';
import { PageHeader } from '@/components/shared/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { AppointmentStatusSelect } from '@/components/portal/AppointmentStatusSelect';
import { RescheduleAppointmentDialog } from '@/components/portal/RescheduleAppointmentDialog';

export default async function AppointmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user.organizationId) return redirect('/login');
  const orgId = session.user.organizationId;
  await requireModule(orgId, 'CRM');
  const { id } = await params;
  const [appointment, org, lang] = await Promise.all([
    getAppointmentDetail(orgId, id),
    prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { timezone: true } }),
    getServerLang(),
  ]);
  if (!appointment) return notFound();
  const es = lang === 'es';
  const source = appointment.source === 'wolf_web' ? (es ? 'Web del taller' : 'Workshop website') : appointment.source === 'wolf_smartcard' ? 'SmartCard' : appointment.source;
  const contact = appointment.contact;
  const isArrival = ['wolf_web', 'wolf_smartcard'].includes(appointment.source ?? '');
  const vehicleLabels: Record<string, string> = {marca:es?'Marca':'Make',modelo:es?'Modelo':'Model',placas:es?'Placas':'License plate'};
  return <div className="space-y-5">
    <Link href="/portal/appointments" className="inline-block py-2 text-sm text-brand-600 hover:underline">← {es ? 'Volver a Citas' : 'Back to appointments'}</Link>
    <PageHeader title={appointment.title} description={es ? 'Detalle de la cita' : 'Appointment details'} />
    <Card><CardContent className="space-y-5 pt-6">
      <div className="flex flex-wrap items-center gap-3"><AppointmentStatusSelect appointmentId={appointment.id} currentStatus={appointment.status} />
        {['SCHEDULED','CONFIRMED'].includes(appointment.status) && <RescheduleAppointmentDialog appointmentId={appointment.id} currentStart={appointment.startTime} currentEnd={appointment.endTime} />}
      </div>
      <dl className="grid gap-5 text-sm sm:grid-cols-2">
        <div><dt className="text-slate-500">{es ? 'Llegada / inicio' : 'Arrival / start'}</dt><dd>{formatDateTimeInTz(appointment.startTime, org.timezone, lang)}</dd></div>
        <div><dt className="text-slate-500">{isArrival ? (es ? 'Fin de la ventana de recepción' : 'End of reception window') : (es ? 'Fin' : 'End')}</dt><dd>{formatDateTimeInTz(appointment.endTime, org.timezone, lang)}</dd></div>
        {source && <div><dt className="text-slate-500">{es ? 'Origen' : 'Source'}</dt><dd>{source}</dd></div>}
        <div><dt className="text-slate-500">{es ? 'Cliente / contacto' : 'Customer / contact'}</dt><dd className="break-words">{contact?.name || (es ? 'Sin contacto vinculado' : 'No linked contact')}</dd></div>
        {contact?.phone && <div><dt className="text-slate-500">{es ? 'Teléfono / WhatsApp' : 'Phone / WhatsApp'}</dt><dd><a className="underline" href={`tel:${contact.phone.replace(/[^+\d]/g,'')}`}>{contact.phone}</a></dd></div>}
        {contact?.email && <div><dt className="text-slate-500">Email</dt><dd className="break-all">{contact.email}</dd></div>}
        {Object.entries(appointment.vehicle).map(([key,value]) => value && <div key={key}><dt className="text-slate-500">{vehicleLabels[key]}</dt><dd className="break-words">{value}</dd></div>)}
      </dl>
      {appointment.description && <section className="border-t pt-5"><h2 className="mb-2 font-semibold">{es ? 'Motivo y datos enviados' : 'Reason and submitted details'}</h2><p className="whitespace-pre-wrap break-words text-sm">{appointment.description}</p></section>}
    </CardContent></Card>
  </div>;
}
