import { requireModule, getEnabledModules } from '@/lib/modules';
import { WorkshopAppointmentDialog } from '@/components/workshop/WorkshopAppointmentDialog';
import { mxn } from '@/lib/workshop/format';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { can } from '@/lib/permissions';
import { Agenda } from '@/components/appointments/Agenda';
import { dayKey, vehicleFromMetadata } from '@/components/appointments/presentation';
import type { UserRole } from '@prisma/client';

function agendaWindow() {
  const now=Date.now();
  return {gte:new Date(now-60*86_400_000),lt:new Date(now+365*86_400_000)};
}
export default async function PortalAppointmentsPage() {
  const session=await auth();
  if(!session?.user.organizationId)return redirect('/login');
  const orgId=session.user.organizationId;
  await requireModule(orgId,'CRM');
  const modules=await getEnabledModules(orgId),workshop=modules.includes('WORKSHOP');
  // Un taller no ve visitas inmobiliarias aunque hayan quedado datos de demostración; no se borran.
  const otherVertical=workshop&&!modules.includes('REALTY')?{OR:[{source:null},{source:{not:'realty'}}],realtyVisit:{is:null}}:{};
  const [org,appointments,services]=await Promise.all([
    prisma.organization.findUniqueOrThrow({where:{id:orgId},select:{timezone:true}}),
    prisma.appointment.findMany({where:{organizationId:orgId,startTime:agendaWindow(),...otherVertical},orderBy:{startTime:'asc'},take:1000}),
    prisma.service.findMany({where:{organizationId:orgId,isActive:true},select:{id:true,name:true,durationMinutes:true},orderBy:{name:'asc'}}),
  ]);
  // Presentation needs the existing linked contact; keep both reads scoped to the session organization.
  const contacts=await prisma.lead.findMany({where:{organizationId:orgId,deletedAt:null,id:{in:appointments.flatMap(a=>a.leadId?[a.leadId]:[])}},select:{id:true,name:true,phone:true,email:true}});
  const byId=new Map(contacts.map(contact=>[contact.id,contact]));
  const items=appointments.map(a=>({id:a.id,title:a.title,description:a.description,startTime:a.startTime.toISOString(),endTime:a.endTime.toISOString(),status:a.status,source:a.source,contact:a.leadId?byId.get(a.leadId)??null:null,vehicle:vehicleFromMetadata(a.metadata)}));
  const canManage=['OWNER','ADMIN','SUPER_ADMIN'].includes(session.user.role);
  const customers=workshop?await prisma.customer.findMany({where:{organizationId:orgId},select:{id:true,name:true,phone:true,workshopVehicles:{select:{id:true,marca:true,modelo:true,anio:true,placas:true}}},orderBy:{createdAt:'desc'},take:200}):[];
  const catalog=workshop?(await prisma.workshopService.findMany({where:{organizationId:orgId,active:true},select:{id:true,nameEs:true,nameEn:true,precioVentaNeto:true,duracionMin:true},orderBy:{nameEs:'asc'},take:200})).map(s=>({id:s.id,nameEs:s.nameEs,nameEn:s.nameEn,minutes:s.duracionMin,price:s.precioVentaNeto===null?null:mxn(s.precioVentaNeto)})):[];
  return <Agenda newAppointment={workshop?<WorkshopAppointmentDialog customers={customers} catalog={catalog} services={services} timezone={org.timezone} canCreateCustomer={canManage}/>:undefined} key={`${orgId}:${org.timezone}`} workshop={workshop} now={new Date().toISOString()} items={items} timezone={org.timezone} today={dayKey(new Date(),org.timezone)} canConfigure={can(session.user.role as UserRole,'settings:manage')} services={services}/>;
}
