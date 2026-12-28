import { createHash } from "node:crypto";
import { syncAppointmentTask } from "@/lib/workshop/auto-tasks";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getWolfLandingOrg } from "./landing";
import { hasModule } from "@/lib/modules";
import { sameWebContact } from "./customers";
import { workshopClosedDays } from "./business";
import { METRIC_KEYS, recordMetric } from "@/lib/metrics";
import { getOrgLimits } from "@/lib/plans";
import { normalizeWhatsapp } from "@/lib/public-api";
import { phoneKey } from "@/lib/phone";
import { dayKeyFromString, localDateString, zonedMinuteToUtc } from "@/lib/business-day";
import { appointmentOverlaps, BLOCKING_APPOINTMENT_STATUSES, MAX_APPOINTMENT_BUFFER_MS } from "@/lib/appointments/overlap";

export class ArrivalBookingError extends Error { constructor(public code: string) { super(code); } }
export const arrivalBookingSchema = z.object({
  requestKey: z.string().uuid(), name: z.string().trim().min(2).max(120), phone: z.string().trim().min(10).max(30),
  startsAt: z.string().datetime({ offset: true }), consent: z.literal(true), source: z.enum(["web", "smartcard"]).default("web"),
  marca: z.string().trim().max(80).optional(), modelo: z.string().trim().max(80).optional(),
  placas: z.string().trim().max(20).optional(), notes: z.string().trim().max(1500).optional(), website: z.string().max(200).optional(),
}).strict();
export type ArrivalBookingInput = z.infer<typeof arrivalBookingSchema>;
const LIVE = [...BLOCKING_APPOINTMENT_STATUSES];
const MAX_DAYS = 30;
/** Organización y servicio de recepción, o error si las citas públicas no están encendidas. */
export async function arrivalContext() {
  if (process.env.WORKSHOP_WOLF_BOOKING_ENABLED !== "true") throw new ArrivalBookingError("unavailable");
  const org = await getWolfLandingOrg();
  if (!org || !(await prisma.organization.findFirst({where:{id:org.id,slug:"taller-wolf",isActive:true},select:{id:true}})) || !(await hasModule(org.id, "CRM"))) throw new ArrivalBookingError("unavailable");
  const serviceId = process.env.WORKSHOP_WOLF_ARRIVAL_SERVICE_ID;
  if (!serviceId) throw new ArrivalBookingError("not_configured");
  return { orgId: org.id, serviceId };
}
export async function arrivalConfiguration(tx: Prisma.TransactionClient, orgId: string, serviceId: string) {
  const org = await tx.organization.findUniqueOrThrow({where:{id:orgId},select:{timezone:true}});
  const service = await tx.service.findFirst({where:{id:serviceId,organizationId:orgId,isActive:true}});
  const rules = await tx.availabilityRule.findMany({where:{organizationId:orgId,isActive:true}});
  if (!service || !rules.length || service.durationMinutes < 5 || service.durationMinutes > 240 || service.bufferMinutes < 0 || service.bufferMinutes > 1440) throw new ArrivalBookingError("not_configured");
  return { timezone:org.timezone,service,rules,closedDays:await workshopClosedDays(tx,orgId) };
}
function boundaries(timezone: string, now: Date) {
  const today=localDateString(now,timezone);const max=dayKeyFromString(today);max.setUTCDate(max.getUTCDate()+MAX_DAYS);
  return {today,maxDate:max.toISOString().slice(0,10)};
}
/** Horarios libres de un día. `durationMinutes`: cuánto dura esta cita, si no es la visita normal. `excludeAppointmentId`: la cita que se está moviendo no se estorba a sí misma. */
export async function arrivalSlotsInTx(tx: Prisma.TransactionClient, orgId: string, config: Awaited<ReturnType<typeof arrivalConfiguration>>, day: string, now: Date, excludeAppointmentId?: string, durationMinutes = config.service.durationMinutes) {
  let date: Date;try {if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error("date");date=dayKeyFromString(day);}catch{throw new ArrivalBookingError("date_invalid");}
  const {today,maxDate}=boundaries(config.timezone,now);
  if(day<today||day>maxDate)throw new ArrivalBookingError("date_invalid");
  if(config.closedDays.includes(day))return [];
  const dayStart=zonedMinuteToUtc(day,0,config.timezone),dayEnd=zonedMinuteToUtc(day,1440,config.timezone);
  const busy=await tx.appointment.findMany({where:{organizationId:orgId,...(excludeAppointmentId?{id:{not:excludeAppointmentId}}:{}),status:{in:LIVE},startTime:{lt:new Date(dayEnd.getTime()+MAX_APPOINTMENT_BUFFER_MS)},endTime:{gt:new Date(dayStart.getTime()-MAX_APPOINTMENT_BUFFER_MS)}},select:{startTime:true,endTime:true,service:{select:{bufferMinutes:true}}}});
  const candidates=new Map<string,Date>();
  for(const rule of config.rules.filter(r=>r.dayOfWeek===date.getUTCDay())) {
    for(let minute=rule.startMinute;minute+durationMinutes<=rule.endMinute;minute+=config.service.durationMinutes) {
      const start=zonedMinuteToUtc(day,minute,config.timezone);const end=new Date(start.getTime()+(durationMinutes+config.service.bufferMinutes)*60_000);
      if(start>now&&!busy.some(existing=>appointmentOverlaps(existing,start,end)))candidates.set(start.toISOString(),start);
    }
  }
  return [...candidates.keys()].sort();
}
export async function getArrivalSlots(day?: string, now=new Date()) {
  const {orgId,serviceId}=await arrivalContext();
  return prisma.$transaction(async tx=>{
    const config=await arrivalConfiguration(tx,orgId,serviceId);
    return {timezone:config.timezone,...boundaries(config.timezone,now),intervalMinutes:config.service.durationMinutes,slots:day?await arrivalSlotsInTx(tx,orgId,config,day,now):[]};
  });
}
export async function bookArrival(raw: ArrivalBookingInput, now=new Date()) {
  const data=arrivalBookingSchema.parse(raw);
  const phone=normalizeWhatsapp(data.phone);if(!phone||!phoneKey(phone))throw new ArrivalBookingError("invalid");
  const {orgId,serviceId}=await arrivalContext();
  const normalized={...data,phone,website:undefined};
  const digest=createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
  const limit=(await getOrgLimits(orgId)).leads;
  // Retry serialization conflicts with a fresh snapshot before deciding a slot is taken.
  for (let attempt = 0; attempt < 3; attempt++) {
  try {
    const result = await prisma.$transaction(async tx=>{
      const existing=await tx.appointment.findFirst({where:{organizationId:orgId,source:{in:["wolf_web","wolf_smartcard"]},metadata:{path:["requestKey"],equals:data.requestKey}},select:{metadata:true}});
      if(existing){if((existing.metadata as Prisma.JsonObject)?.payloadHash!==digest)throw new ArrivalBookingError("request_conflict");return {success:true,startsAt:data.startsAt,created:false,newLead:false};}
      const config=await arrivalConfiguration(tx,orgId,serviceId);
      const start=new Date(data.startsAt),day=localDateString(start,config.timezone);
      if(!(await arrivalSlotsInTx(tx,orgId,config,day,now)).includes(start.toISOString()))throw new ArrivalBookingError("slot_unavailable");
      const known=await sameWebContact(tx,orgId,data.name,phone);
      if(!known&&limit!==null){await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plancap:${orgId}:leads`}))`;if(await tx.lead.count({where:{organizationId:orgId,deletedAt:null}})>=limit)throw new ArrivalBookingError("capacity");}
      const vehicle={marca:data.marca||null,modelo:data.modelo||null,placas:data.placas?.toUpperCase()||null};
      const consent={contactForAppointment:true,at:now.toISOString(),version:"wolf-arrival-v1"};
      const lead=known??await tx.lead.create({data:{organizationId:orgId,name:data.name,phone,phoneKey:phoneKey(phone),source:data.source==="smartcard"?"smartcard":"landing",tags:["workshop","appointment"],doNotContact:true,metadata:{channel:data.source,landing:"taller-wolf",vehicle,servicioFalla:data.notes||"Visita al taller",consent}},select:{id:true}});
      const appointment=await tx.appointment.create({data:{organizationId:orgId,leadId:lead.id,serviceId:config.service.id,title:"Visita al taller · recepción",description:["Horario de llegada. No garantiza atención inmediata ni inicio de reparación.",data.notes,[vehicle.marca,vehicle.modelo,vehicle.placas].filter(Boolean).join(" · ")].filter(Boolean).join("\n"),startTime:start,endTime:new Date(start.getTime()+config.service.durationMinutes*60_000),status:"SCHEDULED",source:data.source==="smartcard"?"wolf_smartcard":"wolf_web",metadata:{requestKey:data.requestKey,payloadHash:digest,vehicle,consent}},select:{id:true}});
      await tx.auditLog.create({data:{organizationId:orgId,action:"workshop.arrival_booked",resource:"Appointment",resourceId:appointment.id,metadata:{source:data.source}}});
      return {success:true,startsAt:start.toISOString(),created:true,newLead:!known,id:appointment.id};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,maxWait:15000,timeout:30000});
    if("id" in result&&result.id)await syncAppointmentTask(orgId,result.id);
    if(result.created)await Promise.all([recordMetric(orgId,METRIC_KEYS.APPOINTMENTS_BOOKED,1,now),...(result.newLead?[recordMetric(orgId,METRIC_KEYS.LEADS_CAPTURED,1,now)]:[])]);
    return {success:result.success,startsAt:result.startsAt};
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      if (attempt < 2) { await new Promise(resolve => setTimeout(resolve, 20 + Math.random() * 40)); continue; }
      throw new ArrivalBookingError("slot_unavailable");
    }
    throw error;
  }
  }
  throw new ArrivalBookingError("slot_unavailable");
}
