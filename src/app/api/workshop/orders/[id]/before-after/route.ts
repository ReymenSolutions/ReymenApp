import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { BEFORE_AFTER_MAX_CAPTION, BEFORE_AFTER_MAX_PHOTOS, buildBeforeAfterPdf } from "@/lib/workshop/before-after-pdf";

export const runtime = "nodejs";

const Body = z.object({
  lang: z.enum(["es", "en"]).default("es"),
  photos: z.array(z.object({ id: z.string().min(1).max(64), caption: z.string().max(BEFORE_AFTER_MAX_CAPTION).default("") })).min(1).max(BEFORE_AFTER_MAX_PHOTOS),
});

/** Genera al momento el documento «Antes y después» con las fotos elegidas. No guarda nada. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const session = await auth();
  const orgId = session?.user.organizationId;
  if (!orgId) return new Response(null, { status: 401 });
  if (!["OWNER", "ADMIN", "SUPER_ADMIN"].includes(session.user.role) || !(await hasModule(orgId, "WORKSHOP"))) return new Response(null, { status: 403 });
  const rate = await checkRateLimit(`workshop-before-after:${orgId}:${session.user.id}`, { limit: 30, windowMs: 3600_000 });
  if (!rate.allowed) return Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds ?? 3600) } });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid" }, { status: 400 });
  const ids = parsed.data.photos.map((p) => p.id);
  if (new Set(ids).size !== ids.length) return Response.json({ error: "invalid" }, { status: 400 });
  const { id } = await params;
  const order = await prisma.workshopWorkOrder.findFirst({
    where: { id, organizationId: orgId },
    select: {
      folio: true, entregadaEn: true, createdAt: true,
      quote: { select: { servicioTitulo: true } },
      vehicle: { select: { marca: true, modelo: true, anio: true, placas: true } },
      photos: { where: { id: { in: ids } }, select: { id: true, phase: true, bytes: true } },
      organization: { select: { name: true, timezone: true } },
    },
  });
  if (!order) return new Response(null, { status: 404 });
  // Todas las fotos deben pertenecer a esta orden y organización.
  if (order.photos.length !== ids.length) return new Response(null, { status: 404 });
  const byId = new Map(order.photos.map((p) => [p.id, p]));
  const isWolf = process.env.WORKSHOP_WOLF_ORG_ID === orgId;
  const logoPng = isWolf ? await readFile(join(process.cwd(), "public", "taller-wolf-logo-limpio.png")).catch(() => null) : null;
  let bytes: Uint8Array;
  try {
    bytes = await buildBeforeAfterPdf({
      brand: isWolf ? { name: "Taller Wolf", tagline: "Mecánica que te respalda", logoPng } : { name: order.organization.name },
      folio: order.folio,
      service: order.quote.servicioTitulo,
      vehicle: order.vehicle,
      date: order.entregadaEn ?? order.createdAt,
      timezone: order.organization.timezone || "America/Monterrey",
      lang: parsed.data.lang,
      photos: parsed.data.photos.map((p) => { const photo = byId.get(p.id)!; return { phase: photo.phase, caption: p.caption, bytes: photo.bytes }; }),
    });
  } catch { return Response.json({ error: "photo_unreadable" }, { status: 422 }); }
  const filename = `${order.folio}-${parsed.data.lang === "es" ? "antes-despues" : "before-after"}.pdf`.replace(/[^\w.-]+/g, "-");
  return new Response(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
