import type { AppointmentStatus } from '@prisma/client';
export type AgendaItem = {
  id: string; title: string; description: string | null; startTime: string; endTime: string;
  status: AppointmentStatus; source: string | null;
  contact: { id: string; name: string | null; phone: string | null; email: string | null } | null;
  vehicle: { marca: string | null; modelo: string | null; placas: string | null; /** Ficha del auto ligada a la cita. */ id?: string };
};
const ARRIVAL_SOURCES = ['wolf_web', 'wolf_smartcard', 'wolf_chat'];
/** Llegadas al taller pedidas por el cliente: ventana de recepción, no duración del trabajo. */
export function isArrival(item: Pick<AgendaItem, 'source'>) { return ARRIVAL_SOURCES.includes(item.source ?? ''); }
export const ARRIVAL_NOTICE = 'Horario de llegada. No garantiza atención inmediata ni inicio de reparación.';
export function vehicleFromMetadata(metadata: unknown): AgendaItem['vehicle'] {
  const raw = metadata && typeof metadata === 'object' && 'vehicle' in metadata ? metadata.vehicle : null;
  const value = (key: string) => raw && typeof raw === 'object' && key in raw && typeof (raw as Record<string, unknown>)[key] === 'string' ? String((raw as Record<string, unknown>)[key]).trim() || null : null;
  return { marca: value('marca'), modelo: value('modelo'), placas: value('placas'), ...(value('id') ? { id: value('id')! } : {}) };
}
export function isIncomplete(item: AgendaItem) { return !item.vehicle.id && (!item.vehicle.marca || !item.vehicle.modelo || !item.vehicle.placas); }
export function reason(item: AgendaItem) {
  const vehicleLine = [item.vehicle.marca, item.vehicle.modelo, item.vehicle.placas].filter(Boolean).join(' · ');
  const arrival = isArrival(item);
  return (item.description ?? '').split('\n').filter(line => !arrival || (line.trim() !== ARRIVAL_NOTICE && (!vehicleLine || line.trim() !== vehicleLine))).join('\n').trim();
}
export function dayKey(date: string | Date, timezone: string) { return new Intl.DateTimeFormat('en-CA', {timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(date)); }
export function addDays(day: string, offset: number) { const date=new Date(day+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+offset);return date.toISOString().slice(0,10); }
export function clock(date: string, timezone: string) { return new Intl.DateTimeFormat('en-US',{timeZone:timezone,hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(date)); }
export function timeRange(item: AgendaItem, timezone: string) {
  const start=clock(item.startTime,timezone),end=clock(item.endTime,timezone);
  return start.slice(-2)===end.slice(-2) ? `${start.slice(0,-3)} – ${end}` : `${start} – ${end}`;
}
export function statusLabel(status: AppointmentStatus, es: boolean) {
  const labels={PENDING_APPROVAL:['Por autorizar','Awaiting approval'],SCHEDULED:['Programada','Scheduled'],CONFIRMED:['Confirmada','Confirmed'],COMPLETED:['Completada','Completed'],CANCELLED:['Cancelada','Cancelled'],NO_SHOW:['No asistió','No show']};
  return labels[status][es?0:1];
}
export function sourceLabel(source: string | null, es: boolean) { return source==='manual' ? (es?'Captura manual':'Manual') : source==='wolf_web' ? (es?'Sitio web del taller':'Workshop website') : source==='wolf_smartcard' ? 'SmartCard' : source==='wolf_chat' ? (es?'Chat del sitio':'Website chat') : source; }
/** Tras mover o cancelar una cita del chat: nadie le manda un mensaje al cliente, lo hace el equipo. */
export function remindCustomerText(es: boolean) { return es ? 'Avísale al cliente por WhatsApp: en el chat solo lo verá si vuelve a entrar.' : 'Message the customer on WhatsApp: in the chat they only see it if they come back.'; }
export function normalizeSearch(value: string) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().trim(); }
export function agendaCounts(items: AgendaItem[], now: string, today: string, timezone: string) {
  const instant=Date.parse(now);
  return {
    upcoming:items.filter(item=>['SCHEDULED','CONFIRMED'].includes(item.status)&&Date.parse(item.startTime)>=instant).length,
    past:items.filter(item=>item.status!=='PENDING_APPROVAL'&&Date.parse(item.startTime)<instant).length,
    today:items.filter(item=>item.status!=='PENDING_APPROVAL'&&dayKey(item.startTime,timezone)===today).length,
    pending:items.filter(item=>item.status==='PENDING_APPROVAL').length,
  };
}
/** Borrador para escribirle a mano. Con `request`, deja claro que la cita no está confirmada. */
export function appointmentWhatsapp(item: AgendaItem, timezone: string, es: boolean, request?: 'PENDING' | 'PROPOSED') {
  let phone=item.contact?.phone?.replace(/\D/g,'')??'';
  if(!/^\d{10,15}$/.test(phone))return null;
  if(phone.length===10)phone='52'+phone;
  const date=new Intl.DateTimeFormat(es?'es-MX':'en-US',{timeZone:timezone,dateStyle:'long'}).format(new Date(item.startTime));
  const hello=es?`Hola${item.contact?.name?' '+item.contact.name:''}`:`Hello${item.contact?.name?' '+item.contact.name:''}`,what=`${item.title}, ${date}, ${timeRange(item,timezone)}`;
  if(request){
    const text=request==='PENDING'?(es?`${hello}, recibimos tu solicitud de cita: ${what}. Todavía no está confirmada.`:`${hello}, we received your appointment request: ${what}. It is not confirmed yet.`):(es?`${hello}, te proponemos otra hora para tu cita: ${what}. Quedará confirmada cuando la aceptes en el chat de nuestro sitio.`:`${hello}, we suggest another time for your appointment: ${what}. It will be confirmed once you accept it in our website chat.`);
    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  }
  const message=es?`Hola${item.contact?.name?' '+item.contact.name:''}, te contactamos sobre tu cita: ${item.title}, ${date}, ${timeRange(item,timezone)}.`:`Hello${item.contact?.name?' '+item.contact.name:''}, we are contacting you about your appointment: ${item.title}, ${date}, ${timeRange(item,timezone)}.`;
  const endDate=dayKey(item.startTime,timezone)!==dayKey(item.endTime,timezone)?` ${es?'Finaliza':'Ends'} ${new Intl.DateTimeFormat(es?'es-MX':'en-US',{timeZone:timezone,dateStyle:'long'}).format(new Date(item.endTime))}.`:'';
  return `https://wa.me/${phone}?text=${encodeURIComponent(message+endDate)}`;
}
export function filterAppointments(items: AgendaItem[], query: string, scope: string, state: string, timezone: string, selectedDay='') {
  const search=normalizeSearch(query);
  return items.filter(item=>{
    const day=dayKey(item.startTime,timezone);
    if(state && item.status!==state)return false;
    if(selectedDay && day!==selectedDay)return false;
    if(scope==='incomplete' && !isIncomplete(item) || scope==='complete' && isIncomplete(item))return false;
    return !search || normalizeSearch([item.contact?.name,item.vehicle.marca,item.vehicle.modelo,item.vehicle.placas,reason(item)].filter(Boolean).join(' ')).includes(search);
  });
}
