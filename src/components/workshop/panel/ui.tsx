"use client";

import type { ReactNode } from "react";
import type { BoardCar } from "@/lib/workshop/panel-board";

export const primary =
  "inline-flex min-h-12 items-center justify-center rounded-xl bg-[#0a63c9] px-5 text-base font-semibold text-[#fff] transition-[background-color,transform] duration-150 hover:bg-[#0856b0] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 motion-reduce:transform-none";
export const secondary =
  "inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-5 text-base font-semibold text-slate-900 transition-[background-color,transform] duration-150 hover:bg-slate-50 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 motion-reduce:transform-none";
export const input =
  "mt-1.5 block min-h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-950 placeholder:text-slate-500";
export const label = "block text-sm font-medium text-slate-700";

export function money(value: string | number, es: boolean) {
  return new Intl.NumberFormat(es ? "es-MX" : "en-US", { style: "currency", currency: "MXN", currencyDisplay: "narrowSymbol" }).format(Number(value));
}

export function ago(from: string, now: string, es: boolean) {
  const minutes = Math.max(0, Math.floor((Date.parse(now) - Date.parse(from)) / 60_000));
  if (minutes < 1) return es ? "Ahora" : "Now";
  const [n, unit] = minutes < 60 ? [minutes, "min"] : minutes < 1440 ? [Math.floor(minutes / 60), "h"] : [Math.floor(minutes / 1440), es ? (minutes < 2880 ? "día" : "días") : "d"];
  return es ? `Hace ${n} ${unit}` : `${n} ${unit} ago`;
}

export function CarLine({ row }: { row: BoardCar }) {
  return <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-semibold leading-snug text-slate-950">
    <span className="min-w-0 break-words">{row.car}</span>
    {row.plate && <span className="rounded-md border border-slate-300 px-2 text-sm font-semibold tracking-wide text-slate-800">{row.plate}</span>}
  </p>;
}

/** Una fila de trabajo: qué auto es, qué falta y una sola acción. */
export function WorkRow({ row, detail, meta, action, children }: { row: BoardCar; detail?: ReactNode; meta?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return <li className="rounded-2xl border border-slate-200 bg-white p-4 sm:px-6 sm:py-5">
    <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0 space-y-1">
        <CarLine row={row} />
        <p className="break-words text-base text-slate-700">{row.customer}{detail ? <>{row.customer ? ". " : ""}{detail}</> : null}</p>
        {meta && <div className="text-sm text-slate-600">{meta}</div>}
      </div>
      {action && <div className="grid sm:min-w-56">{action}</div>}
    </div>
    {children && <div className="mt-5 border-t border-slate-200 pt-5 motion-safe:animate-[pop-in_180ms_var(--ease-smooth)_both]">{children}</div>}
  </li>;
}

export function Choice<T extends string>({ legend, value, options, onChange }: { legend: string; value: T | ""; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return <fieldset>
    <legend className={label}>{legend}</legend>
    <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1">
      {options.map((option) => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}
        className={`min-h-11 rounded-lg px-1 text-sm font-semibold transition-colors sm:text-base ${value === option.value ? "bg-[#0a63c9] text-[#fff]" : "text-slate-800 hover:bg-slate-50"}`}>{option.label}</button>)}
    </div>
  </fieldset>;
}

export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center">
    <p className="text-xl font-semibold text-slate-950">{title}</p>
    <p className="mx-auto mt-2 max-w-md text-base text-slate-700">{text}</p>
    {children && <div className="mt-6">{children}</div>}
  </div>;
}
