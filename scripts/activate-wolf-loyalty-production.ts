import { PrismaClient } from "@prisma/client";
import { reconcileWolfPrograms } from "../src/lib/loyalty/wolf-production";
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (process.env.REYMEN_ENV !== "production" || url.hostname.startsWith("reymen-test") || url.pathname === "/reymen_test") throw Error("Requiere la base de PRODUCCION; TEST no se permite aquí.");
  const db = new PrismaClient();
  try {
    const apply = process.argv.includes("--apply");
    const result = await reconcileWolfPrograms(db, apply);
    console.log("Programas actuales (sin datos personales):"); console.table(result.existing);
    console.log("Beneficios aprobados:"); console.table(result.approved);
    if (result.blockers.length) { console.error(result.blockers.join("\n")); process.exitCode=2; }
    else console.log(apply ? "✓ Tres beneficios Wolf activos, todos a 10 visitas. Programas ajenos sin progreso ni premios puestos en pausa; inscripciones y enlaces conservados. Historial y recompensas conservados." : "Vista previa: no se cambió ningún registro.");
  } finally { await db.$disconnect(); }
}
main().catch(e=>{console.error(e?.code ? `No se aplicaron cambios (${e.code}).` : e.message);process.exitCode=1;});
