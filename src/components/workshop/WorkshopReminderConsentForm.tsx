"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setWorkshopMaintenanceConsent } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";

type Log = { id: string; kind: string; status: string; when: string };

/** Permiso del cliente para recordatorios por WhatsApp y los últimos enviados. */
export function WorkshopReminderConsentForm({ vehicleId, consent, logs, lang }: { vehicleId: string; consent: { granted: boolean; source: string; when: string | null } | null; logs: Log[]; lang: string }) {
  const es = lang === "es";
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const router = useRouter();
  const granted = consent?.granted === true;
  async function save(next: boolean) {
    setBusy(true);
    try {
      await setWorkshopMaintenanceConsent(vehicleId, next, confirmed);
      toast.success(next ? (es ? "Recordatorios activados" : "Reminders enabled") : (es ? "Recordatorios desactivados" : "Reminders disabled"));
      setConfirmed(false); router.refresh();
    } catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo guardar" : "Could not save")); }
    finally { setBusy(false); }
  }
  const source = (s: string) => s === "web" ? (es ? "formulario web" : "web form") : s === "optout" ? (es ? "respondió BAJA" : "replied STOP") : (es ? "personal del taller" : "shop staff");
  const kind = (k: string) => ({ general_review: es ? "Revisión general" : "General check-up", next_service_date: es ? "Próximo servicio" : "Next service", next_service_km: es ? "Servicio por kilometraje" : "Mileage service" } as Record<string, string>)[k] ?? k;
  const status = (s: string) => ({ sent: es ? "enviado" : "sent", failed: es ? "falló" : "failed", skipped: es ? "omitido" : "skipped" } as Record<string, string>)[s] ?? s;
  return <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
    <h2 className="font-semibold">{es ? "Recordatorios de mantenimiento por WhatsApp" : "WhatsApp maintenance reminders"}</h2>
    <p className="mt-1 text-sm">
      {granted ? <span className="font-semibold text-emerald-700">{es ? "Activados" : "Enabled"}</span> : <span className="font-semibold text-slate-700">{es ? "Sin permiso" : "No permission"}</span>}
      {consent && <span className="text-slate-500"> · {source(consent.source)}{consent.when ? ` · ${consent.when}` : ""}</span>}
    </p>
    <p className="mt-1 text-xs text-slate-600">{es ? "Solo se envían con permiso del cliente. Si responde BAJA, se desactivan solos." : "Sent only with the customer's permission. Replying STOP disables them automatically."}</p>
    {granted
      ? <button type="button" disabled={busy} onClick={() => save(false)} className="mt-3 rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50">{es ? "Desactivar recordatorios" : "Disable reminders"}</button>
      : <div className="mt-3 space-y-2">
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />{es ? "El cliente aceptó recibir recordatorios de mantenimiento por WhatsApp." : "The customer agreed to receive maintenance reminders on WhatsApp."}</label>
          <button type="button" disabled={busy || !confirmed} onClick={() => save(true)} className="rounded-md bg-[#245A9F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{es ? "Activar recordatorios" : "Enable reminders"}</button>
        </div>}
    {logs.length > 0 && <ul className="mt-3 divide-y divide-slate-200 text-xs">{logs.map((l) => <li key={l.id} className="flex justify-between py-1"><span>{kind(l.kind)}</span><span>{status(l.status)} · {l.when}</span></li>)}</ul>}
  </section>;
}
