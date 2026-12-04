import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { Agenda } from './Agenda';
import type { AgendaItem } from './presentation';
vi.mock('next/link',()=>({default:({href,children,...props}:{href:string;children:ReactNode})=><a href={href} {...props}>{children}</a>}));
vi.mock('@/context/preferences',()=>({usePreferences:()=>({lang:'es',theme:'light',setTheme:vi.fn()})}));
vi.mock('@/components/portal/CreateAppointmentDialog',()=>({CreateAppointmentDialog:()=> <button>+ Nueva cita</button>}));
const first:AgendaItem={id:'4',title:'Visita al taller · recepción',description:'Se le escucha un ruido al frenar',startTime:'2026-12-04T20:00:00Z',endTime:'2026-12-04T20:30:00Z',status:'SCHEDULED',source:'wolf_web',contact:{id:'l',name:'Reynol Gzz',phone:null,email:null},vehicle:{marca:'Honda',modelo:'Civic',placas:'TEC787B'}};
const second:AgendaItem={...first,id:'7',description:null,startTime:'2026-12-07T21:00:00Z',endTime:'2026-12-07T21:30:00Z',vehicle:{marca:null,modelo:null,placas:null}};
const setup=(workshop=true)=>render(<Agenda workshop={workshop} items={[first,second]} timezone="America/Monterrey" today="2026-12-04" now="2026-12-04T18:00:00Z" services={[]} canConfigure/>);
describe('Agenda UI',()=>{
 it('keeps automotive presentation scoped to businesses with Workshop enabled',()=>{
  setup(false);expect(screen.queryByRole('button',{name:'Datos incompletos'})).toBeNull();expect(screen.queryByText('Auto no especificado')).toBeNull();expect(screen.getByPlaceholderText('Buscar por nombre o motivo…')).toBeVisible();
 });
 it('combines search, chip and status, and resets every filter',()=>{
  setup();fireEvent.change(screen.getByRole('textbox',{name:'Buscar citas'}),{target:{value:'TEC787B'}});
  fireEvent.change(screen.getByRole('combobox',{name:'Estado'}),{target:{value:'SCHEDULED'}});
  expect(screen.getAllByRole('article')).toHaveLength(1);expect(screen.getByText('1 de 2 citas')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Datos incompletos'}));expect(screen.getByText('Sin citas con ese filtro')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Limpiar filtros'}));expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(screen.getByRole('textbox',{name:'Buscar citas'})).toHaveValue('');expect(screen.getByRole('combobox',{name:'Estado'})).toHaveValue('');expect(screen.getByRole('button',{name:'Todas'})).toHaveAttribute('aria-pressed','true');
 });
 it('shows occupied calendar days and filters an empty day',()=>{
  const {container}=setup();
  for(const date of ['04','07'])expect(container.querySelector(`[data-date="2026-12-${date}"]`)).toHaveAttribute('data-has-appointments','true');
  for(const date of ['05','06'])expect(container.querySelector(`[data-date="2026-12-${date}"]`)).toHaveAttribute('data-has-appointments','false');
  fireEvent.click(container.querySelector('[data-date="2026-12-05"]')!);expect(screen.getByText('Sin citas con ese filtro')).toBeVisible();
 });
 it('lists only real statuses, links each card and keeps status changes out of the list',()=>{
  setup();expect(screen.getAllByRole('option').map(option=>option.textContent)).toEqual(['Todos','Programada']);
  expect(screen.getAllByRole('link',{name:'Ver ficha →'}).map(link=>link.getAttribute('href'))).toEqual(['/portal/appointments/4','/portal/appointments/7']);
  expect(screen.queryByRole('combobox',{name:'Cambiar estado'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Datos incompletos'}));expect(screen.getByText('Auto no especificado')).toBeVisible();expect(screen.getAllByRole('article')).toHaveLength(1);
 });
});
