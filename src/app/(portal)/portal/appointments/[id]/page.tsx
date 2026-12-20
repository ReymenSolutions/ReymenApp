import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { requireModule, hasModule } from '@/lib/modules';
import { prisma } from '@/lib/prisma';
import { getAppointmentDetail } from '@/lib/appointments/detail';
import { can } from '@/lib/permissions';
import { customerNoticeTrouble, getStaffRequest } from '@/lib/workshop/appointment-requests';
import type { UserRole } from '@prisma/client';
import { AppointmentDetail } from '@/components/appointments/AppointmentDetail';
export default async function AppointmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session=await auth();
  if(!session?.user.organizationId)return redirect('/login');
  const orgId=session.user.organizationId;
  await requireModule(orgId,'CRM');
  const {id}=await params;
  const [appointment,request,org,workshop,[trouble]]=await Promise.all([
    getAppointmentDetail(orgId,id),
    getStaffRequest(orgId,id),
    prisma.organization.findUniqueOrThrow({where:{id:orgId},select:{timezone:true}}),
    hasModule(orgId,'WORKSHOP'),
    customerNoticeTrouble(orgId,{appointmentId:id}),
  ]);
  if(!appointment)return notFound();
  const item={...appointment,startTime:appointment.startTime.toISOString(),endTime:appointment.endTime.toISOString()};
  return <AppointmentDetail noticeTrouble={trouble?.trouble??null} key={`${orgId}:${org.timezone}:${item.id}:${item.status}:${item.startTime}:${request?.version??0}`} request={request} canAuthorize={can(session.user.role as UserRole,'appointments:authorize')} item={item} timezone={org.timezone} workshop={workshop} canQuote={['OWNER','ADMIN','SUPER_ADMIN'].includes(session.user.role)}/>;
}
