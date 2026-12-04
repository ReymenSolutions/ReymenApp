import type { PrismaClient } from '@prisma/client';
import type { SupabaseClient } from '@supabase/supabase-js';
export const WOLF_BOOKING_URL='https://tallerwolf.com/agendar.html?source=smartcard';
export type BookingLink={id:string;profile_id:string;title:string;url:string;profileSlug:string};
export function selectBookingLink(profiles:{id:string;slug:string}[],links:{id:string;profile_id:string;title:string;url:string}[]):BookingLink {
  const owned=new Map(profiles.map(profile=>[profile.id,profile.slug]));
  const candidates=links.filter(link=>owned.has(link.profile_id)&&['agendar cita','agenda tu cita'].includes(link.title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase()));
  const branded=candidates.filter(link=>owned.get(link.profile_id)==='taller-wolf');
  const choices=branded.length?branded:candidates;
  if(choices.length!==1)throw Error('SmartCard: se requiere un único botón activo Agendar Cita de Wolf. Revisa sus enlaces.');
  const link=choices[0],url=new URL(link.url);
  if(link.url!==WOLF_BOOKING_URL&&!(url.protocol==='https:'&&['wa.me','api.whatsapp.com','www.whatsapp.com'].includes(url.hostname)))throw Error('SmartCard: el botón ya tiene otro destino; no se reemplazó.');
  return {...link,profileSlug:owned.get(link.profile_id)!};
}
/** Caller resolves Wolf by production slug first. No appointments, leads or customer records are copied. */
export async function prepareArrival(db:PrismaClient,organizationId:string){
  return db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${organizationId} FOR UPDATE`;
    const org=await tx.organization.findFirst({where:{id:organizationId,isActive:true},select:{id:true}});
    if(!org||await tx.organizationModule.count({where:{organizationId,module:{in:['CRM','WORKSHOP']},status:'ACTIVE'}})!==2)throw Error('Activa Wolf, CRM y Workshop en producción.');
    const services=await tx.service.findMany({where:{organizationId,name:'Visita al taller · recepción'}});
    if(services.length>1)throw Error('Servicios de recepción duplicados; no se activó la reserva.');
    const current=services[0];
    if(current&&(!current.isActive||current.durationMinutes!==30||current.bufferMinutes!==0))throw Error('Recepción tiene otra configuración; revísala en Citas antes de activar.');
    const rules=await tx.availabilityRule.findMany({where:{organizationId}});
    if(rules.length&&!rules.some(rule=>rule.isActive))throw Error('La disponibilidad está desactivada; no se sobrescribió.');
    const service=current??await tx.service.create({data:{organizationId,name:'Visita al taller · recepción',description:'Llegada cada 30 minutos. No garantiza atención inmediata ni inicio de reparación.',durationMinutes:30,bufferMinutes:0,price:null}});
    if(!rules.length)await tx.availabilityRule.createMany({data:[1,2,3,4,5,6].map(dayOfWeek=>({organizationId,dayOfWeek,startMinute:540,endMinute:dayOfWeek===6?900:1140}))});
    if(!current||!rules.length)await tx.auditLog.create({data:{organizationId,action:'workshop.arrival.production_configured',resource:'Service',resourceId:service.id,metadata:{intervalMinutes:30}}});
    return {organizationId,serviceId:service.id};
  });
}
export async function resolveBookingLink(sb:SupabaseClient,organizationId:string){
  const company=await sb.from('companies').select('id').eq('external_org_id',organizationId).maybeSingle();
  if(company.error||!company.data)throw Error('SmartCard: falta la empresa vinculada a Wolf en producción.');
  const clients=await sb.from('clients').select('id').eq('company_id',company.data.id).eq('status','ACTIVE').is('deleted_at',null);
  if(clients.error||!clients.data?.length)throw Error('SmartCard: no hay clientes activos de la empresa vinculada.');
  const profiles=await sb.from('profiles').select('id,slug').in('client_id',clients.data.map(client=>client.id)).eq('status','ACTIVE').is('deleted_at',null);
  if(profiles.error||!profiles.data?.length)throw Error('SmartCard: no hay perfiles activos de Wolf.');
  const links=await sb.from('profile_links').select('id,profile_id,title,url').in('profile_id',profiles.data.map(profile=>profile.id)).eq('is_active',true);
  if(links.error)throw Error('SmartCard: no se pudieron leer sus enlaces.');
  return selectBookingLink(profiles.data,links.data??[]);
}
export async function verifyPublicLink(sb:SupabaseClient,link:BookingLink,expected:string){
  const result=await sb.rpc('get_link_for_redirect',{p_link_id:link.id});
  if(result.error||!result.data||result.data.url!==expected||result.data.profile_slug!==link.profileSlug)throw Error('SmartCard: no se pudo verificar el destino público del botón.');
}
export async function connectBookingLink(sb:SupabaseClient,link:BookingLink){
  if(link.url===WOLF_BOOKING_URL){await verifyPublicLink(sb,link,WOLF_BOOKING_URL);return 'unchanged';}
  const result=await sb.from('profile_links').update({url:WOLF_BOOKING_URL,updated_at:new Date().toISOString()}).eq('id',link.id).eq('profile_id',link.profile_id).eq('is_active',true).eq('url',link.url).select('id').maybeSingle();
  if(result.error||!result.data)throw Error('SmartCard: el enlace cambió durante la operación; no se reemplazó.');
  try{await verifyPublicLink(sb,link,WOLF_BOOKING_URL);}catch(error){
    const rollback=await sb.from('profile_links').update({url:link.url,updated_at:new Date().toISOString()}).eq('id',link.id).eq('profile_id',link.profile_id).eq('url',WOLF_BOOKING_URL).select('id').maybeSingle();
    if(rollback.error||!rollback.data)throw Error('SmartCard: verificación y restauración fallaron; usa el respaldo del enlace.');
    throw error;
  }
  return 'updated';
}
