import { describe, expect, it } from 'vitest';
import { ARRIVAL_NOTICE, agendaCounts, appointmentWhatsapp, dayKey, filterAppointments, isIncomplete, reason, statusLabel, timeRange, vehicleFromMetadata, type AgendaItem } from './presentation';
const timezone='America/Monterrey',today='2026-12-04';
const first:AgendaItem={id:'4',title:'Visita al taller · recepción',description:`${ARRIVAL_NOTICE}\nSe le escucha un ruido al frenar\nHonda · Civic · TEC787B`,startTime:'2026-12-04T20:00:00Z',endTime:'2026-12-04T20:30:00Z',status:'SCHEDULED',source:'wolf_web',contact:{id:'l',name:'Reynol Gzz',phone:'+528118882382',email:null},vehicle:{marca:'Honda',modelo:'Civic',placas:'TEC787B'}};
const second:AgendaItem={...first,id:'7',startTime:'2026-12-07T21:00:00Z',endTime:'2026-12-07T21:30:00Z',description:ARRIVAL_NOTICE,vehicle:{marca:null,modelo:null,placas:null}};
const filter=(query='',scope='all',state='',day='')=>filterAppointments([first,second],query,scope,state,timezone,day).map(a=>a.id);
describe('agenda presentation filters',()=>{
 it('keeps the end date explicit in a cross-midnight WhatsApp draft',()=>{
  const overnight={...first,startTime:'2026-12-05T05:30:00Z',endTime:'2026-12-05T07:00:00Z'};
  const text=new URL(appointmentWhatsapp(overnight,timezone,true)!).searchParams.get('text');expect(text).toContain('4 de diciembre');expect(text).toContain('Finaliza 5 de diciembre');
 });
 it('finds plate and normalizes case/accents',()=>{expect(filter('tec787b')).toEqual(['4']);expect(filter('REYNÓL')).toEqual(['4','7']);expect(filter('RUIDO AL FRENAR')).toEqual(['4']);});
 it('separates incomplete/complete vehicle data',()=>{expect(filter('','incomplete')).toEqual(['7']);expect(filter('','complete')).toEqual(['4']);expect(isIncomplete(second)).toBe(true);});
 it('combines search, completeness, state AND date',()=>{expect(filter('Honda','incomplete','SCHEDULED')).toEqual([]);expect(filter('Honda','complete','SCHEDULED',today)).toEqual(['4']);expect(filter('','incomplete','SCHEDULED','2026-12-07')).toEqual(['7']);expect(filter('','complete','SCHEDULED','2026-12-07')).toEqual([]);});
 it('filters empty and occupied calendar days',()=>{expect(filter('','all','',today)).toEqual(['4']);expect(filter('','all','','2026-12-05')).toEqual([]);expect(filter('','all','','2026-12-06')).toEqual([]);expect(filter('','all','','2026-12-07')).toEqual(['7']);});
 it('separates the reception notice from an optional reason',()=>{expect(reason(second)).toBe('');expect(reason(first)).toBe('Se le escucha un ruido al frenar');expect(first.description).toContain(ARRIVAL_NOTICE);});
 it('uses business timezone and tolerates missing metadata',()=>{expect(timeRange(first,timezone)).toBe('2:00 – 2:30 PM');expect(vehicleFromMetadata(null)).toEqual({marca:null,modelo:null,placas:null});expect(vehicleFromMetadata({vehicle:first.vehicle})).toEqual(first.vehicle);});
 it('does not count future cancelled/completed appointments as upcoming OR past',()=>{
  const counts=agendaCounts([first,second,{...second,id:'cancel',status:'CANCELLED'},{...second,id:'completed',status:'COMPLETED'}],'2026-12-04T18:00:00Z',today,timezone);
  expect(counts.upcoming).toBe(2);expect(counts.past).toBe(0);
 });
 it('WhatsApp draft identifies the actual appointment and phone; invalid/missing phone is disabled',()=>{
  const url=new URL(appointmentWhatsapp(first,timezone,true)!);expect(url.pathname).toBe('/528118882382');expect(url.searchParams.get('text')).toContain('Reynol Gzz');expect(url.searchParams.get('text')).toContain('4 de diciembre');expect(url.searchParams.get('text')).toContain('2:00 – 2:30 PM');
  expect(appointmentWhatsapp({...first,contact:null},timezone,true)).toBeNull();
 });
 it('supports generic clients in their own timezone, without Wolf wording',()=>{
  const other={...first,id:'other',title:'Consulta',source:'manual',description:'Consulta inicial',contact:{id:'other-contact',name:'Cliente',phone:'+12125550123',email:null},vehicle:{marca:null,modelo:null,placas:null}};
  const url=new URL(appointmentWhatsapp(other,'America/New_York',false)!);expect(url.pathname).toBe('/12125550123');expect(url.searchParams.get('text')).toContain('3:00 – 3:30 PM');expect(url.searchParams.get('text')).not.toContain('Wolf');expect(reason(other)).toBe('Consulta inicial');
 });
});
describe('una cita por autorizar',()=>{
 const pending:AgendaItem={...first,id:'p',status:'PENDING_APPROVAL',source:'wolf_chat'};
 it('tiene su propia etiqueta y no cuenta como próxima, pasada ni de hoy',()=>{
  expect(statusLabel('PENDING_APPROVAL',true)).toBe('Por autorizar');expect(statusLabel('PENDING_APPROVAL',false)).toBe('Awaiting approval');
  const day=dayKey(pending.startTime,'America/Monterrey');
  expect(agendaCounts([pending],'2026-01-01T00:00:00Z',day,'America/Monterrey')).toEqual({upcoming:0,past:0,today:0,pending:1});
  expect(agendaCounts([pending],'2030-01-01T00:00:00Z',day,'America/Monterrey').past).toBe(0);
 });
});
