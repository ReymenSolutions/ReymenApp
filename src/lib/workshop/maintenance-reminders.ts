import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { phoneKey } from "@/lib/phone";
import { optedOutKeys } from "@/lib/whatsapp-optout";
import { vehicleRecommendations, type VehicleRecommendation } from "./recommendations";

type Db = typeof prisma | Prisma.TransactionClient;

/** Versión del texto de consentimiento («recordatorios de mantenimiento por WhatsApp»). */
export const MAINTENANCE_CONSENT_VERSION = "workshop-maintenance-v1";
/** No se recuerdan vencimientos más viejos que esto: evita mandar de golpe el historial atrasado. */
export const REMINDER_LOOKBACK_DAYS = 30;
const SIGNATURE_WINDOW_SECONDS = 300;

export type ReminderStatus = "sent" | "failed" | "skipped";

/** Clave estable por vehículo, tipo y vencimiento. */
export function reminderBaseKey(vehicleId: string, rec: VehicleRecommendation): string {
  const due = rec.kind === "next_service_km" ? `km${rec.km}` : rec.date!.toISOString().slice(0, 10);
  return `wsr:${vehicleId}:${rec.kind}:${due}`;
}

/** Interpreta una clave (con o sin sufijo de reintento :rN). */
export function parseReminderKey(key: string): { vehicleId: string; kind: VehicleRecommendation["kind"]; baseKey: string } | null {
  const m = /^wsr:([A-Za-z0-9_-]{1,64}):(general_review|next_service_date|next_service_km):(\d{4}-\d{2}-\d{2}|km\d{1,9})(?::r(\d{1,3}))?$/.exec(key);
  if (!m) return null;
  return { vehicleId: m[1], kind: m[2] as VehicleRecommendation["kind"], baseKey: `wsr:${m[1]}:${m[2]}:${m[3]}` };
}

/**
 * Firma genérica de los blueprints de n8n: `X-Signature: sha256=HMAC(secreto, X-Timestamp + "." + cuerpo)`,
 * con X-Timestamp en segundos y una ventana de 5 minutos.
 */
export function verifyBlueprintSignature(rawBody: string, timestamp: string, signature: string, secret: string, nowMs = Date.now()): boolean {
  if (!secret || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > SIGNATURE_WINDOW_SECONDS) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`);
  const got = Buffer.from(signature);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

const KIND_LABEL = {
  es: { general_review: "revisión general", next_service_date: "próximo servicio", next_service_km: "próximo servicio por kilometraje" },
  en: { general_review: "general check-up", next_service_date: "next service", next_service_km: "mileage-based service" },
} as const;

export type DueReminder = {
  idempotencyKey: string;
  organization: { id: string; timezone: string };
  contact: { id: string; name: string | null; phone: string; consent: { channel: "whatsapp"; granted: true; grantedAt: string | null } };
  channel: { type: "whatsapp"; template: string; language: string; params: string[] };
  reminder: { ruleId: VehicleRecommendation["kind"]; dueAt: string | null; vehicleId: string };
  callbackUrl: string;
};

/**
 * Recordatorios vencidos de clientes con permiso vigente. Formato del contrato de
 * docs/automations/n8n-blueprints. Excluye los ya enviados u omitidos; un fallo se
 * vuelve a ofrecer con una clave nueva (:rN) para que el antiduplicados de n8n no lo descarte.
 */
export async function dueMaintenanceReminders(db: Db, organizationId: string, opts: { callbackUrl: string; template: string; language: string; now?: Date; limit?: number }): Promise<DueReminder[]> {
  const now = opts.now ?? new Date();
  const oldest = new Date(now.getTime() - REMINDER_LOOKBACK_DAYS * 86_400_000);
  const org = await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } });
  const consents = await db.workshopReminderConsent.findMany({
    where: { organizationId, granted: true, channel: "whatsapp" },
    select: { grantedAt: true, customer: { select: { id: true, name: true, phone: true, organizationId: true, workshopVehicles: {
      where: { organizationId },
      select: { id: true, marca: true, modelo: true, anio: true, placas: true, kilometrajeActual: true, proximoServicioKm: true, proximoServicioFecha: true,
        orders: { where: { organizationId, estado: "ENTREGADA", entregadaEn: { not: null } }, select: { entregadaEn: true }, orderBy: { entregadaEn: "desc" }, take: 1 } },
    } } } },
    take: 2000,
  });
  const optedOut = await optedOutKeys(organizationId, db);
  const candidates: { baseKey: string; build: (key: string) => DueReminder }[] = [];
  const es = opts.language.toLowerCase().startsWith("es");
  for (const c of consents) {
    const customer = c.customer;
    if (customer.organizationId !== organizationId || !customer.phone || optedOut.has(phoneKey(customer.phone) ?? "")) continue;
    for (const v of customer.workshopVehicles) {
      const recs = vehicleRecommendations({ lastDeliveredAt: v.orders[0]?.entregadaEn ?? null, nextServiceDate: v.proximoServicioFecha, nextServiceKm: v.proximoServicioKm, currentKm: v.kilometrajeActual, now });
      for (const rec of recs) {
        if (!rec.due) continue;
        if (rec.date && rec.date < oldest) continue;
        const baseKey = reminderBaseKey(v.id, rec);
        const vehicleText = [v.marca, v.modelo, v.anio].filter(Boolean).join(" ") || v.placas || (es ? "tu vehículo" : "your vehicle");
        candidates.push({ baseKey, build: (key) => ({
          idempotencyKey: key,
          organization: { id: organizationId, timezone: org.timezone },
          contact: { id: customer.id, name: customer.name, phone: customer.phone, consent: { channel: "whatsapp", granted: true, grantedAt: c.grantedAt?.toISOString() ?? null } },
          channel: { type: "whatsapp", template: opts.template, language: opts.language, params: [customer.name?.split(/\s+/)[0] || (es ? "Hola" : "Hello"), vehicleText, KIND_LABEL[es ? "es" : "en"][rec.kind]] },
          reminder: { ruleId: rec.kind, dueAt: rec.date?.toISOString() ?? null, vehicleId: v.id },
          callbackUrl: opts.callbackUrl,
        }) });
      }
    }
  }
  if (!candidates.length) return [];
  const logs = await db.workshopReminderLog.findMany({
    where: { organizationId, baseKey: { in: candidates.map((c) => c.baseKey) } },
    select: { baseKey: true, status: true },
  });
  const done = new Set(logs.filter((l) => l.status !== "failed").map((l) => l.baseKey));
  const failures = new Map<string, number>();
  for (const l of logs) if (l.status === "failed") failures.set(l.baseKey, (failures.get(l.baseKey) ?? 0) + 1);
  return candidates
    .filter((c) => !done.has(c.baseKey) && (failures.get(c.baseKey) ?? 0) < 3)
    .slice(0, opts.limit ?? 200)
    .map((c) => c.build(failures.get(c.baseKey) ? `${c.baseKey}:r${failures.get(c.baseKey)}` : c.baseKey));
}

/** Registra el acuse de n8n una sola vez por clave. Ignora claves de otra organización. */
export async function recordReminderAck(db: Db, organizationId: string, body: { idempotencyKey?: unknown; status?: unknown; reason?: unknown; providerMessageId?: unknown }) {
  const key = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
  const parsed = parseReminderKey(key);
  const status = body.status;
  if (!parsed || (status !== "sent" && status !== "failed" && status !== "skipped")) return { ok: false as const, error: "invalid" };
  const vehicle = await db.workshopVehicle.findFirst({ where: { id: parsed.vehicleId, organizationId }, select: { id: true, customerId: true } });
  if (!vehicle) return { ok: false as const, error: "not_found" };
  const text = (v: unknown, max: number) => typeof v === "string" && v ? v.slice(0, max) : null;
  try {
    await db.workshopReminderLog.create({ data: {
      organizationId, vehicleId: vehicle.id, customerId: vehicle.customerId, kind: parsed.kind, baseKey: parsed.baseKey,
      idempotencyKey: key, status, reason: text(body.reason, 300), providerMessageId: text(body.providerMessageId, 200),
    } });
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
  }
  return { ok: true as const };
}

/** Baja por WhatsApp: revoca el permiso de los clientes de esa organización con ese teléfono. */
export async function revokeConsentByPhone(db: Db, organizationId: string, phone: unknown): Promise<number> {
  const key = phoneKey(typeof phone === "string" ? phone : null);
  if (!key) return 0;
  const customers = await db.customer.findMany({ where: { organizationId, phoneKey: key }, select: { id: true } });
  if (!customers.length) return 0;
  const res = await db.workshopReminderConsent.updateMany({
    where: { organizationId, customerId: { in: customers.map((c) => c.id) }, granted: true },
    data: { granted: false, source: "optout", revokedAt: new Date() },
  });
  return res.count;
}

/** Guarda el permiso (alta o baja) de un cliente de la organización. */
export async function setMaintenanceConsent(db: Db, organizationId: string, customerId: string, granted: boolean, source: "web" | "staff", userId: string | null, at = new Date()) {
  return db.workshopReminderConsent.upsert({
    where: { organizationId_customerId: { organizationId, customerId } },
    create: { organizationId, customerId, granted, source, textVersion: MAINTENANCE_CONSENT_VERSION, grantedAt: granted ? at : null, revokedAt: granted ? null : at, updatedById: userId },
    update: granted
      ? { granted: true, source, textVersion: MAINTENANCE_CONSENT_VERSION, grantedAt: at, revokedAt: null, updatedById: userId }
      : { granted: false, source, revokedAt: at, updatedById: userId },
  });
}
