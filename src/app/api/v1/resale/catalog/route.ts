import { NextRequest, NextResponse } from "next/server";
import { authenticateOrgRequest } from "@/lib/api-key-auth";
import { hasModule } from "@/lib/modules";
import { agentCatalog } from "@/lib/resale/agent";

// Fase 2 (n8n / agente): GET ?orgId=… con X-Api-Key = n8nWebhookSecret. Productos disponibles con precio
// publicado y concesiones permitidas. Nunca incluye costo ni piso.
export async function GET(req: NextRequest) {
  if (!req.headers.get("x-api-key")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const auth = await authenticateOrgRequest(req);
  if (auth.response) return auth.response;
  if (!(await hasModule(auth.orgId, "RESALE"))) return NextResponse.json({ error: "unavailable" }, { status: 403 });
  return NextResponse.json({ products: await agentCatalog(auth.orgId) });
}
