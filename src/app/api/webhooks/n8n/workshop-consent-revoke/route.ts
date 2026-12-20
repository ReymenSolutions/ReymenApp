import { NextResponse } from "next/server";
import { blueprintWebhook } from "@/lib/workshop/blueprint-webhook";
import { applyWhatsappOpt } from "@/lib/workshop/appointment-whatsapp";

// Baja por palabra clave (BAJA / STOP) recibida por WhatsApp: el número entra a la lista de bajas y pierde los permisos que ya había dado.
export const POST = blueprintWebhook("workshop-consent-revoke", async (orgId, body) => {
  const { revoked } = typeof body.phone === "string" ? await applyWhatsappOpt(orgId, body.phone, "out") : { revoked: 0 };
  return NextResponse.json({ ok: true, revoked });
});
