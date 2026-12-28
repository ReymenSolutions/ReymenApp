import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getRealtyBellItems } from "@/lib/realty/bell";
import { getTaskBellItems } from "@/lib/tasks";
import { can } from "@/lib/permissions";
import { getAppointmentBellItems } from "@/lib/workshop/appointment-requests";
import { getWorkshopBellItems } from "@/lib/workshop/bell";
import type { UserRole } from "@prisma/client";

export async function GET() {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ count: 0, items: [] }, { status: 401 });
  }

  const isPortal = !!session.user.organizationId;
  const orgFilter = isPortal ? { organizationId: session.user.organizationId! } : {};

  const now = new Date();
  const [escalated, openRequests, seenAt, aiActions, alerts, lowFeedback, realtyItems, tasks, appointmentItems, workshopItems] = await Promise.all([
    prisma.conversation.findMany({
      where: { ...orgFilter, status: "ESCALATED" },
      take: 5,
      orderBy: { updatedAt: "desc" },
      select: { id: true, contactName: true, updatedAt: true },
    }),
    prisma.request.findMany({
      where: { ...orgFilter, status: "OPEN" },
      take: 5,
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, createdAt: true },
    }),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { notificationsSeenAt: true } })
      .then((u) => u?.notificationsSeenAt ?? null),
    // Lo que el Agente IA hizo solo (con deshacer) y lo que sugiere: el aviso de "aplica lo seguro y avisa".
    isPortal
      ? prisma.pipelineAiAction.findMany({
          where: { organizationId: session.user.organizationId!, OR: [{ status: "SUGGESTED" }, { status: "APPLIED", createdAt: { gte: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } }] },
          take: 5,
          orderBy: { createdAt: "desc" },
          select: { id: true, status: true, kind: true, opportunityTitle: true, toStageName: true, createdAt: true },
        })
      : Promise.resolve([]),
    // Avisos internos de las automatizaciones (p. ej. insumo bajo el mínimo). Las pruebas (dry-run) no avisan.
    isPortal
      ? prisma.automationExecution.findMany({
          where: { organizationId: session.user.organizationId!, status: { in: ["SUCCEEDED", "PENDING", "DISPATCHED", "FAILED"] }, createdAt: { gte: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) }, OR: [{ action: { path: ["type"], equals: "alert" } }, { action: { path: ["type"], equals: "report" } }] },
          take: 5,
          orderBy: { createdAt: "desc" },
          select: { action: true, createdAt: true },
        })
      : Promise.resolve([]),
    // Calificaciones bajas de clientes pendientes de seguimiento.
    isPortal
      ? prisma.customerFeedback.findMany({ where: { organizationId: session.user.organizationId!, status: "OPEN" }, take: 5, orderBy: { respondedAt: "desc" }, select: { score: true, comment: true, respondedAt: true, createdAt: true } })
      : Promise.resolve([]),
    // Real Estate: nuevos interesados de la landing, perfiles que propone la IA y demanda sin inventario.
    isPortal ? getRealtyBellItems(session.user.organizationId!, session.user.id, session.user.role) : Promise.resolve([]),
    // Tareas del usuario vencidas o cuyo recordatorio ya llegó.
    isPortal ? getTaskBellItems(session.user.organizationId!, session.user.id, now) : Promise.resolve([]),
    // Citas que pidió un cliente y esperan a quien puede autorizarlas.
    isPortal && can(session.user.role as UserRole, "appointments:authorize") ? getAppointmentBellItems(session.user.organizationId!, now) : Promise.resolve([]),
    // Taller: solicitudes, citas, autorizaciones, pagos, autos listos y saldos.
    isPortal ? getWorkshopBellItems(session.user.organizationId!, session.user.role as UserRole, now) : Promise.resolve([]),
  ]);

  const items = [
    // Un cliente está esperando y su horario está apartado: va primero.
    ...appointmentItems,
    ...workshopItems,
    ...escalated.map((c) => ({
      type: "escalation",
      label: "Conversación escalada",
      detail: c.contactName ?? "Sin nombre",
      href: isPortal ? "/portal/conversations" : "/admin/escalations",
      at: c.updatedAt,
    })),
    ...tasks.map((task) => {
      const late = !!task.dueAt && task.dueAt <= now;
      // Cuenta como nuevo cuando llega el recordatorio y otra vez cuando vence.
      const at = [task.remindAt, task.dueAt].filter((d): d is Date => !!d && d <= now).sort((a, b) => b.getTime() - a.getTime())[0] ?? now;
      return {
        type: late ? "task_overdue" : "task_reminder",
        label: late ? "Tarea vencida" : "Recordatorio de tarea",
        detail: `${task.title}${task.lead ? ` — ${task.lead.name}` : ""}`,
        href: task.lead ? `/portal/leads/${task.lead.id}` : "/portal/tasks",
        at,
      };
    }),
    // Lo de Real Estate es accionable y sensible al tiempo (el primer mensaje al interesado es el que cuenta): va antes que lo demás.
    ...realtyItems.map(({ type, label, detail, href, at }) => ({ type, label, detail, href, at })),
    ...aiActions.map((a) => ({
      type: a.status === "SUGGESTED" ? "ai_suggestion" : "ai_action",
      label: a.status === "SUGGESTED" ? "El Agente IA sugiere" : "El Agente IA actualizó el pipeline",
      detail: `${a.opportunityTitle}${a.toStageName ? ` → ${a.toStageName}` : ""}`,
      href: "/portal/pipeline",
      at: a.createdAt,
    })),
    ...alerts.map((a) => {
      const action = (a.action ?? {}) as { type?: string; title?: string; body?: string; href?: string; severity?: string };
      if (action.type === "report") return { type: "automation_report", label: "Reporte diario listo", detail: action.title ?? "", href: "/portal/automations", at: a.createdAt };
      return { type: "automation_alert", label: action.severity === "critical" ? "Alerta crítica" : "Alerta", detail: `${action.title ?? ""}${action.body ? ` — ${action.body}` : ""}`, href: action.href ?? "/portal/automations", at: a.createdAt };
    }),
    ...lowFeedback.map((f) => ({ type: "customer_feedback", label: `Cliente insatisfecho (${f.score}/5)`, detail: f.comment ?? "Sin comentario", href: "/portal/automations", at: f.respondedAt ?? f.createdAt })),
    ...openRequests.map((r) => ({
      type: "request",
      label: "Solicitud abierta",
      detail: r.title,
      href: isPortal ? "/portal/requests" : "/admin/requests",
      at: r.createdAt,
    })),
  ].slice(0, workshopItems.length ? 14 : 8);

  // The badge only counts items newer than the last time the bell was
  // opened — the list itself still shows everything pending, so nothing
  // that still needs action disappears, only the "new since last look" count.
  const unreadCount = seenAt ? items.filter((i) => i.at > seenAt).length : items.length;

  return NextResponse.json({
    count: unreadCount,
    items: items.map(({ at: _at, ...rest }) => rest),
  });
}

export async function POST() {
  const session = await auth();
  if (!session) return NextResponse.json({ success: false }, { status: 401 });

  await prisma.user.update({
    where: { id: session.user.id },
    data: { notificationsSeenAt: new Date() },
  });

  return NextResponse.json({ success: true });
}
