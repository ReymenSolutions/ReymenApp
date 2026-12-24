"use client";

import { useState } from "react";
import { approveWorkshopQuote, convertWorkshopQuote } from "@/actions/workshop";
import type { ApproveRow } from "@/lib/workshop/panel-board";
import { getErrorMessage } from "@/lib/user-error";
import { Choice, input, label, primary, secondary } from "./ui";

type Via = "WhatsApp" | "En persona" | "Llamada";

function localNow(timezone: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "short" }).format(new Date()).replace(" ", "T");
}

/** Deja constancia de quién autorizó y abre la orden en el mismo paso. */
export function ApproveForm({ row, es, timezone, onDone, onCancel }: { row: ApproveRow; es: boolean; timezone: string; onDone: (folio: string) => void; onCancel: () => void }) {
  const [via, setVia] = useState<Via | "">("");
  const [approved, setApproved] = useState(row.approved);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true); setError("");
    try {
      if (!approved) { await approveWorkshopQuote(row.id, { via, ...data }); setApproved(true); }
      onDone((await convertWorkshopQuote(row.id)).folio);
    } catch (cause) { setError(getErrorMessage(cause, es ? "No se pudo crear la orden" : "Could not create the order")); setBusy(false); }
  }
  return <form onSubmit={submit} className="space-y-5">
    {approved ? <p className="text-base text-slate-800">{es ? "El cliente ya autorizó. Solo falta crear la orden." : "The customer already approved. Only the order is missing."}</p> : <>
      <Choice<Via> legend={es ? "¿Cómo autorizó?" : "How did they approve?"} value={via} onChange={setVia} options={[{ value: "WhatsApp", label: "WhatsApp" }, { value: "En persona", label: es ? "En persona" : "In person" }, { value: "Llamada", label: es ? "Llamada" : "Call" }]} />
      {via === "WhatsApp" && <label className={label}>{es ? "Fecha o texto del mensaje" : "Message date or text"}<input key="reference" autoFocus className={input} name="reference" required minLength={3} maxLength={300} autoComplete="off" /></label>}
      {via && via !== "WhatsApp" && <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>{es ? "Quién autorizó" : "Approved by"}<input className={input} name="name" required minLength={2} maxLength={120} defaultValue={row.customer} /></label>
        <label className={label}>{es ? "Cuándo" : "When"}<input className={input} name="when" type="datetime-local" required defaultValue={localNow(timezone)} /></label>
        <label className={label + " sm:col-span-2"}>{es ? "Qué autorizó" : "What was approved"}<input autoFocus className={input} name="note" required minLength={3} maxLength={500} autoComplete="off" /></label>
      </div>}
    </>}
    {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-base text-red-800">{error}</p>}
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <button type="button" disabled={busy} onClick={onCancel} className={secondary}>{es ? "Cancelar" : "Cancel"}</button>
      <button disabled={busy || (!approved && !via)} className={primary}>{busy ? (es ? "Creando orden…" : "Creating order…") : approved ? (es ? "Crear orden" : "Create order") : (es ? "Autorizar y crear orden" : "Approve and create order")}</button>
    </div>
  </form>;
}
