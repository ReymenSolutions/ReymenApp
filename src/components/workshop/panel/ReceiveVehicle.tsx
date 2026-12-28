"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { createWorkshopVehicle, searchWorkshopVehicles } from "@/actions/workshop";
import type { BoardCar } from "@/lib/workshop/panel-board";
import { maxVehicleYear } from "@/lib/workshop/vehicle-year";
import vehicleCatalog from "@/lib/workshop/vehicle-catalog.json";
import { getErrorMessage } from "@/lib/user-error";
import { confirmPhoneOwner } from "../confirmPhoneOwner";
import { VehicleCatalogPicker } from "../VehicleCatalogPicker";
import { CarLine, input, label, primary, secondary } from "./ui";

type Found = BoardCar & { id: string; orderId?: string | null };
const quote = (id: string) => "/portal/workshop/quotes/new?vehicleId=" + id;

/** Primero se busca: el mismo auto no se captura dos veces. */
export function ReceiveVehicle({ es, recent }: { es: boolean; recent: Found[] }) {
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; rows: Found[]; failed?: boolean }>();
  const turn = useRef(0);
  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) return;
    const current = ++turn.current;
    const timer = window.setTimeout(async () => {
      try { const rows = await searchWorkshopVehicles(term); if (current === turn.current) setResult({ query: term, rows }); }
      catch { if (current === turn.current) setResult({ query: term, rows: [], failed: true }); }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [term]);

  if (creating) return <NewVehicle es={es} onCancel={() => setCreating(false)} />;
  const searching = term.length >= 2;
  const waiting = searching && result?.query !== term;
  const rows = searching ? result?.rows ?? [] : recent;
  return <div className="space-y-6">
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
      <label className="relative block">
        <span className="sr-only">{es ? "Buscar un auto que ya ha venido" : "Find a returning vehicle"}</span>
        <Search aria-hidden className="pointer-events-none absolute left-5 top-1/2 h-6 w-6 -translate-y-1/2 text-slate-600" />
        <input autoFocus type="search" value={query} maxLength={80} autoComplete="off" onChange={(event) => setQuery(event.target.value)}
          placeholder={es ? "Placas, nombre o teléfono" : "Plate, name or phone"}
          className="min-h-16 w-full rounded-2xl border border-slate-300 bg-white pl-14 pr-4 text-lg text-slate-950 placeholder:text-slate-500" />
      </label>
      <button type="button" onClick={() => setCreating(true)} className={primary + " min-h-16 rounded-2xl px-7 text-lg"}>{es ? "Registrar auto nuevo" : "Register new vehicle"}</button>
    </div>
    <section aria-live="polite" aria-busy={waiting}>
      <h2 className="mb-3 text-base font-medium text-slate-700">
        {searching ? (waiting ? (es ? "Buscando…" : "Searching…") : result?.failed ? (es ? "No se pudo buscar. Revisa tu conexión e inténtalo de nuevo." : "Could not search. Check your connection and try again.")
          : rows.length ? (es ? "Elige el auto para cotizarlo" : "Choose the vehicle to quote it") : (es ? "No hay ningún auto con esos datos. Regístralo como nuevo." : "No vehicle matches. Register it as new."))
          : rows.length ? (es ? "Últimos autos atendidos" : "Recent vehicles") : ""}
      </h2>
      <ul className={`grid gap-3 transition-opacity lg:grid-cols-2 ${waiting ? "opacity-50" : ""}`}>
        {rows.map((row) => <li key={row.id}>
          <Link href={row.orderId ? `/portal/workshop?tab=orders&orderId=${row.orderId}` : quote(row.id)}
            className="block h-full rounded-2xl border border-slate-200 bg-white p-5 transition-[border-color,transform] duration-150 hover:border-[#4b93e6] active:scale-[0.99] motion-reduce:transform-none">
            <CarLine row={row} />
            <p className="mt-1 text-base text-slate-700">{row.customer}{row.orderId ? (es ? ". Ya tiene una orden abierta" : ". Already has an open order") : ""}</p>
          </Link>
        </li>)}
      </ul>
    </section>
  </div>;
}

function NewVehicle({ es, onCancel }: { es: boolean; onCancel: () => void }) {
  const router = useRouter();
  const [make, setMake] = useState(""), [model, setModel] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const models = Object.entries(vehicleCatalog).find(([name]) => name.toLocaleLowerCase() === make.trim().toLocaleLowerCase())?.[1] ?? [];
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget), text = (key: string) => String(data.get(key) ?? "");
    setBusy(true); setError("");
    try {
      const vehicle = { customerId: "", newCustomer: { name: text("name"), phone: text("phone") }, marca: text("marca"), modelo: text("modelo"), anio: text("anio"), placas: text("placas"), kilometrajeActual: text("km") };
      let saved = await createWorkshopVehicle(vehicle);
      if (saved.owner) {
        if (!await confirmPhoneOwner(saved.owner, es)) { setBusy(false); return; }
        saved = await createWorkshopVehicle({ ...vehicle, phoneConfirmed: true });
      }
      if (saved.id) router.push(quote(saved.id));
    } catch (cause) { setError(getErrorMessage(cause, es ? "No se pudo guardar" : "Could not save")); setBusy(false); }
  }
  return <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8">
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[2fr_3fr]">
      <fieldset className="min-w-0 space-y-4">
        <legend className="mb-4 text-xl font-semibold text-slate-950">{es ? "Cliente" : "Customer"}</legend>
        <label className={label}>{es ? "Teléfono" : "Phone"}<input autoFocus className={input} name="phone" type="tel" inputMode="tel" autoComplete="off" required minLength={10} maxLength={30} /></label>
        <label className={label}>{es ? "Nombre" : "Name"}<input className={input} name="name" autoComplete="off" required minLength={2} maxLength={120} /></label>
        <p className="text-sm text-slate-600">{es ? "Si el teléfono ya es de alguien, te decimos quién antes de guardar." : "If the phone already belongs to someone, we show who before saving."}</p>
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="mb-4 text-xl font-semibold text-slate-950">{es ? "Auto" : "Vehicle"}</legend>
        <div className="grid gap-4 sm:grid-cols-2 [&_input]:min-h-12 [&_input]:rounded-xl [&_input]:text-base">
          <VehicleCatalogPicker name="marca" label={es ? "Marca" : "Make"} value={make} onChange={(next) => { setMake(next); setModel(""); }} options={Object.keys(vehicleCatalog)} placeholder={es ? "Busca o escribe" : "Search or type"} />
          <VehicleCatalogPicker name="modelo" label={es ? "Modelo" : "Model"} value={model} onChange={setModel} options={models} placeholder={es ? "Busca o escribe" : "Search or type"} />
          <label className={label}>{es ? "Año" : "Year"}<input className={input} name="anio" type="number" inputMode="numeric" min={1900} max={maxVehicleYear()} required /></label>
          <label className={label}>{es ? "Placas" : "Plate"}<input className={input + " uppercase"} name="placas" autoComplete="off" maxLength={20} /></label>
          <label className={label}>{es ? "Kilometraje" : "Mileage"}<input className={input} name="km" type="number" inputMode="numeric" min={0} max={10_000_000} /></label>
          <p className="self-end pb-1 text-sm text-slate-600">{es ? "Placas y kilometraje pueden quedar para después, pero se piden para dar folio a la cotización." : "Plate and mileage can wait, but are required to number the quote."}</p>
        </div>
      </fieldset>
    </div>
    {error && <p role="alert" className="mt-6 rounded-xl bg-red-50 px-4 py-3 text-base text-red-800">{error}</p>}
    <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <button type="button" disabled={busy} onClick={onCancel} className={secondary}>{es ? "Buscar un auto conocido" : "Find a known vehicle"}</button>
      <button disabled={busy} className={primary + " sm:min-w-52"}>{busy ? (es ? "Guardando…" : "Saving…") : (es ? "Guardar y cotizar" : "Save and quote")}</button>
    </div>
  </form>;
}
