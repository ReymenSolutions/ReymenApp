import type { PrismaClient } from "@prisma/client";
import { WOLF_LOYALTY_PLANS } from "./wolf-plans";
import { WOLF_LOYALTY_STYLE } from "./branding";

/** Explicit production maintenance, never called by page rendering or migrations. */
export async function reconcileWolfPrograms(db: PrismaClient, apply = false) {
  return db.$transaction(async tx => {
    const org = await tx.organization.findUnique({ where: { slug: "taller-wolf" }, select: { id: true, isActive: true } });
    if (!org?.isActive) throw Error("No existe Taller Wolf activo en esta base.");
    if (apply) await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${org.id} FOR UPDATE`;
    const modules = await tx.organizationModule.count({ where: { organizationId: org.id, module: { in: ["WORKSHOP", "LOYALTY"] }, status: "ACTIVE" } });
    if (modules !== 2) throw Error("Activa WORKSHOP y LOYALTY para Wolf antes de continuar.");
    const existing = await tx.loyaltyProgram.findMany({ where: { organizationId: org.id }, include: { versions: true, _count: { select: { members: true, visits: true, rewards: true } } }, orderBy: { createdAt: "asc" } });
    const history = (p: typeof existing[number]) => p._count.members + p._count.visits + p._count.rewards > 0;
    const blockers: string[] = [];
    const planned = WOLF_LOYALTY_PLANS.map(plan => {
      const matches = existing.filter(p => p.name === plan.name);
      if (matches.length > 1) throw Error(`Programa duplicado: ${plan.name}. Requiere revisión manual.`);
      const program = matches[0];
      if (program && (program.scope !== "ORGANIZATION" || program.branchId)) throw Error(`Alcance incompatible: ${plan.name}.`);
      const rule = program?.versions.find(v => v.version === program.currentVersion);
      if (program && !rule) throw Error(`Regla vigente ausente: ${plan.name}.`);
      const coreMatches = !!rule && rule.ruleType === "VISITS" && rule.visitGoal === plan.visitGoal && rule.rewardType === plan.rewardType && Number(rule.rewardValue ?? 0) === Number(plan.rewardValue ?? 0) && rule.rewardName === plan.rewardName;
      if (program && !coreMatches && history(program)) blockers.push(`Regla incompatible con historial: ${program.name}`);
      const exact = coreMatches && rule?.rewardDescription === plan.rewardDescription && rule?.rewardHeadline === plan.rewardHeadline;
      return { plan, program, exact };
    });
    const legacy = existing.filter(p => !WOLF_LOYALTY_PLANS.some(plan => plan.name === p.name));
    for (const p of legacy) if (p.status === "ACTIVE" && history(p)) blockers.push(`Programa ajeno a beneficios aprobados con historial: ${p.name}`);
    const report = {
      mode: apply ? "apply" : "preview", blockers,
      approved: planned.map(({plan,program,exact}) => ({ name: plan.name, visits: plan.visitGoal, benefit: plan.rewardName, action: !program ? "CREAR" : exact ? "ACTIVAR / CONSERVAR" : "NUEVA VERSION" })),
      existing: existing.map(p => ({ name: p.name, status: p.status, visits: p.versions.find(v=>v.version===p.currentVersion)?.visitGoal, benefit: p.versions.find(v=>v.version===p.currentVersion)?.rewardName, members:p._count.members, recordedVisits:p._count.visits, rewards:p._count.rewards, action: legacy.some(l=>l.id===p.id) ? p.status === "PAUSED" ? "CONSERVAR EN PAUSA" : history(p) ? "REVISION REQUERIDA" : "PAUSAR" : "BENEFICIO APROBADO" })),
    };
    if (!apply) return report;
    if (blockers.length) throw Error(`No se cambió ningún programa: ${blockers.join("; ")}. Revisar antes de modificar compromisos existentes.`);
    const ids: string[] = [];
    for (const { plan, program, exact } of planned) {
      if (!program) {
        const created = await tx.loyaltyProgram.create({ data: { organizationId: org.id, name: plan.name, description: plan.description, status:"ACTIVE", scope:"ORGANIZATION", ...WOLF_LOYALTY_STYLE, versions:{create:{organizationId:org.id,version:1,visitGoal:plan.visitGoal,rewardType:plan.rewardType,rewardValue:plan.rewardValue,rewardName:plan.rewardName,rewardDescription:plan.rewardDescription,rewardHeadline:plan.rewardHeadline}} } });
        ids.push(created.id);
      } else {
        const nextVersion = Math.max(...program.versions.map(v=>v.version)) + 1;
        if (!exact) await tx.loyaltyProgramVersion.create({ data:{organizationId:org.id,programId:program.id,version:nextVersion,visitGoal:plan.visitGoal,rewardType:plan.rewardType,rewardValue:plan.rewardValue,rewardName:plan.rewardName,rewardDescription:plan.rewardDescription,rewardHeadline:plan.rewardHeadline} });
        await tx.loyaltyProgram.update({where:{id:program.id,organizationId:org.id},data:{status:"ACTIVE",description:plan.description,...WOLF_LOYALTY_STYLE,...(!exact?{currentVersion:nextVersion}:{})}});
        ids.push(program.id);
      }
    }
    const primary = planned.find(({program})=>program?.isPrimary)?.program?.id ?? ids[0];
    await tx.loyaltyProgram.updateMany({where:{organizationId:org.id,isPrimary:true},data:{isPrimary:false}});
    for (const p of legacy) if (p.status === "ACTIVE") await tx.loyaltyProgram.update({where:{id:p.id,organizationId:org.id},data:{status:"PAUSED",isPrimary:false}});
    await tx.loyaltyProgram.update({where:{id:primary,organizationId:org.id},data:{isPrimary:true}});
    await tx.auditLog.create({data:{organizationId:org.id,action:"loyalty.wolf_production_programs_reconciled",resource:"LoyaltyProgram",metadata:{approved:ids,paused:legacy.filter(p=>p.status==="ACTIVE").map(p=>p.id)}}});
    return report;
  });
}
