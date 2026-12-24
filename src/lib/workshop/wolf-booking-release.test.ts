// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {selectBookingLink,connectBookingLink,WOLF_BOOKING_URL} from './wolf-booking-release';
const profiles=[{id:'p',slug:'taller-wolf'}];
const original={id:'link',profile_id:'p',title:'Agendar Cita',url:'https://wa.me/528711079931'};
const selected=()=>selectBookingLink(profiles,[original]);
function client(valid=true){
 const patches:Record<string,unknown>[]=[];const filters:[string,unknown][]=[];
 const query={update:vi.fn((patch:Record<string,unknown>)=>{patches.push(patch);return query;}),eq:vi.fn((key:string,value:unknown)=>{filters.push([key,value]);return query;}),select:vi.fn(()=>query),maybeSingle:vi.fn(async():Promise<{data:{id:string}|null;error:null}>=>({data:{id:'link'},error:null}))};
 const from=vi.fn(()=>query),rpc=vi.fn(async()=>({data:{url:valid?WOLF_BOOKING_URL:'https://other.example',profile_slug:'taller-wolf'},error:null}));
 return {query,sb:{from,rpc} as unknown as SupabaseClient,from,rpc,patches,filters};
}
describe('Wolf SmartCard production button selection and update',()=>{
 it('selects only an owned active-profile candidate passed by the scoped reader',()=>{expect(selectBookingLink(profiles,[{...original,id:'foreign',profile_id:'foreign'},original])).toMatchObject({id:'link',profileSlug:'taller-wolf'});});
 it('refuses ambiguity, missing buttons and destinations other than WhatsApp/canonical booking',()=>{expect(()=>selectBookingLink(profiles,[])).toThrow();expect(()=>selectBookingLink(profiles,[original,{...original,id:'duplicate'}])).toThrow();expect(()=>selectBookingLink(profiles,[{...original,url:'https://example.com'}])).toThrow();});
 it('recognizes the actual production title without selecting quotation or billing links',()=>{const real={...original,title:'Agenda tu cita'};expect(selectBookingLink([{id:'p',slug:'taller-automotriz-wolf-6ca949'}],[{...original,id:'quote',title:'Cotizar Servicio'},real,{...original,id:'invoice',title:'Factura bajo demanda'}])).toMatchObject({id:'link',title:'Agenda tu cita'});expect(()=>selectBookingLink(profiles,[original,{...real,id:'duplicate'}])).toThrow('único');});
 it('changes only URL/timestamp, preserving link identity, presentation and tracking',async()=>{
  const c=client();expect(await connectBookingLink(c.sb,selected())).toBe('updated');expect(Object.keys(c.patches[0]).sort()).toEqual(['updated_at','url']);expect(c.patches[0].url).toBe(WOLF_BOOKING_URL);expect(c.filters).toEqual(expect.arrayContaining([['id','link'],['profile_id','p'],['is_active',true],['url',original.url]]));expect(c.rpc).toHaveBeenCalledWith('get_link_for_redirect',{p_link_id:'link'});
 });
 it('already-connected buttons are read-only/idempotent',async()=>{const c=client();expect(await connectBookingLink(c.sb,{...selected(),url:WOLF_BOOKING_URL})).toBe('unchanged');expect(c.from).not.toHaveBeenCalled();});
 it('restores the previous URL if public redirect verification fails',async()=>{const c=client(false);await expect(connectBookingLink(c.sb,selected())).rejects.toThrow('destino público');expect(c.patches).toHaveLength(2);expect(c.patches[1].url).toBe(original.url);});
 it('does not overwrite concurrent owner edits',async()=>{const c=client();c.query.maybeSingle.mockResolvedValue({data:null,error:null});await expect(connectBookingLink(c.sb,selected())).rejects.toThrow('cambió');});
});
