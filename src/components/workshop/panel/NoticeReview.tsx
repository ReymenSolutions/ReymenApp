"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { reviewWorkshopPayment } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";
import { money, primary, secondary } from "./ui";

/** El mecánico avisó de un pago: el dueño dice si el dinero llegó. Descartar pide un segundo toque. */
export function NoticeReview({ id, amount, es, onDone }: { id: string; amount: string; es: boolean; onDone: (message: string) => void }) {
  const router = useRouter();
  const [discarding, setDiscarding] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function review(received: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await reviewWorkshopPayment(id, received);
      onDone(received ? (es ? `${money(amount, es)} registrados en caja` : `${money(amount, es)} added to the cash box`) : (es ? "Aviso descartado. No se registró dinero." : "Notice dismissed. No money was recorded."));
    } catch (cause) { setError(getErrorMessage(cause, es ? "No se pudo revisar el pago" : "Could not review the payment")); router.refresh(); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3">
    {discarding && <p className="text-base text-slate-800">{es ? "Se quita el aviso y no entra dinero a la caja. Lo puedes corregir después desde la orden." : "The notice is removed and no money is recorded. You can correct it later from the order."}</p>}
    {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-base text-red-800">{error}</p>}
    <div className="flex flex-col gap-3 sm:flex-row">
      {discarding ? <>
        <button type="button" autoFocus disabled={busy} onClick={() => void review(false)} className={primary}>{es ? "Quitar el aviso" : "Remove the notice"}</button>
        <button type="button" disabled={busy} onClick={() => setDiscarding(false)} className={secondary}>{es ? "Volver" : "Back"}</button>
      </> : <>
        <button type="button" disabled={busy} onClick={() => void review(true)} className={primary}>{busy ? (es ? "Guardando…" : "Saving…") : (es ? `Sí, registrar ${money(amount, es)}` : `Yes, record ${money(amount, es)}`)}</button>
        <button type="button" disabled={busy} onClick={() => setDiscarding(true)} className={secondary}>{es ? "No llegó el dinero" : "The money did not arrive"}</button>
      </>}
    </div>
  </div>;
}
