"use client";

import { mxn } from "@/lib/workshop/format";
import { useWorkshopAttempt } from "./useWorkshopAttempt";
import { recoverManualQuote } from "@/actions/workshop";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  cancelWorkshopOrder,
  closeWorkshopQuote,
  refundWorkshopOrder,
  reviseWorkshopQuote,
} from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";

const field =
  "w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900";
const button =
  "min-h-10 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50";

export function QuoteCorrections({
  origin, scope, id,
  es,
  draft,
  closed,
  converted,
}: {
  origin:string; scope:string; id: string;
  es: boolean;
  draft: boolean;
  closed: boolean;
  converted: boolean;
}) {
  const [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  const attempt=useWorkshopAttempt(draft?"":scope,"revision",id,recoverManualQuote);
  async function run(revision: boolean) {
    setBusy(true);
    try {
      if (revision) {
        const key=await attempt.begin();
        const copy = await reviseWorkshopQuote(id,key,scope);
        attempt.complete(key,{id:copy.id,label:es?"Revisión":"Revision"});
        router.push("/portal/workshop/quotes/new?editId=" + copy.id+"&origin="+origin);
      } else {
        await closeWorkshopQuote(id, reason);
        router.refresh();
      }
    } catch (error) {
      toast.error(
        getErrorMessage(
          error,
          es ? "Revisa la cotización" : "Review the quote",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="mt-3 rounded-lg border border-slate-200 p-3">
      <summary className="cursor-pointer font-semibold">
        {es ? "Corregir o cancelar cotización" : "Correct or cancel quote"}
      </summary>
      <p className="my-2 text-sm">
        {draft
          ? es
            ? "Puedes editar este borrador antes de emitir su folio."
            : "You can edit this draft before issuing its reference."
          : es
            ? "Para cambiar una cotización emitida, crea una revisión. Revisa, envía y solicita aprobación de la nueva versión."
            : "To change an issued quote, create a revision. Review, send and request approval for the new version."}
      </p>
      <div className="flex flex-wrap gap-2">
        {draft ? (
          <Link
            className={button}
            href={"/portal/workshop/quotes/new?editId=" + id+"&origin="+origin}
          >
            {es ? "Editar borrador" : "Edit draft"}
          </Link>
        ) : attempt.failed ? <button onClick={attempt.retry}>{es?"Consultar la revisión":"Check revision"}</button>
        : attempt.receipt ? <>
          <Link className={button} href={"/portal/workshop?tab=quotes&view=mine&quoteId="+attempt.receipt.id}>{es?"Abrir revisión":"Open revision"}</Link>
          <button className={button} onClick={attempt.another}>{es?"Preparar otra revisión":"Prepare another revision"}</button>
        </> : (
          <button
            type="button"
            className={button}
            disabled={busy || attempt.checking}
            onClick={() => run(true)}
          >
            {es ? "Crear revisión editable" : "Create editable revision"}
          </button>
        )}
      </div>
      {converted && (
        <p className="mt-2 text-sm">
          {es
            ? "Esta cotización tiene una orden. Revisa esa orden para cancelar el trabajo."
            : "This quote has an order. Review that order to cancel the job."}
        </p>
      )}
      {!closed && !converted && (
        <div className="mt-3 space-y-2">
          <label className="block">
            {es
              ? "Motivo de cancelación (mínimo 10 caracteres)"
              : "Cancellation reason (minimum 10 characters)"}
            <textarea
              className={field}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
            />
          </label>
          <p className="text-sm">
            {es
              ? "La cotización quedará cerrada como Rechazada y conservará su folio."
              : "The quote will be closed as Rejected and retain its reference."}
          </p>
          <button
            type="button"
            className={button}
            disabled={busy || reason.trim().length < 10}
            onClick={() => run(false)}
          >
            {es
              ? "Confirmar cancelación de cotización"
              : "Confirm quote cancellation"}
          </button>
        </div>
      )}
    </details>
  );
}

export type OrderCorrectionData = {
  id: string;
  version: string;
  paid: string;
  balance: string;
  state: string;
  reason: string | null;
  retained: string | null;
  movements: { id: string; name: string; quantity: string }[];
  payments: {
    id: string;
    type: string;
    amount: string;
    method: string;
    description: string;
    when: string;
  }[];
};

export function OrderCorrections({
  order,
  es,
}: {
  order: OrderCorrectionData;
  es: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [mode, setMode] = useState<"refund" | "cancel">("refund"),
    [reason, setReason] = useState(""),
    [amount, setAmount] = useState("0"),
    [method, setMethod] = useState<"EFECTIVO" | "TRANSFERENCIA" | "TARJETA">(
      "EFECTIVO",
    ),
    [confirmed, setConfirmed] = useState(false);
  const [returns, setReturns] = useState<Record<string, string>>({});
  const [key, setKey] = useState("");
  const router = useRouter();
  const isClosed = ["ENTREGADA", "CANCELADA"].includes(order.state);
  const refund =
    mode === "cancel"
      ? Math.max(0, Number(order.paid) - Number(amount))
      : Number(amount);
  return (
    <details className="mt-4 rounded-xl border border-slate-300 p-3">
      <summary className="cursor-pointer font-semibold">
        {es
          ? "Devoluciones, correcciones y cancelación"
          : "Refunds, corrections and cancellation"}
      </summary>
      <p className="my-2">
        {es ? "Pagos netos recibidos" : "Net payments received"}: {mxn(order.paid)} · {es ? "Saldo" : "Balance"}: {mxn(order.balance)}
      </p>
      <ul className="my-3 divide-y text-sm">
        {order.payments.map((p) => (
          <li key={p.id} className="py-2">
            {p.when} · {p.description} · {p.type === "EGRESO" ? "−" : "+"}$
            {p.amount} MXN · {p.method}
          </li>
        ))}
      </ul>
      {order.reason && (
        <p>
          {es ? "Cancelada" : "Canceled"} · {order.reason} ·{" "}
          {es ? "Importe conservado" : "Amount retained"}: {mxn(order.retained)}
        </p>
      )}
      {!isClosed && (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const requestKey = key || crypto.randomUUID();
            setKey(requestKey);
            try {
              const input = {
                requestKey,
                reason,
                amount,
                method,
                version: order.version,
              };
              if (mode === "refund") await refundWorkshopOrder(order.id, input);
              else
                await cancelWorkshopOrder(order.id, {
                  ...input,
                  confirmed: true,
                  returns: order.movements.map((m) => ({
                    movementId: m.id,
                    quantity: returns[m.id] ?? "0",
                  })),
                });
              toast.success(es ? "Operación registrada" : "Operation recorded");
              setConfirmed(false);
              setKey("");
              setReason("");
              setAmount("0");
              router.refresh();
            } catch (error) {
              toast.error(
                getErrorMessage(
                  error,
                  es
                    ? "Revisa la operación y recarga si cambió la orden"
                    : "Review this operation and reload if the order changed",
                ),
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="block">
            {es ? "Operación" : "Operation"}
            <select
              className={field}
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as typeof mode);
                setConfirmed(false);
                setKey("");
              }}
            >
              <option value="refund">
                {es
                  ? "Devolver / corregir un pago recibido"
                  : "Refund / correct a received payment"}
              </option>
              <option value="cancel">
                {es ? "Cancelar toda la orden" : "Cancel the entire order"}
              </option>
            </select>
          </label>
          <label className="block">
            {mode === "cancel"
              ? es
                ? "Importe acordado que el taller conserva (MXN)"
                : "Agreed amount retained by the workshop (MXN)"
              : es
                ? "Importe a devolver (MXN)"
                : "Amount to refund (MXN)"}
            <input
              className={field}
              required
              type="number"
              min={mode === "cancel" ? 0 : 0.01}
              max={order.paid}
              step="0.01"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setConfirmed(false);
              }}
            />
          </label>
          {mode === "cancel" && (
            <>
              <p className="text-sm">
                {es
                  ? "Al cancelar, se cierra la orden y se condona todo el saldo pendiente. Registra antes cualquier cobro adicional acordado con el cliente."
                  : "Cancellation closes the order and waives its entire outstanding balance. Record any additional agreed collection first."}
              </p>
              {order.movements.map((m) => (
                <label key={m.id} className="block">
                  {m.name} ·{" "}
                  {es
                    ? "Piezas que regresan físicamente al inventario"
                    : "Parts physically returned to stock"}{" "}
                  ({es ? "máximo" : "maximum"} {m.quantity})
                  <input
                    className={field}
                    type="number"
                    min="0"
                    max={m.quantity}
                    step="0.001"
                    value={returns[m.id] ?? "0"}
                    onChange={(e) => {
                      setReturns({ ...returns, [m.id]: e.target.value });
                      setConfirmed(false);
                    }}
                  />
                </label>
              ))}
              <p className="text-sm">
                {es
                  ? "Deja 0 en piezas utilizadas o entregadas al cliente. Verifica las cantidades antes de confirmar."
                  : "Leave 0 for parts used or handed to the customer. Verify quantities before confirming."}
              </p>
            </>
          )}
          <label className="block">
            {es
              ? "Motivo y acuerdo con el cliente"
              : "Reason and agreement with customer"}
            <textarea
              className={field}
              minLength={10}
              maxLength={1000}
              required
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setConfirmed(false);
              }}
            />
          </label>
          <p className="font-semibold">
            {es ? "Dinero a devolver ahora" : "Money to refund now"}: $
            {Number.isFinite(refund) ? refund.toFixed(2) : "—"} MXN
          </p>
          <label className="block">
            {es ? "Medio de devolución" : "Refund method"}
            <select
              className={field}
              value={method}
              onChange={(e) => {
                setMethod(e.target.value as typeof method);
                setConfirmed(false);
              }}
            >
              <option value="EFECTIVO">{es ? "Efectivo" : "Cash"}</option>
              <option value="TRANSFERENCIA">
                {es ? "Transferencia" : "Transfer"}
              </option>
              <option value="TARJETA">{es ? "Tarjeta" : "Card"}</option>
            </select>
          </label>
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              required
            />
            {es
              ? "Confirmo el acuerdo, las piezas y que la devolución indicada ya se realizó."
              : "I confirm the agreement, parts and that the stated refund has been made."}
          </label>
          <button className={button} disabled={busy || !confirmed}>
            {mode === "cancel"
              ? es
                ? "Confirmar cancelación y devolución"
                : "Confirm cancellation and refund"
              : es
                ? "Confirmar devolución"
                : "Confirm refund"}
          </button>
        </form>
      )}
    </details>
  );
}
