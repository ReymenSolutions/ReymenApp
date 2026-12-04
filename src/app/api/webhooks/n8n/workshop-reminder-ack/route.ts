import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { blueprintWebhook } from "@/lib/workshop/blueprint-webhook";
import { recordReminderAck } from "@/lib/workshop/maintenance-reminders";

// Acuse del blueprint de n8n (sent / failed / skipped) para un recordatorio de mantenimiento.
export const POST = blueprintWebhook("workshop-reminder-ack", async (orgId, body) => {
  const result = await recordReminderAck(prisma, orgId, body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.error === "not_found" ? 404 : 400 });
  return NextResponse.json({ ok: true });
});
