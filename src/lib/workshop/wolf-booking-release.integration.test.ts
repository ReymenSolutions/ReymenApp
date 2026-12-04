// @vitest-environment node
import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {prisma} from '@/lib/prisma';
import {createTestOrg,cleanupOrg} from '@/test/helpers';
import {prepareArrival} from './wolf-booking-release';
describe('production reception preparation is scoped and idempotent',()=>{
 let orgId:string,otherId:string,serviceId:string;
 beforeAll(async()=>{orgId=(await createTestOrg('Reception rollout fixture')).id;otherId=(await createTestOrg('Unrelated business fixture')).id;await prisma.organizationModule.create({data:{organizationId:orgId,module:'WORKSHOP',status:'ACTIVE',source:'ADMIN_GRANTED'}});await prisma.service.create({data:{organizationId:otherId,name:'Other service',durationMinutes:90}});});
 afterAll(async()=>{if(orgId)await cleanupOrg(orgId);if(otherId)await cleanupOrg(otherId);});
 it('creates only reception configuration, not appointments or test customers',async()=>{
  serviceId=(await prepareArrival(prisma,orgId)).serviceId;expect((await prepareArrival(prisma,orgId)).serviceId).toBe(serviceId);expect(await prisma.service.count({where:{organizationId:orgId}})).toBe(1);expect(await prisma.availabilityRule.count({where:{organizationId:orgId}})).toBe(6);expect(await prisma.appointment.count({where:{organizationId:orgId}})).toBe(0);expect(await prisma.lead.count({where:{organizationId:orgId}})).toBe(0);expect(await prisma.customer.count({where:{organizationId:orgId}})).toBe(0);expect(await prisma.service.count({where:{organizationId:otherId}})).toBe(1);expect(await prisma.availabilityRule.count({where:{organizationId:otherId}})).toBe(0);
 });
 it('preserves already configured hours',async()=>{await prisma.availabilityRule.updateMany({where:{organizationId:orgId,dayOfWeek:1},data:{startMinute:600}});await prepareArrival(prisma,orgId);expect((await prisma.availabilityRule.findFirstOrThrow({where:{organizationId:orgId,dayOfWeek:1}})).startMinute).toBe(600);});
 it('refuses incompatible service configuration rather than overwriting it',async()=>{await prisma.service.update({where:{id:serviceId},data:{durationMinutes:45}});await expect(prepareArrival(prisma,orgId)).rejects.toThrow('otra configuración');expect((await prisma.service.findUniqueOrThrow({where:{id:serviceId}})).durationMinutes).toBe(45);});
});
