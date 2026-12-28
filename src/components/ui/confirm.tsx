"use client";

import { useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { DialogOverlay, DialogPortal } from "@/components/ui/dialog";

/** `rows` son los datos que hay que revisar antes de aceptar (monto, saldo que queda); el último se resalta. */
export type Ask = { title: string; note?: string; rows?: [label: string, value: string][]; confirm: string; danger?: boolean };
type Pending = Ask & { resolve: (accepted: boolean) => void };

let show: ((ask: Pending) => void) | null = null;

/**
 * Pide confirmación con la ventana de la app, no con la del navegador. Resuelve false al cerrar, con Escape o con «Volver».
 * Sin la ventana montada (una pantalla fuera del portal) usa la del navegador, para no aceptar nada sin preguntar.
 */
export function askConfirm(ask: Ask): Promise<boolean> {
  if (!show) return Promise.resolve(window.confirm([ask.title, ask.note, ...(ask.rows ?? []).map((row) => row.join(": "))].filter(Boolean).join("\n")));
  return new Promise((resolve) => show!({ ...ask, resolve }));
}

/** Se monta una sola vez en el portal. */
export function ConfirmHost({ lang }: { lang: string }) {
  const [ask, setAsk] = useState<Pending | null>(null);
  const current = useRef<Pending | null>(null);
  useEffect(() => {
    const open = (next: Pending) => { current.current?.resolve(false); current.current = next; setAsk(next); };
    show = open;
    return () => { if (show === open) show = null; current.current?.resolve(false); current.current = null; };
  }, []);
  function answer(accepted: boolean) {
    current.current?.resolve(accepted);
    current.current = null;
    setAsk(null);
  }
  const rows = ask?.rows ?? [];
  return (
    <DialogPrimitive.Root open={!!ask} onOpenChange={(open) => { if (!open) answer(false); }}>
      {ask && <DialogPortal>
        <DialogOverlay className="z-[60]" />
        <DialogPrimitive.Content role="alertdialog" {...(ask.note ? {} : { "aria-describedby": undefined })}
          className="fixed left-[50%] top-[50%] z-[60] grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto rounded-card border border-slate-200 bg-white p-5 shadow-pop data-[state=open]:animate-pop-in sm:p-6">
          <DialogPrimitive.Title className="text-lg font-semibold text-slate-900 [overflow-wrap:anywhere]">{ask.title}</DialogPrimitive.Title>
          {ask.note && <DialogPrimitive.Description className="whitespace-pre-line text-sm text-slate-700 [overflow-wrap:anywhere]">{ask.note}</DialogPrimitive.Description>}
          {rows.length > 0 && <dl className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {rows.map(([label, value], index) => <div key={label} className="flex items-baseline justify-between gap-4 px-3 py-2.5">
              <dt className="shrink-0 text-sm text-slate-600">{label}</dt>
              <dd className={`min-w-0 text-right text-slate-900 [overflow-wrap:anywhere] ${index === rows.length - 1 ? "text-lg font-bold" : "text-sm font-medium"}`}>{value}</dd>
            </div>)}
          </dl>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => answer(false)} className="min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50">{lang === "es" ? "Volver" : "Go back"}</button>
            <button type="button" data-confirm onClick={() => answer(true)} className={`min-h-11 rounded-md px-4 py-2 text-sm font-semibold text-[#fff] ${ask.danger ? "bg-[#B42318] hover:bg-[#912018]" : "bg-[#245A9F] hover:bg-[#1C4A84]"}`}>{ask.confirm}</button>
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>}
    </DialogPrimitive.Root>
  );
}
