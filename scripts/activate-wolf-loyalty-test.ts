import { PrismaClient } from "@prisma/client";
import { WOLF_LOYALTY_PLANS } from "../src/lib/loyalty/wolf-plans";
import { WOLF_LOYALTY_STYLE } from "../src/lib/loyalty/branding";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (process.env.REYMEN_ENV !== "test" || url.pathname !== "/reymen_test" || !["reymen-test-postgres", "127.0.0.1", "localhost"].includes(url.hostname)) {
    throw new Error("Solo se permite la base reymen_test del entorno TEST.");
  }
  const db = new PrismaClient();
  try {
    const result = await db.$transaction(async (tx) => {
      const org = await tx.organization.findUnique({ where: { slug: "taller-wolf" }, select: { id: true, isActive: true } });
      if (!org?.isActive) throw new Error("No existe Taller Wolf activo en TEST.");
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${org.id} FOR UPDATE`;
      const workshop = await tx.organizationModule.findUnique({ where: { organizationId_module: { organizationId: org.id, module: "WORKSHOP" } } });
      if (workshop?.status !== "ACTIVE") throw new Error("WORKSHOP debe estar activo para Taller Wolf.");
      const rows: { name: string; status: string; visits: number }[] = [];
      for (const plan of WOLF_LOYALTY_PLANS) {
        const found = await tx.loyaltyProgram.findMany({ where: { organizationId: org.id, name: plan.name, scope: "ORGANIZATION" } });
        if (found.length > 1) throw new Error(`Hay programas duplicados: ${plan.name}. Revisar antes de activar.`);
        let program = found[0];
        if (program) {
          const rule = await tx.loyaltyProgramVersion.findUniqueOrThrow({ where: { programId_version: { programId: program.id, version: program.currentVersion } } });
          if (rule.visitGoal !== 10 || rule.rewardType !== plan.rewardType || Number(rule.rewardValue ?? 0) !== Number(plan.rewardValue ?? 0) || rule.rewardName !== plan.rewardName) {
            throw new Error(`El programa ${plan.name} tiene otra regla. Se conserva su historial; revisar manualmente.`);
          }
          program = await tx.loyaltyProgram.update({ where: { id: program.id }, data: { status: "ACTIVE", ...WOLF_LOYALTY_STYLE } });
        } else {
          const primary = await tx.loyaltyProgram.findFirst({ where: { organizationId: org.id, isPrimary: true } });
          program = await tx.loyaltyProgram.create({ data: {
            organizationId: org.id, name: plan.name, description: plan.description,
            status: "ACTIVE", isPrimary: !primary, scope: "ORGANIZATION", ...WOLF_LOYALTY_STYLE,
            versions: { create: { organizationId: org.id, version: 1, visitGoal: 10, rewardType: plan.rewardType,
              rewardValue: plan.rewardValue, rewardName: plan.rewardName, rewardDescription: plan.rewardDescription, rewardHeadline: plan.rewardHeadline } },
          } });
        }
        rows.push({ name: program.name, status: program.status, visits: 10 });
      }
      // El programa de muestra con premio de otro giro. Sin avance de nadie se pausa; con avance se le pone una regla nueva con un
      // premio aprobado: conserva visitas, meta, versiones anteriores y premios ya ganados. No se borra nada.
      const oil = WOLF_LOYALTY_PLANS[1];
      const others = await tx.loyaltyProgram.findMany({ where: { organizationId: org.id, status: "ACTIVE", name: { notIn: WOLF_LOYALTY_PLANS.map((plan) => plan.name) } }, include: { versions: true, _count: { select: { members: true, visits: true, rewards: true } } } });
      for (const program of others) {
        const rule = program.versions.find((version) => version.version === program.currentVersion);
        if (!rule || !/bebida|café|cafe|comida|postre/i.test(`${rule.rewardName} ${rule.rewardDescription ?? ""} ${rule.rewardHeadline ?? ""}`)) continue;
        if (program._count.members + program._count.visits + program._count.rewards === 0) {
          await tx.loyaltyProgram.update({ where: { id: program.id }, data: { status: "PAUSED", isPrimary: false } });
          rows.push({ name: program.name, status: "PAUSED", visits: rule.visitGoal });
          continue;
        }
        const version = Math.max(...program.versions.map((v) => v.version)) + 1;
        await tx.loyaltyProgramVersion.create({ data: { organizationId: org.id, programId: program.id, version, visitGoal: rule.visitGoal, rewardType: oil.rewardType, rewardValue: oil.rewardValue,
          rewardName: oil.rewardName, rewardDescription: `Un cambio de aceite gratis al completar ${rule.visitGoal} visitas.`, rewardHeadline: `${rule.visitGoal} visitas · ${oil.rewardName}` } });
        await tx.loyaltyProgram.update({ where: { id: program.id }, data: { currentVersion: version } });
        rows.push({ name: program.name, status: `premio: ${oil.rewardName}`, visits: rule.visitGoal });
      }
      if (!(await tx.loyaltyProgram.findFirst({ where: { organizationId: org.id, isPrimary: true } }))) {
        const first = await tx.loyaltyProgram.findFirstOrThrow({ where: { organizationId: org.id, name: WOLF_LOYALTY_PLANS[0].name } });
        await tx.loyaltyProgram.update({ where: { id: first.id }, data: { isPrimary: true } });
      }
      await tx.organizationModule.upsert({
        where: { organizationId_module: { organizationId: org.id, module: "LOYALTY" } },
        create: { organizationId: org.id, module: "LOYALTY", status: "ACTIVE", source: "ADMIN_GRANTED", notes: "Programas Wolf aprobados para TEST." },
        update: { status: "ACTIVE", suspendedAt: null, cancelledAt: null },
      });
      await tx.auditLog.create({ data: { organizationId: org.id, action: "loyalty.wolf_test_activation", resource: "LoyaltyProgram", metadata: { programs: rows } } });
      return rows;
    });
    console.table(result);
    console.log("✓ Lealtad de Wolf lista en TEST: tres programas aprobados y ningún premio de otro giro. No se modificaron socios ni visitas.");
  } finally { await db.$disconnect(); }
}
main().catch((err) => { console.error(err instanceof Error ? err.message : "Error de activación"); process.exitCode = 1; });
