import { describe, expect, it } from 'vitest';
import { ARRIVAL_NOTICE, filterAppointments, isIncomplete, reason, timeRange, vehicleFromMetadata, type AgendaItem } from './presentation';
const timezone='America/Monterrey',today='2026-12-04',next='2026-12-07';
const first:AgendaItem={id:'4',title:'Visita al taller · recepción',description:`${ARRIVAL_NOTICE}\nSe le escucha un ruido al frenar\nHonda · Civic · TEC787B`,startTime:'2026-12-04T20:00:00Z',endTime:'2026-12-04T20:30:00Z',status:'SCHEDULED',source:'wolf_web',contact:{id:'l',name:'Reynol Gzz',phone:null,email:null},vehicle:{marca:'Honda',modelo:'Civic',placas:'TEC787B'}};
const second:AgendaItem={...first,id:'7',startTime:'2026-12-07T21:00:00Z',endTime:'2026-12-07T21:30:00Z',description:ARRIVAL_NOTICE,vehicle:{marca:null,modelo:null,placas:null}};
const filter=(query='',scope='all',state='')=>filterAppointments([first,second],query,scope,state,today,next,timezone).map(a=>a.id);
describe('agenda presentation filters (no data writes)',()=>{
 it('finds a plate and normalizes case/accents in names and reasons',()=>{expect(filter('tec787b')).toEqual(['4']);expect(filter('REYNÓL')).toEqual(['4','7']);expect(filter('RUIDO AL FRENAR')).toEqual(['4']);});
 it('separates incomplete/complete data without treating optional text as required',()=>{expect(filter('','incomplete')).toEqual(['7']);expect(filter('','complete')).toEqual(['4']);expect(isIncomplete(second)).toBe(true);});
 it('combines text, chip and real status filters',()=>{expect(filter('Honda','incomplete','SCHEDULED')).toEqual([]);expect(filter('Honda','today','SCHEDULED')).toEqual(['4']);expect(filter('','next','SCHEDULED')).toEqual(['7']);expect(filter('','all','CONFIRMED')).toEqual([]);});
 it('filters selected calendar days, including empty days',()=>{expect(filter('','day:2026-12-04')).toEqual(['4']);expect(filter('','day:2026-12-05')).toEqual([]);expect(filter('','day:2026-12-06')).toEqual([]);expect(filter('','day:2026-12-07')).toEqual(['7']);});
 it('displays missing reason without losing the separately rendered reception disclaimer',()=>{expect(reason(second)).toBe('');expect(reason(first)).toBe('Se le escucha un ruido al frenar');expect(first.description).toContain(ARRIVAL_NOTICE);});
 it('uses the shop timezone and safely reads optional metadata',()=>{expect(timeRange(first,timezone)).toBe('2:00 – 2:30 PM');expect(vehicleFromMetadata(null)).toEqual({marca:null,modelo:null,placas:null});expect(vehicleFromMetadata({vehicle:{marca:'Honda',modelo:'Civic',placas:'TEC787B'}})).toEqual(first.vehicle);});
});
export const appointmentFixtures=[first,second];
