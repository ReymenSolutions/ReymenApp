import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { Agenda } from './Agenda';
import type { AgendaItem } from './presentation';
vi.mock('next/link',()=>({default:({href,children,...props}:{href:string;children:ReactNode})=><a href={href} {...props}>{children}</a>}));
const prefs=vi.hoisted(()=>({lang:'es'}));
vi.mock('@/context/preferences',()=>({usePreferences:()=>prefs}));
beforeEach(()=>{prefs.lang='es';});
vi.mock('@/components/portal/CreateAppointmentDialog',()=>({CreateAppointmentDialog:()=> <button>+ Nueva cita</button>}));
const first:AgendaItem={id:'4',title:'Visita al taller · recepción',description:'Se le escucha un ruido al frenar',startTime:'2026-12-04T20:00:00Z',endTime:'2026-12-04T20:30:00Z',status:'SCHEDULED',source:'wolf_web',contact:{id:'l',name:'Reynol Gzz',phone:null,email:null},vehicle:{marca:'Honda',modelo:'Civic',placas:'TEC787B'}};
const second:AgendaItem={...first,id:'7',description:null,startTime:'2026-12-07T21:00:00Z',endTime:'2026-12-07T21:30:00Z',vehicle:{marca:null,modelo:null,placas:null}};
const setup=(workshop=true,items=[first,second])=>render(<Agenda workshop={workshop} items={items} timezone="America/Monterrey" today="2026-12-04" now="2026-12-04T18:00:00Z" services={[]} canConfigure/>);
describe('Agenda audited UI',()=>{
 it('supports the global English preference for a generic business',()=>{
  prefs.lang='en';setup(false,[{...first,title:'Consultation',source:'manual'}]);expect(screen.getByRole('heading',{name:'Appointments'})).toBeVisible();expect(screen.getByPlaceholderText('Search by name or reason…')).toBeVisible();expect(screen.getByRole('combobox',{name:'Status'})).toBeVisible();expect(screen.queryByRole('combobox',{name:'Vehicle details'})).toBeNull();expect(screen.getByText('Manual')).toBeVisible();
 });
 it('inherits global theme; no local theme control or arbitrary Monday chip',()=>{
  setup();expect(screen.queryByRole('button',{name:/Claro|Oscuro|Light|Dark/})).toBeNull();expect(screen.queryByRole('button',{name:/Lun 7|Mon.*Dec/})).toBeNull();expect(screen.getByRole('button',{name:'Hoy'})).toBeVisible();
 });
 it('generic clients have no automotive fields or completeness filters',()=>{setup(false);expect(screen.queryByRole('combobox',{name:'Datos del auto'})).toBeNull();expect(screen.queryByText('Auto no especificado')).toBeNull();expect(screen.getByPlaceholderText('Buscar por nombre o motivo…')).toBeVisible();});
 it('combines all filters and resets all controls',()=>{
  const {container}=setup();fireEvent.change(screen.getByRole('textbox',{name:'Buscar citas'}),{target:{value:'TEC787B'}});fireEvent.change(screen.getByRole('combobox',{name:'Estado'}),{target:{value:'SCHEDULED'}});expect(screen.getAllByRole('article')).toHaveLength(1);
  fireEvent.change(screen.getByRole('combobox',{name:'Datos del auto'}),{target:{value:'incomplete'}});expect(screen.getByText('Sin citas con ese filtro')).toBeVisible();fireEvent.click(screen.getAllByRole('button',{name:'Limpiar filtros'})[0]);
  expect(screen.getAllByRole('article')).toHaveLength(2);expect(screen.getByRole('textbox',{name:'Buscar citas'})).toHaveValue('');expect(screen.getByRole('combobox',{name:'Estado'})).toHaveValue('');expect(screen.getByRole('combobox',{name:'Datos del auto'})).toHaveValue('all');
  fireEvent.change(screen.getByRole('combobox',{name:'Datos del auto'}),{target:{value:'incomplete'}});fireEvent.click(container.querySelector('[data-date="2026-12-04"]')!);expect(screen.getByText('Sin citas con ese filtro')).toBeVisible();expect(screen.getByRole('combobox',{name:'Datos del auto'})).toHaveValue('incomplete');
 });
 it('calendar dots reflect real appointments, including an empty day',()=>{
  const {container}=setup();for(const date of ['04','07'])expect(container.querySelector(`[data-date="2026-12-${date}"]`)).toHaveAttribute('data-has-appointments','true');for(const date of ['05','06'])expect(container.querySelector(`[data-date="2026-12-${date}"]`)).toHaveAttribute('data-has-appointments','false');fireEvent.click(container.querySelector('[data-date="2026-12-05"]')!);expect(screen.getByText('Sin citas con ese filtro')).toBeVisible();
 });
 it('only lists actual status values and detail links; status changes stay in detail',()=>{setup();expect([...screen.getByRole('combobox',{name:'Estado'}).querySelectorAll('option')].map(o=>o.textContent)).toEqual(['Todos los estados','Programada']);expect(screen.getAllByRole('link',{name:'Ver ficha →'}).map(a=>a.getAttribute('href'))).toEqual(['/portal/appointments/4','/portal/appointments/7']);expect(screen.queryByRole('combobox',{name:'Cambiar estado'})).toBeNull();});
 it('distinguishes a genuinely empty agenda from filtered empty results',()=>{setup(true,[]);expect(screen.getByText('No hay citas en este periodo')).toBeVisible();expect(screen.queryByRole('button',{name:'Limpiar filtros'})).toBeNull();});
 it('avisa de las citas por autorizar y las filtra; sin ellas no aparece',()=>{
  prefs.lang='es';const {unmount}=setup();expect(screen.queryByText(/espera autorización/)).toBeNull();unmount();
  setup(true,[first,{...second,status:'PENDING_APPROVAL',source:'wolf_chat'}]);
  expect(screen.getByText(/cita espera autorización\. No está confirmada/)).toBeVisible();expect(screen.getByText('1 próximas · 0 pasadas · 1 hoy')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Ver por autorizar'}));
  expect(screen.getAllByRole('article')).toHaveLength(1);expect(screen.getByRole('article')).toHaveTextContent('Por autorizar');
 });
});
