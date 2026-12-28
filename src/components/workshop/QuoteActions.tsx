"use client";

import { mxn } from "@/lib/workshop/format";
import { useState } from "react";
import { toast } from "sonner";
import {
  settleWorkshopQuote,
  approveWorkshopQuote,
  convertWorkshopQuote,
  issueWorkshopQuote,
  markWorkshopQuoteSent,
} from "@/actions/workshop";
import { PaymentReceipt, usePaymentReceipt } from "./PaymentReceipt";
import { useRefreshSuccess } from "./useWorkshopAttempt";
import { getErrorMessage } from "@/lib/user-error";

export function QuoteActions({
  scope, id, version, needsEvidence,
  folio,
  estado,
  lang,
  phone,
  service,
  total,
  lines,
  order,
}: {
  scope: string;
  version: string;
  needsEvidence:boolean;
  id: string;
  folio: string | null;
  estado: string;
  lang: string;
  phone: string;
  service: string;
  total: string;
  lines: string[];
  order: {
    id: string;
    balance: string;
    paid: boolean;
    received: string;
    canceled: boolean;
  } | null;
}) {
  const refresh = useRefreshSuccess();
  const [preview,setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [via, setVia] = useState("");
  const [method, setMethod] = useState<
    "EFECTIVO" | "TRANSFERENCIA" | "TARJETA"
  >("EFECTIVO");
  const [partial, setPartial] = useState(false);
  const [amount, setAmount] = useState("");
  const [confirmPay, setConfirmPay] = useState(false);
  const attempt = usePaymentReceipt(scope, id);
  const es = lang === "es";
  const button =
    "rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 disabled:opacity-50";
  const primary =
    "rounded-md bg-[#245A9F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1C4A84] disabled:opacity-50";

  async function run(operation: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await operation();
      refresh(success);
    } catch (error) {
      toast.error(
        getErrorMessage(
          error,
          es ? "No se pudo completar" : "Could not complete",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  const digits = phone.replace(/\D/g, "");
  const message = es
    ? `Cotización ${folio}: ${service}.
${lines.join("\n")}
Total: ${mxn(total)}. Para autorizar, responde «Apruebo ${folio}».`
    : `Quote ${folio}: ${service}.
${lines.join("\n")}
Total: ${mxn(total)}. To authorize, reply “I approve ${folio}”.`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {estado === "BORRADOR" && !folio && (preview !== version ?
        <button className={primary} disabled={busy} onClick={() => setPreview(version)}>
          {es?"Vista previa antes de emitir":"Preview before issuing"}
        </button> :
        <section className="w-full min-w-0 space-y-2 break-words rounded-lg border p-3 text-sm">
          <strong>{es?"Borrador sin folio":"Unnumbered draft"} · {service}</strong>
          <ul>{lines.map((line,index)=><li key={index}>{line}</li>)}</ul>
          <p>Total {mxn(total)}</p>
          <p>{es?"Al emitir se asigna un folio y se fijan los precios. Para cambiarlos tendrás que crear otra versión.":"Issuing assigns a number and locks prices. Changes will require another version."}</p>
          <button className={button} disabled={busy} onClick={() => setPreview("")}>{es?"Volver sin emitir":"Back without issuing"}</button>
          <button className={primary} disabled={busy} onClick={() => run(() => issueWorkshopQuote(id,preview),
            es ? "Folio emitido. Ya puedes descargar el PDF." : "Number issued. You can download the PDF.")}>
            {es?"Emitir folio":"Issue reference number"}
          </button>
        </section>
      )}
      {folio && (
        <a
          href={`/api/workshop/quotes/${id}/pdf?print=1`}
          target="_blank"
          rel="noopener noreferrer"
          className={button}
        >
          {es ? "Ver PDF" : "View PDF"}
        </a>
      )}
      {estado === "BORRADOR" && folio && (
        <button
          className={primary}
          disabled={busy}
          onClick={() =>
            run(
              () => markWorkshopQuoteSent(id),
              es ? "Marcada como enviada" : "Marked as sent",
            )
          }
        >
          {es ? "Marcar enviada" : "Mark sent"}
        </button>
      )}
      {folio && digits && ["BORRADOR", "ENVIADA"].includes(estado) && (
        <a
          className={primary}
          target="_blank"
          rel="noopener noreferrer"
          href={`https://wa.me/${digits.length === 10 ? "52" + digits : digits}?text=${encodeURIComponent(message)}`}
        >
          {es ? "Enviar por WhatsApp" : "Send via WhatsApp"}
        </a>
      )}
      {(estado === "ENVIADA" || (estado === "APROBADA" && needsEvidence)) && (
        <form className="grid w-full min-w-0 gap-2" onSubmit={e=>{
          e.preventDefault();
          const evidence = Object.fromEntries(new FormData(e.currentTarget));
          void run(()=>approveWorkshopQuote(id,evidence),es?"Autorización registrada":"Approval recorded");
        }}>
          <label>{es?"Medio de aprobación":"Approval method"}
            <select name="via" required value={via} onChange={e=>setVia(e.target.value)} className={button}>
              <option value="">{es?"Selecciona":"Choose"}</option>
              <option>WhatsApp</option>
              <option value="En persona">{es?"En persona":"In person"}</option>
              <option value="Llamada">{es?"Llamada":"Phone call"}</option>
            </select>
          </label>
          {via === "WhatsApp" ? <label>{es?"Referencia o fecha del mensaje":"Message reference or date"}
            <input className="block w-full min-w-0 rounded border p-2" name="reference" required minLength={3} maxLength={300}/>
          </label> : via && <>
            <label>{es?"Quién autorizó":"Approved by"}<input name="name" required minLength={2} maxLength={120} className="block w-full rounded border p-2"/></label>
            <label>{es?"Fecha y hora del taller":"Workshop date and time"}<input type="datetime-local" name="when" required className="block w-full min-w-0 rounded border p-2"/></label>
            <label>{es?"Nota":"Note"}<textarea name="note" required minLength={3} maxLength={500} className="block w-full rounded border p-2"/></label>
            <p>{es?"Pide también confirmación por WhatsApp.":"Ask for WhatsApp confirmation too."}</p>
          </>}
          <button className={primary} disabled={busy || !via}>{es?"Registrar aprobación":"Record approval"}</button>
        </form>
      )}
      {estado === "APROBADA" && !needsEvidence && (
        <button
          className={primary}
          disabled={busy}
          onClick={() =>
            run(
              () => convertWorkshopQuote(id),
              es ? "Orden creada" : "Order created",
            )
          }
        >
          {es ? "Convertir a orden" : "Convert to order"}
        </button>
      )}
      {order?.paid && Number(order.balance) > 0 && (
        <p>
          {es ? "Recibido" : "Received"}: {mxn(order.received)} ·{" "}
          {es ? "Saldo" : "Balance"}: {mxn(order.balance)}
        </p>
      )}
      {order?.paid && Number(order.balance) === 0 && (
        <strong>{es ? "Pagada" : "Paid"}</strong>
      )}
      {!order?.canceled && <PaymentReceipt es={es} attempt={attempt} balance={order?.balance ?? total}/>}
      {!attempt.receipt && !attempt.failed && !attempt.checking && ((estado === "APROBADA" && !needsEvidence) || (order && !order.canceled)) &&
        Number(order?.balance ?? total) > 0 &&
        (confirmPay ? (
          <>
            {partial && (
              <label>
                {es ? "Importe recibido (MXN)" : "Amount received (MXN)"}{" "}
                <input
                  className={button}
                  type="number"
                  min="0.01"
                  step="0.01"
                  max={order?.balance ?? total}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            )}
            <label>
              {es ? "Pago recibido por" : "Payment received by"}{" "}
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as typeof method)}
                className={button}
              >
                <option value="EFECTIVO">{es ? "Efectivo" : "Cash"}</option>
                <option value="TRANSFERENCIA">
                  {es ? "Transferencia" : "Transfer"}
                </option>
                <option value="TARJETA">{es ? "Tarjeta" : "Card"}</option>
              </select>
            </label>
            <button
              disabled={
                busy ||
                (partial &&
                  !(
                    Number(amount) > 0 &&
                    Number(amount) <= Number(order?.balance ?? total)
                  ))
              }
              className={primary}
              onClick={() =>
                run(
                  async () => {
                    const requestKey = await attempt.begin();
                    const monto = partial ? amount : (order?.balance ?? total);
                    const saved = await settleWorkshopQuote(
                      id,
                      {
                        metodo: method,
                        monto, requestKey, scope, expectedBalance: order?.balance ?? total,
                      },
                      partial ? "partial" : "full",
                    );
                    attempt.complete(requestKey, { id: saved.id, label: mxn(monto) });
                    setConfirmPay(false);
                  },
                  es
                    ? "Pago registrado en caja"
                    : "Payment recorded in cash box",
                )
              }
            >
              {es ? "Confirmar pago recibido" : "Confirm received payment"} · $
              {partial ? amount : (order?.balance ?? total)} MXN
            </button>
            <button
              className={button}
              disabled={busy}
              onClick={() => setConfirmPay(false)}
            >
              {es ? "Cancelar" : "Cancel"}
            </button>
          </>
        ) : (
          <>
            <button
              className={primary}
              onClick={() => {
                setPartial(true);
                setAmount("");
                setConfirmPay(true);
              }}
            >
              {es
                ? "Registrar anticipo / abono"
                : "Record deposit / partial payment"}
            </button>
            <button
              className={primary}
              onClick={() => {
                setPartial(false);
                setConfirmPay(true);
              }}
            >
              {es ? "Marcar como pagada" : "Mark as paid"}
            </button>
          </>
        ))}
    </div>
  );
}
