import { NextResponse } from "next/server";
import { isIP } from "node:net";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { UserError } from "@/lib/user-error";
import { getWolfLandingOrg, submitWolfInquiry, wolfInquirySchema } from "@/lib/workshop/landing";

const MAX_BODY_BYTES = 8 * 1024;
const HOUR = 60 * 60 * 1000;

function limited(retryAfter: number | undefined) {
  return NextResponse.json({ error: "rate_limited" }, {
    status: 429,
    headers: { "Retry-After": String(retryAfter ?? HOUR / 1000), "Cache-Control": "no-store" },
  });
}

async function smallJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Empty body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); throw new Error("Body too large"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function POST(request: Request) {
  const allowedOrigins = [new URL(request.url).origin];
  if (process.env.WORKSHOP_WOLF_SITE_ORIGIN) {
    try { allowedOrigins.push(new URL(process.env.WORKSHOP_WOLF_SITE_ORIGIN).origin); }
    catch { console.error("[workshop/inquiry] WORKSHOP_WOLF_SITE_ORIGIN inválido"); }
  }
  if (!allowedOrigins.includes(request.headers.get("origin") ?? "")) return NextResponse.json({ error: "origin" }, { status: 403 });
  const org = await getWolfLandingOrg();
  if (!org) return NextResponse.json({ error: "unavailable" }, { status: 404 });
  const ip = clientIp(request);
  const visitor = ip && isIP(ip) ? ip : "unknown";
  const limit = await checkRateLimit(`workshop-wolf-inquiry:${org.id}:${visitor}`, { limit: 6, windowMs: HOUR });
  if (!limit.allowed) return limited(limit.retryAfterSeconds);
  let body: unknown;
  try { body = await smallJson(request); }
  catch { return NextResponse.json({ error: "invalid" }, { status: 400 }); }
  const parsed = wolfInquirySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (parsed.data.website) return NextResponse.json({ success: true });
  const organizationLimit = await checkRateLimit(`workshop-wolf-inquiry-total:${org.id}`, { limit: 120, windowMs: HOUR });
  if (!organizationLimit.allowed) return limited(organizationLimit.retryAfterSeconds);
  try {
    const result = await submitWolfInquiry(org.id, parsed.data);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: "capacity" }, { status: 422 });
    console.error("[workshop/inquiry]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "server" }, { status: 500 });
  }
}
