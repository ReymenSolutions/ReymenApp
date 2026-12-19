import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateOrgRequest } from "@/lib/api-key-auth";
import { hasModule } from "@/lib/modules";
import { checkRateLimit } from "@/lib/rate-limit";
import { UserError } from "@/lib/user-error";
import { agentDescribe, agentProductShared, agentReply, agentReserve, agentValidate, scanInboundMessage } from "@/lib/resale/agent";

/**
 * Fase 2 — acciones del agente (n8n): POST ?orgId=… con X-Api-Key = n8nWebhookSecret.
 * { action: "reply" | "validate" | "reserve" | "scan" | "product_shared" | "describe", ... }. Reymen NO envía mensajes: responde con el
 * texto permitido (`send`) o `send: null` + `escalate: true` para que lo conteste la usuaria.
 */
const ref = { productId: z.string().max(40).nullish(), sku: z.string().max(20).nullish(), inquiryId: z.string().max(40).nullish() };
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reply"), intent: z.enum(["DISPONIBLE", "PRECIO", "OFERTA", "APARTAR", "NO_DISPONIBLE"]), customerOffer: z.string().max(20).nullish(), ...ref }),
  z.object({ action: z.literal("validate"), text: z.string().min(1).max(2000), customerOffer: z.string().max(20).nullish(), reservationConfirmed: z.boolean().optional(), ...ref }),
  z.object({ action: z.literal("reserve"), externalMessageId: z.string().min(1).max(200), contactName: z.string().max(120).nullish(), hours: z.number().int().min(1).max(168).optional(), ...ref }),
  z.object({ action: z.literal("scan"), text: z.string().max(4000) }),
  // WhatsApp: producto compartido en el chat → mensaje + botón «Generar descripción».
  z.object({ action: z.literal("product_shared"), ...ref }),
  // Botón tocado (buttonId = "resale_describe:<productId>") o producto directo → descripción validada.
  z.object({ action: z.literal("describe"), buttonId: z.string().max(256).nullish(), variant: z.number().int().min(0).max(1000).optional(), ...ref }),
]);

export async function POST(req: NextRequest) {
  if (!req.headers.get("x-api-key")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const auth = await authenticateOrgRequest(req);
  if (auth.response) return auth.response;
  const orgId = auth.orgId;
  if (!(await hasModule(orgId, "RESALE"))) return NextResponse.json({ error: "unavailable" }, { status: 403 });
  const rate = await checkRateLimit(`resale-agent:${orgId}`, { limit: 240, windowMs: 60_000 });
  if (!rate.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  let parsed: z.infer<typeof body>;
  try { parsed = body.parse(await req.json()); } catch { return NextResponse.json({ error: "invalid" }, { status: 400 }); }
  try {
    switch (parsed.action) {
      case "reply": return NextResponse.json(await agentReply(orgId, parsed));
      case "validate": return NextResponse.json(await agentValidate(orgId, parsed));
      case "reserve": return NextResponse.json(await agentReserve(orgId, parsed));
      case "scan": return NextResponse.json({ alerts: scanInboundMessage(parsed.text) });
      case "product_shared": return NextResponse.json(await agentProductShared(orgId, parsed));
      case "describe": return NextResponse.json(await agentDescribe(orgId, parsed));
    }
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message, send: null, escalate: true }, { status: 409 });
    throw e;
  }
}
