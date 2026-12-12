import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { requireModule, hasModule } from '@/lib/modules';
import { prisma } from '@/lib/prisma';
import { getAppointmentDetail } from '@/lib/appointments/detail';
import { AppointmentDetail } from '@/components/appointments/AppointmentDetail';
export default async function AppointmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session=await auth();
  if(!session?.user.organizationId)return redirect('/login');
  const orgId=session.user.organizationId;
  await requireModule(orgId,'CRM');
  const {id}=await params;
  const [appointment,org,workshop]=await Promise.all([
    getAppointmentDetail(orgId,id),
    prisma.organization.findUniqueOrThrow({where:{id:orgId},select:{timezone:true}}),
    hasModule(orgId,'WORKSHOP'),
  ]);
  if(!appointment)return notFound();
  const item={...appointment,startTime:appointment.startTime.toISOString(),endTime:appointment.endTime.toISOString()};
  return <AppointmentDetail key={`${orgId}:${org.timezone}:${item.id}:${item.status}:${item.startTime}`} item={item} timezone={org.timezone} workshop={workshop} canQuote={['OWNER','ADMIN','SUPER_ADMIN'].includes(session.user.role)}/>;
}
