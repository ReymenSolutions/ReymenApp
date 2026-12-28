"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateAppointmentStatus } from "@/actions/appointments";
import type { WebAppointment } from "@/lib/workshop/web-appointments";
import { getErrorMessage } from "@/lib/user-error";
import { useRefreshSuccess } from "./useWorkshopAttempt";

/** Citas pedidas en línea que nadie ha confirmado. Van en «Por atender» para que ninguna se quede solo en la agenda. */
export function WebAppointments({ rows, total, timezone, es }: { rows: WebAppointment[]; total: number; timezone: string; es: boolean }) {
  const router = useRouter();
  const refresh = useRefreshSuccess();
  const [busy, setBusy] = useState("");
  const origin = es ? { web: "Sitio web", smartcard: "SmartCard", chat: "Chat del sitio" } : { web: "Website", smartcard: "SmartCard", chat: "Website chat" };
  async function confirm(row: WebAppointment) {
    setBusy(row.id);
    try { await updateAppointmentStatus(row.id, "CONFIRMED"); refresh(es ? `Cita de ${row.name} confirmada` : `${row.name}'s appointment confirmed`); }
    catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo confirmar" : "Could not confirm")); router.refresh(); }
    finally { setBusy(""); }
  }
  if (!rows.length) return null;
  return <section id="citas-sitio" className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
    <h3 className="font-semibold text-slate-950">{es ? "Citas pedidas en línea por confirmar" : "Online appointments to confirm"} <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">{total}</span></h3>
    <ul className="mt-2 divide-y divide-slate-200">{rows.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0 text-sm text-slate-800 [overflow-wrap:anywhere]">
        <p className="text-base font-semibold text-slate-950 first-letter:uppercase">{new Date(row.startsAt).toLocaleString(es ? "es-MX" : "en-US", { timeZone: timezone, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}</p>
        <p>{row.name}{row.phone ? `, ${row.phone}` : ""}</p>
        <p className="text-slate-700">{origin[row.origin]}{row.detail ? `. ${row.detail}` : ""}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {row.needsDecision ? <Link href={`/portal/appointments/${row.id}`} className="inline-flex min-h-11 items-center rounded-md bg-[#245A9F] px-4 text-sm font-semibold text-[#fff] hover:bg-[#1C4A84]">{es ? "Autorizar o cambiar" : "Approve or change"}</Link>
          : <><button type="button" disabled={!!busy} onClick={() => void confirm(row)} className="min-h-11 rounded-md bg-[#245A9F] px-4 text-sm font-semibold text-[#fff] hover:bg-[#1C4A84] disabled:opacity-50">{busy === row.id ? (es ? "Guardando…" : "Saving…") : (es ? "Confirmar" : "Confirm")}</button>
            <Link href={`/portal/appointments/${row.id}`} className="inline-flex min-h-11 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50">{es ? "Ver cita" : "View"}</Link></>}
      </div>
    </li>)}</ul>
    {total > rows.length && <p className="pt-2 text-sm text-slate-700">{es ? `Se muestran las ${rows.length} más próximas de ${total}.` : `Showing the next ${rows.length} of ${total}.`}</p>}
  </section>;
}
