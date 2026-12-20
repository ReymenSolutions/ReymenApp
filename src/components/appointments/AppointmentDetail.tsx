'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AppointmentStatus } from '@prisma/client';
import { toast } from 'sonner';
import { usePreferences } from '@/context/preferences';
import { AppointmentStatusSelect } from '@/components/portal/AppointmentStatusSelect';
import { RescheduleAppointmentDialog } from '@/components/portal/RescheduleAppointmentDialog';
import { updateAppointmentStatus } from '@/actions/appointments';
import { getErrorMessage } from '@/lib/user-error';
import type { StaffRequestView } from '@/lib/workshop/appointment-requests';
import { AppointmentRequestPanel } from './AppointmentRequestPanel';
import { ARRIVAL_NOTICE, clock, isArrival, isIncomplete, reason, remindCustomerText, sourceLabel, statusLabel, timeRange, appointmentWhatsapp, dayKey, type AgendaItem } from './presentation';
import s from './appointments.module.css';
export function AppointmentDetail({item,timezone,workshop,canQuote,request=null,canAuthorize=false,noticeTrouble=null}:{item:AgendaItem;timezone:string;workshop:boolean;canQuote:boolean;request?:StaffRequestView|null;canAuthorize?:boolean;noticeTrouble?:'uncertain'|'rejected'|null}) {
  const {lang}=usePreferences();const es=lang==='es';const router=useRouter();
  const [status,setStatus]=useState(item.status),[busy,setBusy]=useState(false);
  const update=(value:AppointmentStatus)=>{setStatus(value);router.refresh();};
  async function change(value:AppointmentStatus) {
    if (busy) return;
    const cancel=value==="CANCELLED";
    if (cancel && !window.confirm([
      es?"¿Cancelar esta cita?":"Cancel this appointment?", date, timeRange(item,timezone),
      item.contact?.name || item.title,
      workshop ? [car,item.vehicle.placas].filter(Boolean).join(" · ") || (es?"Auto sin especificar":"Vehicle unspecified") : ""
    ].filter(Boolean).join("\n"))) return;
    setBusy(true);
    try {
      const result=cancel ? await updateAppointmentStatus(item.id,value,{status,startTime:item.startTime,endTime:item.endTime})
        : await updateAppointmentStatus(item.id,value);
      update(value);
      toast.success(es?'Estado actualizado':'Status updated',result?.remindCustomer?{description:remindCustomerText(es),duration:10000}:undefined);
    } catch(error) {
      if (cancel) router.refresh();
      toast.error(getErrorMessage(error,es?'No se pudo actualizar':'Could not update'));
    } finally { setBusy(false); }
  }
  const car=[item.vehicle.marca,item.vehicle.modelo].filter(Boolean).join(' '),missing=isIncomplete(item),motivo=reason(item);
  const arrival=isArrival(item);
  const date=new Intl.DateTimeFormat(es?'es-MX':'en-US',{timeZone:timezone,dateStyle:'full'}).format(new Date(item.startTime));
  const whatsapp=appointmentWhatsapp(item,timezone,es);
  const phone=item.requester?.phone??item.contact?.phone,otherPhone=item.requester&&item.contact?.phone&&item.contact.phone!==item.requester.phone?item.contact.phone:null;
  const crossesDay=dayKey(item.startTime,timezone)!==dayKey(item.endTime,timezone);
  const endDate=new Intl.DateTimeFormat(es?'es-MX':'en-US',{timeZone:timezone,dateStyle:'medium'}).format(new Date(item.endTime));
  const active=['SCHEDULED','CONFIRMED'].includes(status);
  const pending=status==='PENDING_APPROVAL';
  return <div className={`${s.root} ${s.detail}`}>
    <div className={s.header}><Link className={s.back} href="/portal/appointments">← {es?'Agenda':'Appointments'}</Link></div>
    <h1>{item.title}</h1><p className={s.subtitle}>{es?'Detalle de la cita':'Appointment details'}</p>
    <section className={s.hero}><span className={s.status}>{statusLabel(status,es)}</span><h2 className={s.heroTime}>{timeRange(item,timezone)}</h2><p className={s.heroDate}>{date}</p><div className={s.heroLine}><span>{arrival?(es?'Llegada':'Arrival'):(es?'Inicio':'Start')} {clock(item.startTime,timezone)}</span><span>→</span><span>{arrival?(es?'Fin de recepción':'End of reception'):(es?'Fin':'End')} {clock(item.endTime,timezone)}{crossesDay?` · ${endDate}`:''}</span></div></section>
    {noticeTrouble&&<p className={s.warning} role="status">{noticeTrouble==='uncertain'?(es?'No sabemos si el último aviso de WhatsApp le llegó al cliente. Escríbele para confirmarlo.':'We don’t know whether the last WhatsApp update reached the customer. Message them to confirm.'):(es?'El último aviso de WhatsApp no salió. Escríbele tú al cliente.':'The last WhatsApp update was not sent. Message the customer yourself.')}</p>}
    {pending&&(request?<AppointmentRequestPanel item={item} request={request} timezone={timezone} canAuthorize={canAuthorize}/>:<section className={s.card}><h2>{es?'Esta cita no está confirmada':'This appointment is not confirmed'}</h2></section>)}
    {workshop&&(car?<section className={s.carBanner}><p className={s.label}>{es?'Auto':'Vehicle'}</p><h2 className={s.carName}>{car}</h2><div className={s.carBottom}>{item.contact?.name&&<p>{item.contact.name}</p>}{item.vehicle.placas&&<span className={s.plate}>{item.vehicle.placas}</span>}</div>{missing&&<p className={s.warning}>{es?'Datos incompletos':'Incomplete details'}</p>}</section>:<section className={s.missing}><h2>{es?'Auto no especificado':'Vehicle not specified'}</h2><p>{es?'Los datos del auto son opcionales en la web. Se pueden completar al recibirlo.':'Vehicle details are optional online and can be completed at reception.'}</p>{item.vehicle.placas&&<p><span className={s.plate}>{item.vehicle.placas}</span></p>}{workshop&&<Link className={s.primary} href="/portal/workshop?tab=vehicles">{es?'Abrir registro de vehículos':'Open vehicle registry'}</Link>}</section>)}
    {(!workshop||!car)&&item.contact?.name&&<section className={s.card} style={{marginBottom:16}}><p className={s.label}>{es?'Cliente':'Customer'}</p><strong>{item.contact.name}</strong></section>}
    <div className={s.dataGrid}>
      {phone&&<section className={s.card}><p className={s.label}>{es?'Teléfono / WhatsApp':'Phone / WhatsApp'}</p><a href={`tel:${phone.replace(/[^+\d]/g,'')}`}>{phone}</a>{otherPhone&&<p className={s.muted}>{es?`Es el que dejó al pedir esta cita. El contacto guardado tiene ${otherPhone}.`:`This is the number given for this appointment. The saved contact has ${otherPhone}.`}</p>}</section>}
      {sourceLabel(item.source,es)&&<section className={s.card}><p className={s.label}>{es?'Origen':'Source'}</p><strong>{sourceLabel(item.source,es)}</strong></section>}
      {item.contact?.email&&<section className={s.card}><p className={s.label}>Email</p><strong>{item.contact.email}</strong></section>}
    </div>
    <section className={`${s.card} ${s.reason}`}><h2 className={s.label}>{es?'Motivo':'Reason'}{!motivo?` · ${es?'Sin descripción':'No description'}`:''}</h2><p>{motivo|| (es?'El cliente no describió qué necesita su auto.':'The customer did not describe what their vehicle needs.')}</p>{arrival&&item.description?.includes(ARRIVAL_NOTICE)&&<p className={s.muted}>{ARRIVAL_NOTICE}</p>}</section>
    {!pending&&<><div className={s.stateRow}><span>{es?'Cambiar estado':'Change status'}</span><AppointmentStatusSelect onCancel={active?()=>change("CANCELLED"):undefined} key={`${item.id}:${status}`} appointmentId={item.id} currentStatus={status} onStatusChange={update} disabled={busy} onPendingChange={setBusy}/></div>
    <section className={s.actions} data-appointment-id={item.id} aria-label={es?`Acciones de la cita de ${item.contact?.name||item.title}`:`Actions for ${item.contact?.name||item.title}`}><h2>{es?'Acciones de esta cita':'Appointment actions'}</h2><p className={s.actionContext}>{item.contact?.name||item.title} · {date} · {timeRange(item,timezone)}</p>{item.source==='wolf_chat'&&active&&<p className={s.warning}>{es?'Se pidió en el chat del sitio. Si la cambias o la cancelas: ':'Requested in the website chat. If you change or cancel it: '}{remindCustomerText(es)}</p>}<div className={s.actionPrimary}><button className={s.primary} disabled={busy||status!=='SCHEDULED'} onClick={()=>change('CONFIRMED')}>{status==='CONFIRMED'?(es?'Confirmada':'Confirmed'):(es?'Confirmar':'Confirm')}</button>{whatsapp?<a className={s.secondary} href={whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a>:<button className={s.secondary} disabled title={es?'No hay un teléfono válido para contactar':'No valid contact phone'}>WhatsApp</button>}</div><div className={s.actionSecondary}>{active&&<RescheduleAppointmentDialog disabled={busy} timezone={timezone} appointmentId={item.id} currentStart={new Date(item.startTime)} currentEnd={new Date(item.endTime)} triggerLabel={es?'Reprogramar':'Reschedule'}/>}{active&&<button disabled={busy} onClick={()=>change('CANCELLED')}>{es?'Cancelar':'Cancel'}</button>}{workshop&&canQuote&&<Link href="/portal/workshop/quotes/new">{es?'Nueva cotización':'New quote'}</Link>}</div>{workshop&&canQuote&&<p className={s.shortcutNote}>{es?'La cotización se crea en el flujo de Talleres, seleccionando el vehículo.':'The quote is created in the Workshop flow by selecting a vehicle.'}</p>}</section></>}
  </div>;
}
