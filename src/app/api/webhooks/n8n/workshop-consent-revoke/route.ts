import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { blueprintWebhook } from "@/lib/workshop/blueprint-webhook";
import { revokeStatusConsentByPhone } from "@/lib/workshop/appointment-requests";
import { revokeConsentByPhone } from "@/lib/workshop/maintenance-reminders";

// Baja por palabra clave (BAJA / STOP) recibida por WhatsApp: revoca el permiso de recordatorios y el de avisos de citas.
export const POST = blueprintWebhook("workshop-consent-revoke", async (orgId, body) => {
  const revoked = await revokeConsentByPhone(prisma, orgId, body.phone);
  await revokeStatusConsentByPhone(orgId, body.phone);
  return NextResponse.json({ ok: true, revoked });
});
