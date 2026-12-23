// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { cleanupOrg, createTestOrg } from '@/test/helpers';
import { arrivalBookingSchema, bookArrival, getArrivalSlots } from './arrival-booking';
vi.mock('@/lib/auth', () => ({ auth: async () => null }));

// Use only the disposable database configured by TEST_DATABASE_URL.
describe('Wolf public arrival booking', () => {
  let orgId: string, serviceId: string;
  const now = new Date('2026-12-04T12:00:00Z');
  const input = (startsAt: string) => ({ requestKey: randomUUID(), name: 'Persona Prueba', phone: '8112345678', startsAt, consent: true as const, source: 'smartcard' as const, marca: 'Auto', modelo: 'Prueba', placas: 'ABC123', notes: 'Revisar ruido' });
  beforeAll(async () => {
    const org = await createTestOrg('Arrival isolated fixture');orgId = org.id;
    // Abort rather than overwrite another organization's slug.
    await prisma.organization.update({ where: { id: orgId }, data: { slug: 'taller-wolf', timezone: 'America/Monterrey', customPlan: true } });
    await prisma.organizationModule.create({ data: { organizationId: orgId, module: 'WORKSHOP', status: 'ACTIVE', source: 'ADMIN_GRANTED' } });
    serviceId = (await prisma.service.create({ data: { organizationId: orgId, name: 'Recepción', durationMinutes: 30, bufferMinutes: 0 } })).id;
    await prisma.availabilityRule.createMany({ data: [1,2,3,4,5,6].map(dayOfWeek => ({ organizationId: orgId, dayOfWeek, startMinute: 540, endMinute: dayOfWeek === 6 ? 900 : 1140 })) });
    vi.stubEnv('WORKSHOP_WOLF_LANDING_ENABLED','true');vi.stubEnv('WORKSHOP_WOLF_ORG_ID',orgId);vi.stubEnv('WORKSHOP_WOLF_BOOKING_ENABLED','true');vi.stubEnv('WORKSHOP_WOLF_ARRIVAL_SERVICE_ID',serviceId);
  });
  afterAll(async () => { vi.unstubAllEnvs();if(orgId)await cleanupOrg(orgId); });
  it('offers 30-minute arrivals in shop timezone; Sunday is closed and horizon is bounded', async () => {
    const slots = await getArrivalSlots('2026-12-07', now);
    expect(slots.intervalMinutes).toBe(30);expect(slots.slots).toHaveLength(20);expect(slots.slots[0]).toBe('2026-12-07T15:00:00.000Z');
    expect((await getArrivalSlots('2026-12-06',now)).slots).toEqual([]);
    expect((await getArrivalSlots('2026-12-05',now)).slots).toHaveLength(12);
    await expect(getArrivalSlots('2026-12-40',now)).rejects.toMatchObject({code:'date_invalid'});
    await expect(getArrivalSlots('2027-01-05',now)).rejects.toMatchObject({code:'date_invalid'});
  });
  it('creates one scheduled appointment and lead atomically, without marketing consent; retry is idempotent', async () => {
    const data=input('2026-12-07T15:00:00.000Z');
    expect(await bookArrival(data,now)).toEqual({success:true,startsAt:data.startsAt});
    expect(await bookArrival(data,now)).toEqual({success:true,startsAt:data.startsAt});
    const rows=await prisma.appointment.findMany({where:{organizationId:orgId},include:{lead:true}});expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({status:'SCHEDULED',source:'wolf_smartcard',serviceId});
    expect(rows[0].description).toContain('No garantiza atención inmediata');expect(rows[0].lead).toMatchObject({doNotContact:true,source:'smartcard'});
    expect(rows[0].lead?.metadata).toMatchObject({vehicle:{placas:'ABC123'},consent:{contactForAppointment:true}});
    expect(await prisma.lead.count({where:{organizationId:orgId}})).toBe(1);
    await expect(bookArrival({...data,notes:'Otro motivo'},now)).rejects.toMatchObject({code:'request_conflict'});
    expect((await getArrivalSlots('2026-12-07',now)).slots).not.toContain(data.startsAt);
  });
  it('concurrent visitors cannot reserve the same arrival or leave an orphan lead', async () => {
    const before=await prisma.lead.count({where:{organizationId:orgId}});
    const responses=await Promise.allSettled([bookArrival({...input('2026-12-07T16:00:00.000Z'),name:'Visita Uno'},now),bookArrival({...input('2026-12-07T16:00:00.000Z'),name:'Visita Dos'},now)]);
    expect(responses.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(responses.find(r=>r.status==='rejected')).toMatchObject({reason:{code:'slot_unavailable'}});
    expect(await prisma.lead.count({where:{organizationId:orgId}})).toBe(before+1);
  });
  it('manual appointments and their buffer block public slots; cancellation releases them', async () => {
    await prisma.service.update({where:{id:serviceId},data:{bufferMinutes:30}});
    const a=await prisma.appointment.create({data:{organizationId:orgId,serviceId,title:'Manual',startTime:new Date('2026-12-08T15:00Z'),endTime:new Date('2026-12-08T15:30Z'),status:'CONFIRMED'}});
    expect((await getArrivalSlots('2026-12-08',now)).slots).not.toContain('2026-12-08T15:30:00.000Z');
    await prisma.appointment.update({where:{id:a.id},data:{status:'CANCELLED'}});
    expect((await getArrivalSlots('2026-12-08',now)).slots).toContain('2026-12-08T15:00:00.000Z');
    await prisma.service.update({where:{id:serviceId},data:{bufferMinutes:0}});
  });
  it('rejects past/off-grid arrivals, missing consent and tenant injection', async () => {
    await expect(bookArrival(input('2026-12-07T15:15:00.000Z'),now)).rejects.toMatchObject({code:'slot_unavailable'});
    await expect(bookArrival(input('2026-12-03T15:00:00.000Z'),now)).rejects.toMatchObject({code:'date_invalid'});
    expect(arrivalBookingSchema.safeParse({...input('2026-12-07T17:00:00Z'),consent:false}).success).toBe(false);
    expect(arrivalBookingSchema.safeParse({...input('2026-12-07T17:00:00Z'),organizationId:'other'}).success).toBe(false);
  });
  it('respects CRM capacity without creating a partial reservation', async () => {
    const leads=await prisma.lead.count({where:{organizationId:orgId}});
    const appointments=await prisma.appointment.count({where:{organizationId:orgId}});
    await prisma.organization.update({where:{id:orgId},data:{customMaxLeads:leads}});
    await expect(bookArrival({...input('2026-12-09T15:00:00.000Z'),name:'Contacto Nuevo'},now)).rejects.toMatchObject({code:'capacity'});
    expect(await prisma.lead.count({where:{organizationId:orgId}})).toBe(leads);
    expect(await prisma.appointment.count({where:{organizationId:orgId}})).toBe(appointments);
    await prisma.organization.update({where:{id:orgId},data:{customMaxLeads:null}});
  });
  it('fails closed with disabled feature, wrong tenant/service or absent availability', async () => {
    vi.stubEnv('WORKSHOP_WOLF_BOOKING_ENABLED','false');await expect(getArrivalSlots(undefined,now)).rejects.toMatchObject({code:'unavailable'});vi.stubEnv('WORKSHOP_WOLF_BOOKING_ENABLED','true');
    vi.stubEnv('WORKSHOP_WOLF_ARRIVAL_SERVICE_ID','not-this-tenant');await expect(getArrivalSlots(undefined,now)).rejects.toMatchObject({code:'not_configured'});vi.stubEnv('WORKSHOP_WOLF_ARRIVAL_SERVICE_ID',serviceId);
    await prisma.organization.update({where:{id:orgId},data:{slug:'different-tenant'}});await expect(getArrivalSlots(undefined,now)).rejects.toMatchObject({code:'unavailable'});await prisma.organization.update({where:{id:orgId},data:{slug:'taller-wolf'}});
    await prisma.availabilityRule.updateMany({where:{organizationId:orgId},data:{isActive:false}});await expect(getArrivalSlots('2026-12-07',now)).rejects.toMatchObject({code:'not_configured'});
  });
});
