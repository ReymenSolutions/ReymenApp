"use client";

import { useState } from "react";

export function WorkshopPractice({ es }: { es: boolean }) {
  const [step, setStep] = useState(0);
  const actions = es
    ? [
        "Recibir el auto",
        "Cotizar $100 de ejemplo",
        "Registrar aprobación",
        "Terminar el trabajo",
        "Confirmar cobro de $100",
        "Entregar auto",
      ]
    : [
        "Check in vehicle",
        "Quote example price of $100",
        "Record approval",
        "Finish work",
        "Confirm $100 payment",
        "Deliver vehicle",
      ];
  const states = es
    ? [
        "Esperando recepción",
        "Auto recibido",
        "Cotización enviada",
        "Trabajo autorizado",
        "Listo para entregar",
        "Pagado",
        "Entregado",
      ]
    : [
        "Awaiting intake",
        "Vehicle received",
        "Quote sent",
        "Work authorized",
        "Ready for pickup",
        "Paid",
        "Delivered",
      ];
  return (
    <details className="rounded-xl bg-[#142537] px-4 py-3 text-[#f8fafc]">
      <summary className="cursor-pointer font-semibold">
        {es ? "Practicar en modo demo" : "Practice in demo mode"}
      </summary>
      <p className="my-3">
        {es
          ? "Auto de ejemplo · Práctica local, sin afectar caja ni clientes."
          : "Example vehicle · Local practice, separate from customers and cash."}
      </p>
      <p aria-live="polite">
        {states[step]} · {es ? "Ingresos demo" : "Demo income"}: $
        {step >= 5 ? 100 : 0} MXN
      </p>
      {step < actions.length && (
        <button
          type="button"
          className="mt-3 rounded-lg bg-[#245A9F] p-3"
          onClick={() => setStep(step + 1)}
        >
          {actions[step]}
        </button>
      )}
      {step > 0 && (
        <button
          type="button"
          className="p-3 underline"
          onClick={() => setStep(0)}
        >
          {es ? "Reiniciar práctica" : "Restart practice"}
        </button>
      )}
    </details>
  );
}
