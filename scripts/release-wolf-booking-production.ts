import { PrismaClient } from '@prisma/client';
import { createClient } from '@supabase/supabase-js';
import { mkdir, writeFile } from 'node:fs/promises';
import { prepareArrival,resolveBookingLink,verifyPublicLink,connectBookingLink,WOLF_BOOKING_URL } from '../src/lib/workshop/wolf-booking-release';
async function main(){
  const url=new URL(process.env.DATABASE_URL??'');
  if(process.env.REYMEN_ENV!=='production'||/test|audit/i.test(url.hostname+url.pathname))throw Error('Requiere producción; TEST/auditoría no se permiten.');
  const mode=process.argv[2]??'preview';if(!['preview','prepare','connect'].includes(mode))throw Error('Modo inválido.');
  if(!process.env.SUPABASE_URL||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw Error('Falta configurar SmartCard en la app de producción.');
  const db=new PrismaClient();const sb=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(15000)})}});
  try{
    const org=await db.organization.findUnique({where:{slug:'taller-wolf'},select:{id:true,isActive:true}});
    if(!org?.isActive)throw Error('No se encontró Wolf activo en producción.');
    const link=await resolveBookingLink(sb,org.id);await verifyPublicLink(sb,link,link.url);
    if(mode==='preview'){console.log(JSON.stringify({mode,organizationId:org.id,profileSlug:link.profileSlug,button:link.title,target:WOLF_BOOKING_URL}));return;}
    if(mode==='prepare'){console.log(JSON.stringify(await prepareArrival(db,org.id)));return;}
    const origin=new URL(WOLF_BOOKING_URL).origin;
    const [page,slots]=await Promise.all([fetch(WOLF_BOOKING_URL,{redirect:'error',signal:AbortSignal.timeout(15000)}),fetch(origin+'/api/workshop/public/arrival-slots',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})]);
    if(!page.ok||!slots.ok||(await slots.json()).intervalMinutes!==30)throw Error('La reserva pública aún no está disponible en producción; SmartCard se conserva.');
    await mkdir('backups',{recursive:true});const backup=`backups/wolf-smartcard-cita-${Date.now()}.json`;
    await writeFile(backup,JSON.stringify({organizationId:org.id,...link},null,2)+'\n',{mode:0o600,flag:'wx'});
    const status=await connectBookingLink(sb,link);
    console.log(JSON.stringify({status,profileSlug:link.profileSlug,linkId:link.id,target:WOLF_BOOKING_URL,backup}));
  }finally{await db.$disconnect();}
}
main().catch(error=>{console.error(error?.code?`No se completó la activación (${error.code}).`:error.message);process.exitCode=1;});
