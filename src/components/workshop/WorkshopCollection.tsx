"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  postponeWorkshopCollection,
  reportWorkshopPayment,
  reviewWorkshopPayment,
} from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";
import { mxn } from "@/lib/workshop/format";
import { askConfirm } from "@/components/ui/confirm";

const button =
  "rounded-lg border border-slate-400 px-3 py-2 text-sm font-semibold disabled:opacity-50";

export function CollectionRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [router]);
  return null;
}

export function ReviewNotice({
  id,
  es,
  snooze = false, folio, amount, correctionVersion,
}: {
  id: string;
  es: boolean;
  snooze?: boolean; folio?:string; amount?:string; correctionVersion?:string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [reason,setReason] = useState("");
  async function act(confirm: boolean) {
    if (!snooze && !(await askConfirm({
      title: confirm ? (es?"¿Confirmar este ingreso en Caja?":"Post this income to the register?") : (es?"¿Descartar sin registrar dinero?":"Dismiss without posting money?"),
      note: confirm ? undefined : (es?"Puedes corregirlo desde la orden.":"You can correct it from the order."),
      rows: [...(folio ? [[es?"Orden":"Order",folio] as [string,string]] : []),[es?"Monto":"Amount",mxn(amount)]],
      confirm: confirm ? (es?"Sí, registrar":"Yes, post it") : (es?"Sí, descartar":"Yes, dismiss"), danger: !confirm,
    }))) return;
    setBusy(true);
    try {
      if (snooze) await postponeWorkshopCollection(id);
      else {
        const correction = correctionVersion ? {version:correctionVersion,reason} : undefined;
        const result = await reviewWorkshopPayment(id, confirm, correction);
        if (result?.duplicates && correction) {
          if (!(await askConfirm(es
            ? { title: "¿Registrar otro ingreso de todos modos?", note: `Ya hay un cobro manual de ${mxn(amount)} en esta orden, posterior al aviso. Puede ser el mismo dinero.`, confirm: "Sí, registrar otro", danger: true }
            : { title: "Post another income anyway?", note: `This order already has a manual payment of ${mxn(amount)} recorded after the notice. It may be the same money.`, confirm: "Yes, post another", danger: true }))) return;
          const again = await reviewWorkshopPayment(id, confirm, {...correction,acknowledged:result.duplicates});
          if (again?.duplicates) throw new Error(es ? "Hubo otro cobro. Vuelve a revisarlo." : "Another payment was recorded. Review it again.");
        }
      }
      router.refresh();
    } catch (error) {
      toast.error(
        getErrorMessage(error, es ? "Revisa el pago" : "Check payment"),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      {correctionVersion && <label>{es?"Motivo para corregir el aviso descartado":"Reason for correcting the dismissed notice"}
        <input className="block w-full rounded border p-2" value={reason} onChange={e=>setReason(e.target.value)}/></label>}
      <button className={button} disabled={busy || (!!correctionVersion && reason.trim().length < 10)} onClick={() => act(true)}>
        {snooze
          ? es
            ? "Sigue pendiente · recordar en 24 h"
            : "Still pending · remind in 24 h"
          : es
            ? "Confirmar dinero recibido"
            : "Confirm money received"}
      </button>
      {!snooze && !correctionVersion && (
        <button className={button} disabled={busy} onClick={() => act(false)}>
          {es
            ? "Descartar aviso sin ingreso"
            : "Dismiss without posting income"}
        </button>
      )}
    </div>
  );
}

type ReportedPayment = {
  id: string;
  amount: string;
  confirmed: boolean | null;
  when: string;
};

export function MechanicPaymentNotice({
  id,
  es,
  notices,
}: {
  id: string;
  es: boolean;
  notices: ReportedPayment[];
}) {
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState("");
  const [sent, setSent] = useState(false);
  const [method, setMethod] = useState<
    "EFECTIVO" | "TRANSFERENCIA" | "TARJETA"
  >("EFECTIVO");
  return (
    <details className="my-3">
      <summary className="cursor-pointer font-semibold">
        {es
          ? "Recibí un pago · avisar a caja"
          : "I received a payment · notify cashier"}
      </summary>
      <form
        className="mt-2 flex flex-wrap items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const requestKey = key || crypto.randomUUID();
          setKey(requestKey);
          setBusy(true);
          setSent(false);
          try {
            await reportWorkshopPayment(id, {
              requestKey,
              monto: String(data.get("amount")),
              metodo: method,
            });
            form.reset();
            setMethod("EFECTIVO");
            setSent(true);
            setKey("");
          } catch (error) {
            toast.error(
              getErrorMessage(error, es ? "Revisa el pago" : "Check payment"),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          {es ? "Recibido (MXN)" : "Received (MXN)"}{" "}
          <input
            required
            name="amount"
            type="number"
            min="0.01"
            step="0.01"
            className="w-28 rounded border bg-white p-2"
          />
        </label>
        <select
          aria-label={es ? "Medio de pago" : "Payment method"}
          value={method}
          onChange={(e) => setMethod(e.target.value as typeof method)}
          className="rounded border bg-white p-2"
        >
          <option value="EFECTIVO">{es ? "Efectivo" : "Cash"}</option>
          <option value="TRANSFERENCIA">
            {es ? "Transferencia" : "Transfer"}
          </option>
          <option value="TARJETA">{es ? "Tarjeta" : "Card"}</option>
        </select>
        <button className={button} disabled={busy}>
          {es ? "Avisar a caja" : "Notify cashier"}
        </button>
      </form>
      {notices.length > 0 && (
        <div className="mt-3">
          <h4 className="text-sm font-semibold">
            {es ? "Mis avisos a caja" : "My payment notices"}
          </h4>
          <ul className="divide-y divide-slate-200 text-sm">
            {notices.map((notice) => (
              <li
                key={notice.id}
                className="flex flex-wrap justify-between gap-2 py-2"
              >
                <span>
                  ${notice.amount} MXN · {notice.when}
                </span>
                <strong>
                  {notice.confirmed === null
                    ? es
                      ? "Pendiente de caja"
                      : "Awaiting cashier"
                    : notice.confirmed
                      ? es
                        ? "Confirmado en caja"
                        : "Confirmed by cashier"
                      : es
                        ? "Descartado por caja"
                        : "Dismissed by cashier"}
                </strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      {sent && (
        <p role="status">
          {es
            ? "Aviso enviado. Caja debe confirmar el importe."
            : "Notice sent. The cashier must confirm the amount."}
        </p>
      )}
    </details>
  );
}
