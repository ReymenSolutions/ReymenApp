"use client";

import { mxn } from "@/lib/workshop/format";
import { useState } from "react";
import { recordWorkshopOrderPayment } from "@/actions/workshop";
import type { CollectRow } from "@/lib/workshop/panel-board";
import { getErrorMessage } from "@/lib/user-error";
import { usePaymentReceipt } from "../PaymentReceipt";
import { Choice, input, label, money, primary, secondary } from "./ui";

type Method = "EFECTIVO" | "TARJETA" | "TRANSFERENCIA";

/** Cobra el saldo completo salvo que se pida otro importe. Repetir el envío no duplica el ingreso. */
export function CollectForm({ row, es, scope, onDone, onCancel }: { row: CollectRow; es: boolean; scope: string; onDone: (paid: string) => void; onCancel: () => void }) {
  const attempt = usePaymentReceipt(scope, row.quoteId);
  const [method, setMethod] = useState<Method | "">("");
  const [partial, setPartial] = useState(false), [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const value = partial ? amount : row.balance;
  const valid = Number(value) > 0 && Number(value) <= Number(row.balance);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !method || !valid) return;
    setBusy(true); setError("");
    try {
      const requestKey = await attempt.begin();
      const saved = await recordWorkshopOrderPayment(row.id, { scope, requestKey, monto: value, metodo: method, expectedBalance: row.balance });
      attempt.complete(requestKey, { id: saved.id, label: mxn(value) });
      onDone(money(value, es));
    } catch (cause) { setError(getErrorMessage(cause, es ? "No se pudo registrar el pago" : "Could not record the payment")); setBusy(false); }
  }
  if (attempt.checking) return <p role="status" className="text-base text-slate-700">{es ? "Revisando pagos anteriores…" : "Checking earlier payments…"}</p>;
  if (attempt.failed) return <button type="button" onClick={attempt.retry} className={secondary}>{es ? "Volver a consultar el último pago" : "Check the last payment again"}</button>;
  if (attempt.receipt) return <div className="flex flex-wrap items-center justify-between gap-4">
    <p role="status" className="text-base text-slate-800">{es ? `Ya registraste un pago de ${attempt.receipt.label}. Faltan ${money(row.balance, es)}.` : `You already recorded ${attempt.receipt.label}. ${money(row.balance, es)} is left.`}</p>
    <button type="button" onClick={attempt.another} className={primary}>{es ? "Registrar otro pago" : "Record another payment"}</button>
  </div>;
  return <form onSubmit={submit} className="space-y-5">
    <Choice<Method> legend={es ? "¿Cómo pagó?" : "How did they pay?"} value={method} onChange={setMethod} options={[{ value: "EFECTIVO", label: es ? "Efectivo" : "Cash" }, { value: "TARJETA", label: es ? "Tarjeta" : "Card" }, { value: "TRANSFERENCIA", label: es ? "Transferencia" : "Transfer" }]} />
    {partial ? <label className={label}>{es ? `Importe recibido, máximo ${money(row.balance, es)}` : `Amount received, up to ${money(row.balance, es)}`}
      <input autoFocus className={input + " max-w-xs text-xl font-semibold"} type="number" inputMode="decimal" min="0.01" step="0.01" max={row.balance} required value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      : <button type="button" onClick={() => setPartial(true)} className="min-h-11 text-base font-semibold text-blue-700 underline underline-offset-4">{es ? "Pagó solo una parte" : "They paid part of it"}</button>}
    {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-base text-red-800">{error}</p>}
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <button type="button" disabled={busy} onClick={onCancel} className={secondary}>{es ? "Cancelar" : "Cancel"}</button>
      <button disabled={busy || !method || !valid} className={primary}>{busy ? (es ? "Registrando…" : "Recording…") : valid ? (es ? `Registrar ${money(value, es)}` : `Record ${money(value, es)}`) : (es ? "Registrar pago" : "Record payment")}</button>
    </div>
  </form>;
}
