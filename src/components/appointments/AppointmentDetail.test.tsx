import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { AppointmentDetail } from './AppointmentDetail';
import type { AgendaItem } from './presentation';
const mocks=vi.hoisted(()=>({update:vi.fn(),refresh:vi.fn()}));
vi.mock('next/link',()=>({default:({href,children,...props}:{href:string;children:ReactNode})=><a href={href} {...props}>{children}</a>}));
vi.mock('next/navigation',()=>({useRouter:()=>({refresh:mocks.refresh})}));
vi.mock('@/context/preferences',()=>({usePreferences:()=>({lang:'es'})}));
vi.mock('@/actions/appointments',()=>({updateAppointmentStatus:mocks.update,rescheduleAppointment:vi.fn()}));
vi.mock('@/actions/appointment-requests',()=>({decideAppointment:vi.fn(),getAppointmentProposalSlots:vi.fn()}));
const item:AgendaItem={id:'appointment-a',title:'Consulta',description:'Consulta inicial',startTime:'2026-12-04T20:00:00Z',endTime:'2026-12-04T20:45:00Z',status:'SCHEDULED',source:'manual',contact:{id:'customer-a',name:'Cliente A',phone:'+12125550123',email:null},vehicle:{marca:null,modelo:null,placas:null}};
describe('detail actions belong to the opened appointment',()=>{
 it('generic clients have no automotive blocks, local theme control or quote shortcut',()=>{
  render(<AppointmentDetail item={item} timezone="America/New_York" workshop={false} canQuote={false}/>);
  expect(screen.queryByText('Auto no especificado')).toBeNull();expect(screen.queryByRole('button',{name:/Claro|Oscuro|Light|Dark/})).toBeNull();expect(screen.queryByRole('link',{name:'Nueva cotización'})).toBeNull();
  expect(screen.getByRole('region',{name:'Acciones de la cita de Cliente A'})).toHaveAttribute('data-appointment-id','appointment-a');
  expect(new URL(screen.getByRole('link',{name:'WhatsApp'}).getAttribute('href')!).searchParams.get('text')).toContain('Consulta');
 });
 it('serializes state controls while confirming and immediately syncs the selector',async()=>{
  let finish!:()=>void;mocks.update.mockReset().mockImplementation(()=>new Promise<void>(resolve=>{finish=resolve;}));
  render(<AppointmentDetail item={item} timezone="America/New_York" workshop={false} canQuote={false}/>);
  fireEvent.click(screen.getByRole('button',{name:'Confirmar'}));
  expect(mocks.update).toHaveBeenCalledWith('appointment-a','CONFIRMED');expect(screen.getByRole('combobox',{name:'Cambiar estado'})).toBeDisabled();expect(screen.getByRole('button',{name:'Cancelar'})).toBeDisabled();expect(screen.getByRole('button',{name:'Reprogramar'})).toBeDisabled();
  await act(async()=>finish());await waitFor(()=>expect(screen.getByRole('combobox',{name:'Cambiar estado'})).toHaveValue('CONFIRMED'));
 });
 it('switches the action context and WhatsApp number when navigating to another appointment',()=>{
  const other={...item,id:'appointment-b',contact:{...item.contact!,id:'customer-b',name:'Cliente B',phone:'+442079460000'}};
  const view=render(<AppointmentDetail key={item.id} item={item} timezone="America/New_York" workshop={false} canQuote={false}/>);
  view.rerender(<AppointmentDetail key={other.id} item={other} timezone="Europe/London" workshop={false} canQuote={false}/>);
  expect(screen.queryByRole('region',{name:'Acciones de la cita de Cliente A'})).toBeNull();expect(screen.getByRole('region',{name:'Acciones de la cita de Cliente B'})).toHaveAttribute('data-appointment-id','appointment-b');expect(new URL(screen.getByRole('link',{name:'WhatsApp'}).getAttribute('href')!).pathname).toBe('/442079460000');
 });
 it('does not offer cancellation or rescheduling for a completed appointment',()=>{
  render(<AppointmentDetail item={{...item,status:'COMPLETED'}} timezone="America/New_York" workshop={false} canQuote={false}/>);expect(screen.queryByRole('button',{name:'Cancelar'})).toBeNull();expect(screen.queryByRole('button',{name:'Reprogramar'})).toBeNull();
 });
 it('recuerda avisar por WhatsApp solo en las citas que se pidieron en el chat',()=>{
  const {unmount}=render(<AppointmentDetail item={item} timezone="America/New_York" workshop={false} canQuote={false}/>);expect(screen.queryByText(/chat del sitio/)).toBeNull();unmount();
  render(<AppointmentDetail item={{...item,source:'wolf_chat',status:'CONFIRMED'}} timezone="America/New_York" workshop={false} canQuote={false}/>);
  expect(screen.getByText(/Se pidió en el chat del sitio.*Avísale al cliente por WhatsApp/)).toBeVisible();expect(screen.getByRole('link',{name:'WhatsApp'})).toBeVisible();
 });
});

it("confirma fecha, persona y auto al cancelar desde ambos controles",async()=>{
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
  mocks.update.mockReset().mockResolvedValue({success:true});
  try {
    render(<AppointmentDetail item={{...item,vehicle:{marca:"Ford",modelo:"Fiesta",placas:"UX18"}}} timezone="America/New_York" workshop canQuote={false}/>);
    fireEvent.click(screen.getByRole("button",{name:"Cancelar"}));
    expect(confirm.mock.calls[0][0]).toMatch(/2026[\s\S]*Cliente A[\s\S]*Fiesta · UX18/);
    expect(mocks.update).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.change(screen.getByRole("combobox"),{target:{value:"CANCELLED"}});
    await waitFor(()=>expect(mocks.update).toHaveBeenCalledWith(item.id,"CANCELLED",{status:item.status,startTime:item.startTime,endTime:item.endTime}));
  } finally {confirm.mockRestore();}
});
