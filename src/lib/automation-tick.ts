import { billingAccessWhere } from "./billing-access";
import { consumeCustomerContactEvent, syncCustomerContacts } from "@/lib/customer-contacts";
import { consumeLoyaltyEvent } from "@/lib/loyalty/events";
import { consumeWalletEvent } from "@/lib/loyalty/wallet-sync";
import { prisma } from "@/lib/prisma";
import { dispatchPendingExecutions, type DispatchResult } from "@/lib/automation/dispatcher";
import { runAutomationsForEvent } from "@/lib/automation/engine";
import { attributeEvent } from "@/lib/automation/attribution";
import { runClockDetectors } from "@/lib/automation/detectors";
import { processDomainEvents, purgeProcessedDomainEvents, type OutboxResult } from "@/lib/domain-events";
import { sendDueTaskReminders } from "@/lib/tasks";
import { notifyTaskReminder } from "@/lib/push";
import { expireReservations } from "./resale/inventory";
import { escalateUnansweredChats, reconcileChatContacts } from "./workshop/web-chat";
import { processAppointmentRequests } from "./workshop/appointment-requests";
import { deliverAppointmentNotice } from "@/lib/workshop/appointment-whatsapp";

// Llave del candado del reloj de automatizaciones (cualquier entero fijo; solo debe ser única en la base).
const TICK_LOCK_KEY = 7_204_001;

export type TickResult = { ran: true; outbox: OutboxResult; dispatch: DispatchResult; purged: number; taskReminders: number; resaleExpired: number } | { ran: false; reason: "locked" };

/**
 * Un "tick" del reloj (lo llama el cron del VPS cada 5 min): procesa la bandeja de eventos, envía a n8n las
 * ejecuciones pendientes y limpia los viejos. Un candado de Postgres (advisory lock de transacción) evita que dos ticks corran a la vez; si
 * otro tick sigue trabajando, este responde `locked` y no hace nada.
 */
export async function runAutomationTick(now: Date = new Date(), opts: { organizationId?: string } = {}): Promise<TickResult> {
  return prisma.$transaction(
    async (tx) => {
      const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${TICK_LOCK_KEY}) AS locked`;
      if (!locked) return { ran: false as const, reason: "locked" as const };
      // Lo que lo dispara la hora (no un hecho) se convierte en eventos antes de procesar la bandeja.
      await runClockDetectors(now, { organizationId: opts.organizationId });
      const outbox = await processDomainEvents({ now, organizationId: opts.organizationId, consumers: [consumeCustomerContactEvent, consumeLoyaltyEvent, (event) => runAutomationsForEvent(event, now), attributeEvent, consumeWalletEvent, (event) => deliverAppointmentNotice(event, now)] });
      const orgs = await prisma.organizationModule.findMany({ where: { module: "CRM", status: "ACTIVE", organization: billingAccessWhere(now), ...(opts.organizationId ? { organizationId: opts.organizationId } : {}) }, select: { organizationId: true } });
      for (const org of orgs) {
        try { await syncCustomerContacts(org.organizationId); }
        catch { console.error("[customer-contacts] periodic sync will retry"); }
      }
      const dispatch = await dispatchPendingExecutions({ now, organizationId: opts.organizationId });
      const purged = await purgeProcessedDomainEvents(now);
      // Recordatorios de tareas (correo al responsable). Cada uno se reclama antes de enviarse: nunca se repite.
      let taskReminders = 0;
      try { taskReminders = (await sendDueTaskReminders(now, { organizationId: opts.organizationId, onReminder: notifyTaskReminder })).sent; }
      catch { console.error("[tasks] reminders failed; the next tick runs them again"); }
      // Reventa: libera apartados vencidos (cada uno en su propia transacción, con movimiento y auditoría).
      let resaleExpired = 0;
      try { resaleExpired = (await expireReservations(now, { organizationId: opts.organizationId })).expired; }
      catch { console.error("[resale] reservation expiry failed; the next tick retries"); }
      // Chat de Taller Wolf: agrega al CRM los contactos que esperaban cupo y pasa a una persona lo que quedó sin respuesta.
      try { await reconcileChatContacts({ organizationId: opts.organizationId }); }
      catch { console.error("[workshop] chat contact reconciliation failed; the next tick retries"); }
      try { await escalateUnansweredChats(now, { organizationId: opts.organizationId }); }
      catch { console.error("[workshop] unanswered chat escalation failed; the next tick retries"); }
      // Citas por autorizar: vencen si llegó su hora y avisan una vez que siguen en revisión.
      try { await processAppointmentRequests(now, { organizationId: opts.organizationId }); }
      catch { console.error("[appointments] request clock failed; the next tick retries"); }
      return { ran: true as const, outbox, dispatch, purged, taskReminders, resaleExpired };
    },
    { timeout: 120_000, maxWait: 5_000 },
  );
}
