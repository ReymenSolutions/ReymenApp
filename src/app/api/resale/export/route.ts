import { auth } from "@/lib/auth";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { buildResaleWorkbook, loadExportRows } from "@/lib/resale/excel-export";

export const runtime = "nodejs";
const ROLES = ["OWNER", "ADMIN", "SUPER_ADMIN", "MANAGER"];

/** Descarga «Control de reventa» en Excel (incluye costos: solo roles con acceso a costos). */
export async function GET() {
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) return new Response(null, { status: 401 });
  if (!ROLES.includes(session.user.role) || !(await hasModule(orgId, "RESALE"))) return new Response(null, { status: 403 });
  const rate = await checkRateLimit(`resale-export:${orgId}:${session.user.id}`, { limit: 30, windowMs: 3_600_000 });
  if (!rate.allowed) return new Response("rate_limited", { status: 429 });
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { name: true } });
  const buf = await buildResaleWorkbook(await loadExportRows(orgId), { orgName: org.name });
  await prisma.auditLog.create({ data: { organizationId: orgId, userId: session.user.id, action: "resale.export.excel", resource: "ResaleProduct", resourceId: orgId } });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Control-de-reventa-${date}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
