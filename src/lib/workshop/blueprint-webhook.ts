import { NextRequest, NextResponse } from "next/server";
import { hasModule } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { verifyBlueprintSignature } from "./maintenance-reminders";

/**
 * Entrada de los blueprints genéricos de n8n (X-Timestamp en segundos + X-Signature).
 * Se firma con el secreto PROPIO de la organización (`n8nWebhookSecret`) indicada en ?orgId=.
 */
export function blueprintWebhook(key: string, handle: (orgId: string, body: Record<string, unknown>) => Promise<NextResponse>) {
  return async function POST(req: NextRequest) {
    const orgId = req.nextUrl.searchParams.get("orgId") ?? "";
    const raw = await req.text();
    if (raw.length > 16_384) return NextResponse.json({ error: "too_large" }, { status: 413 });
    const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, isActive: true, n8nWebhookSecret: true } }) : null;
    if (!org || !verifyBlueprintSignature(raw, req.headers.get("x-timestamp") ?? "", req.headers.get("x-signature") ?? "", org.n8nWebhookSecret)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!org.isActive || !(await hasModule(org.id, "WORKSHOP"))) return NextResponse.json({ error: "unavailable" }, { status: 403 });
    const rate = await checkRateLimit(`webhook:${key}:${org.id}`, { limit: 240, windowMs: 60_000 });
    if (!rate.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } });
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "invalid" }, { status: 400 });
    return handle(org.id, body as Record<string, unknown>);
  };
}
