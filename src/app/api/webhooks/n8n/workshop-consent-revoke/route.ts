import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { blueprintWebhook } from "@/lib/workshop/blueprint-webhook";
import { revokeConsentByPhone } from "@/lib/workshop/maintenance-reminders";

// Baja por palabra clave (BAJA / STOP) recibida por WhatsApp: revoca el permiso de recordatorios.
export const POST = blueprintWebhook("workshop-consent-revoke", async (orgId, body) => {
  const revoked = await revokeConsentByPhone(prisma, orgId, body.phone);
  return NextResponse.json({ ok: true, revoked });
});
