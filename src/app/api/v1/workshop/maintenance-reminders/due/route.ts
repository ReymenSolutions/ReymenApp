import { NextRequest, NextResponse } from "next/server";
import { authenticateOrgRequest } from "@/lib/api-key-auth";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { dueMaintenanceReminders } from "@/lib/workshop/maintenance-reminders";

// n8n (blueprint «Barrido programado»): GET ?orgId=…&template=…&language=… con X-Api-Key = n8nWebhookSecret
// de la organización. Devuelve teléfonos, así que no se acepta la sesión del navegador.
export async function GET(req: NextRequest) {
  if (!req.headers.get("x-api-key")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const authResult = await authenticateOrgRequest(req);
  if (authResult.response) return authResult.response;
  const orgId = authResult.orgId;
  if (!(await hasModule(orgId, "WORKSHOP"))) return NextResponse.json({ error: "unavailable" }, { status: 403 });
  const template = (req.nextUrl.searchParams.get("template") || "recordatorio_mantenimiento").slice(0, 100);
  const language = (req.nextUrl.searchParams.get("language") || "es_MX").slice(0, 10);
  if (!/^[a-z0-9_]+$/.test(template) || !/^[a-z]{2}(_[A-Z]{2})?$/.test(language)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const base = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
  const callbackUrl = `${base}/api/webhooks/n8n/workshop-reminder-ack?orgId=${encodeURIComponent(orgId)}`;
  const reminders = await dueMaintenanceReminders(prisma, orgId, { callbackUrl, template, language });
  return NextResponse.json({ reminders });
}
