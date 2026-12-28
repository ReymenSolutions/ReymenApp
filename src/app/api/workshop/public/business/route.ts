import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { prisma } from "@/lib/prisma";
import { workshopBusiness } from "@/lib/workshop/business";
import { getWolfLandingOrg } from "@/lib/workshop/landing";

/**
 * Dirección y horario semanal que publica el sitio. Salen de la misma lectura que el PDF y el chat; el horario es el que
 * abre las citas. Solo datos que el taller ya hace públicos.
 */
export async function GET(request: Request) {
  const limit = await checkRateLimit(`wolf-business:${clientIp(request) ?? "unknown"}`, { limit: 120, windowMs: 60_000 });
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "60" } });
  const org = await getWolfLandingOrg();
  if (!org) return NextResponse.json({ error: "unavailable" }, { status: 404 });
  const [business, rules] = await Promise.all([
    workshopBusiness(org.id),
    prisma.availabilityRule.findMany({ where: { organizationId: org.id, isActive: true }, select: { dayOfWeek: true, startMinute: true, endMinute: true }, orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }] }),
  ]);
  const week: Record<number, [number, number][]> = {};
  for (const rule of rules) (week[rule.dayOfWeek] ??= []).push([rule.startMinute, rule.endMinute]);
  return NextResponse.json({ address: business.address, timezone: business.timezone, week }, { headers: { "Cache-Control": "public, max-age=60" } });
}
