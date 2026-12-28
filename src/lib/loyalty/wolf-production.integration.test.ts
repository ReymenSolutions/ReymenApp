import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { takeWolfSlug } from "@/test/helpers";
import { reconcileWolfPrograms } from "./wolf-production";
import { WOLF_LOYALTY_PLANS } from "./wolf-plans";
const db=new PrismaClient();let orgId:string;const ids:string[]=[];
async function program(name="Nueva promo",goal=11,reward="Bebida gratis",organizationId=orgId){return db.loyaltyProgram.create({data:{organizationId,name,isPrimary:true,versions:{create:{organizationId,version:1,visitGoal:goal,rewardType:"FREE_ITEM",rewardName:reward}}}})}
let release=async()=>{};
beforeAll(async()=>{release=await takeWolfSlug()},60_000);
beforeEach(async()=>{const org=await db.organization.create({data:{slug:"taller-wolf",name:"Wolf validation",n8nWebhookSecret:randomUUID()}});orgId=org.id;ids.push(orgId);await db.organizationModule.createMany({data:["WORKSHOP","LOYALTY"].map(module=>({organizationId:orgId,module:module as "WORKSHOP"|"LOYALTY",status:"ACTIVE" as const}))})});
afterEach(async()=>{await db.auditLog.deleteMany({where:{organizationId:{in:ids}}});await db.loyaltyProgram.deleteMany({where:{organizationId:{in:ids}}});await db.organizationModule.deleteMany({where:{organizationId:{in:ids}}});await db.organization.deleteMany({where:{id:{in:ids}}});ids.length=0});
afterAll(async()=>{await release();await db.$disconnect()});
describe("approved Wolf production benefits",()=>{
  it("preview lists the incorrect benefit and missing approved plans without writing",async()=>{
    await program();const before=await db.loyaltyProgram.findMany({where:{organizationId:orgId}});
    const preview=await reconcileWolfPrograms(db);
    expect(preview.existing[0].benefit).toBe("Bebida gratis");expect(preview.existing[0].action).toBe("PAUSAR");expect(preview.approved).toHaveLength(3);
    expect(await db.loyaltyProgram.findMany({where:{organizationId:orgId}})).toEqual(before);
  });
  it("activates three ten-visit benefits, pauses unused legacy only and is idempotent",async()=>{
    const legacy=await program();
    const other=await db.organization.create({data:{slug:`other-${randomUUID()}`,name:"Other",n8nWebhookSecret:randomUUID()}});ids.push(other.id);const unrelated=await program("Otro club",5,"Bebida gratis",other.id);
    await reconcileWolfPrograms(db,true);await reconcileWolfPrograms(db,true);
    const active=await db.loyaltyProgram.findMany({where:{organizationId:orgId,status:"ACTIVE"},include:{versions:true}});
    expect(active).toHaveLength(3);expect(active.filter(p=>p.isPrimary)).toHaveLength(1);
    for(const p of active){const rule=p.versions.find(v=>v.version===p.currentVersion)!;const expected=WOLF_LOYALTY_PLANS.find(plan=>plan.name===p.name)!;expect(rule.visitGoal).toBe(10);expect(rule.rewardName).toBe(expected.rewardName);expect(rule.rewardType).toBe(expected.rewardType);expect(Number(rule.rewardValue??0)).toBe(Number(expected.rewardValue??0));expect(p.cardTemplate).toBe("premium");expect(p.versions).toHaveLength(1)}
    expect((await db.loyaltyProgram.findUniqueOrThrow({where:{id:legacy.id}})).status).toBe("PAUSED");
    expect((await db.loyaltyProgram.findUniqueOrThrow({where:{id:unrelated.id}})).status).toBe("ACTIVE");
    expect(await db.loyaltyMember.count({where:{organizationId:orgId}})).toBe(0);
  });
  it("blocks all changes if an unapproved active program has an enrolled member",async()=>{
    const old=await program();const member=await db.loyaltyMember.create({data:{organizationId:orgId,programId:old.id,name:"Local validation",whatsapp:"+528100000000",whatsappKey:"8100000000",postalCode:"64000",publicToken:randomUUID(),consentTextVersion:"local",consentAt:new Date(),cycleVisits:3,totalVisits:3}});
    const preview=await reconcileWolfPrograms(db);expect(preview.blockers).toHaveLength(1);
    await expect(reconcileWolfPrograms(db,true)).rejects.toThrow("historial");
    expect(await db.loyaltyProgram.count({where:{organizationId:orgId}})).toBe(1);expect((await db.loyaltyProgram.findUniqueOrThrow({where:{id:old.id}})).status).toBe("ACTIVE");
    expect((await db.loyaltyMember.findUniqueOrThrow({where:{id:member.id}})).cycleVisits).toBe(3);
  });
  it("corrects an unused canonical program by a new immutable version",async()=>{
    const old=await program(WOLF_LOYALTY_PLANS[0].name);
    await reconcileWolfPrograms(db,true);
    const p=await db.loyaltyProgram.findUniqueOrThrow({where:{id:old.id},include:{versions:{orderBy:{version:"asc"}}}});
    expect(p.versions).toHaveLength(2);expect(p.versions[0].rewardName).toBe("Bebida gratis");expect(p.versions[1].rewardName).toBe("10% de descuento");expect(p.currentVersion).toBe(2);
  });
  it("blocks a changed canonical rule with member progress instead of rewriting the goal",async()=>{
    const old=await program(WOLF_LOYALTY_PLANS[0].name);
    await db.loyaltyMember.create({data:{organizationId:orgId,programId:old.id,name:"Local validation",whatsapp:"+528100000001",whatsappKey:"8100000001",postalCode:"64000",publicToken:randomUUID(),consentTextVersion:"local",consentAt:new Date(),cycleVisits:4,totalVisits:4}});
    await expect(reconcileWolfPrograms(db,true)).rejects.toThrow("Regla incompatible con historial");
    const stored=await db.loyaltyProgram.findUniqueOrThrow({where:{id:old.id},include:{versions:true}});
    expect(stored.currentVersion).toBe(1);expect(stored.versions[0].visitGoal).toBe(11);expect(await db.loyaltyProgram.count({where:{organizationId:orgId}})).toBe(1);
  });

  it("pauses a wrong legacy program with zero-progress signups while preserving every membership and token",async()=>{
    const old=await program();
    const member=await db.loyaltyMember.create({data:{organizationId:orgId,programId:old.id,name:"Local validation",whatsapp:"+528100000002",whatsappKey:"8100000002",postalCode:"64000",publicToken:randomUUID(),consentTextVersion:"local",consentAt:new Date()}});
    const preview=await reconcileWolfPrograms(db);expect(preview.blockers).toHaveLength(0);expect(preview.existing[0].membersWithProgress).toBe(0);
    await reconcileWolfPrograms(db,true);
    expect(await db.loyaltyMember.findUniqueOrThrow({where:{id:member.id}})).toEqual(member);
    const stored=await db.loyaltyProgram.findUniqueOrThrow({where:{id:old.id},include:{versions:true}});
    expect(stored.status).toBe("PAUSED");expect(stored.versions[0].rewardName).toBe("Bebida gratis");expect(stored.versions[0].visitGoal).toBe(11);
    expect(await db.loyaltyProgram.count({where:{organizationId:orgId,status:"ACTIVE"}})).toBe(3);
  });
  it("blocks stored spending even if visit and reward ledgers are empty",async()=>{
    const old=await program();
    await db.loyaltyMember.create({data:{organizationId:orgId,programId:old.id,name:"Local validation",whatsapp:"+528100000003",whatsappKey:"8100000003",postalCode:"64000",publicToken:randomUUID(),consentTextVersion:"local",consentAt:new Date(),totalSpent:100}});
    await expect(reconcileWolfPrograms(db,true)).rejects.toThrow("historial");expect(await db.loyaltyProgram.count({where:{organizationId:orgId}})).toBe(1);
  });

});
