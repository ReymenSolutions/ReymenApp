import { requireModule, hasModule } from '@/lib/modules';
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
  const [org,appointments,services,workshop]=await Promise.all([
    prisma.organization.findUniqueOrThrow({where:{id:orgId},select:{timezone:true}}),
    prisma.appointment.findMany({where:{organizationId:orgId,startTime:agendaWindow()},orderBy:{startTime:'asc'},take:1000}),
    prisma.service.findMany({where:{organizationId:orgId,isActive:true},select:{id:true,name:true,durationMinutes:true},orderBy:{name:'asc'}}),
    hasModule(orgId,'WORKSHOP'),
  ]);
  // Presentation needs the existing linked contact; keep both reads scoped to the session organization.
  const contacts=await prisma.lead.findMany({where:{organizationId:orgId,deletedAt:null,id:{in:appointments.flatMap(a=>a.leadId?[a.leadId]:[])}},select:{id:true,name:true,phone:true,email:true}});
  const byId=new Map(contacts.map(contact=>[contact.id,contact]));
  const items=appointments.map(a=>({id:a.id,title:a.title,description:a.description,startTime:a.startTime.toISOString(),endTime:a.endTime.toISOString(),status:a.status,source:a.source,contact:a.leadId?byId.get(a.leadId)??null:null,vehicle:vehicleFromMetadata(a.metadata)}));
  return <Agenda key={`${orgId}:${org.timezone}`} workshop={workshop} now={new Date().toISOString()} items={items} timezone={org.timezone} today={dayKey(new Date(),org.timezone)} canConfigure={can(session.user.role as UserRole,'settings:manage')} services={services}/>;
}
