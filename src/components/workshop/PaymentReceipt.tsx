"use client";
import { mxn } from "@/lib/workshop/format";
import { recoverWorkshopPayment } from "@/actions/workshop";
import { useWorkshopAttempt } from "./useWorkshopAttempt";

// La cotización es única por orden y ya existe antes de convertirla con el primer pago.
export function usePaymentReceipt(scope: string, quoteId: string) {
  return useWorkshopAttempt(scope, "payment", quoteId, recoverWorkshopPayment);
}

export function PaymentReceipt({ attempt, es, balance }: { attempt: ReturnType<typeof usePaymentReceipt>; es: boolean; balance: string }) {
  if (attempt.failed) return <button onClick={attempt.retry}>{es ? "Consultar el último pago" : "Check last payment"}</button>;
  if (!attempt.receipt) return null;
  return <div className="flex flex-wrap items-center gap-2 break-words rounded-lg border p-2 text-sm">
    <p role="status">{es ? "Pago registrado" : "Payment recorded"} · {attempt.receipt.label} · {es ? "Saldo" : "Balance"} {mxn(balance)}</p>
    {Number(balance) > 0 && <button className="rounded-md border p-2 font-semibold" onClick={attempt.another}>
      {es ? "Registrar otro abono" : "Record another payment"}
    </button>}
  </div>;
}
