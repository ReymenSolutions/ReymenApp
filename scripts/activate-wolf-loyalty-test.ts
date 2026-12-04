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
      await tx.organizationModule.upsert({
        where: { organizationId_module: { organizationId: org.id, module: "LOYALTY" } },
        create: { organizationId: org.id, module: "LOYALTY", status: "ACTIVE", source: "ADMIN_GRANTED", notes: "Programas Wolf aprobados para TEST." },
        update: { status: "ACTIVE", suspendedAt: null, cancelledAt: null },
      });
      await tx.auditLog.create({ data: { organizationId: org.id, action: "loyalty.wolf_test_activation", resource: "LoyaltyProgram", metadata: { programs: rows } } });
      return rows;
    });
    console.table(result);
    console.log("✓ Tres programas activos en TEST con diseño Wolf. No se modificaron socios ni visitas.");
  } finally { await db.$disconnect(); }
}
main().catch((err) => { console.error(err instanceof Error ? err.message : "Error de activación"); process.exitCode = 1; });
