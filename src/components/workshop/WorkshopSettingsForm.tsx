"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { saveWorkshopSettings } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";

export function WorkshopSettingsForm({ lang, defaults }: { lang: string; defaults: { vigenciaDias: number; garantiaDias: number; garantiaKm: number; telefono: string; diasCerrados: string[] } }) {
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(defaults.diasCerrados);
  const [day, setDay] = useState("");
  const router = useRouter();
  const es = lang === "es";
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await saveWorkshopSettings({ vigenciaDias: Number(data.get("vigenciaDias")), garantiaDias: Number(data.get("garantiaDias")), garantiaKm: Number(data.get("garantiaKm")), telefono: String(data.get("telefono") ?? ""), diasCerrados: days });
      toast.success(es ? "Configuración guardada" : "Settings saved"); router.refresh();
    } catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo guardar" : "Could not save")); }
    finally { setBusy(false); }
  }
  const field = "mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm";
  return <form onSubmit={submit} className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
    <h2 className="font-semibold">{es ? "Vigencia y garantía por defecto" : "Default validity and warranty"}</h2>
    <p className="mt-1 text-xs text-slate-600">{es ? "Se aplican a cotizaciones nuevas; las anteriores conservan sus condiciones." : "Applies to new quotes; older quotes keep their terms."}</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-3">
      <label className="text-sm">{es ? "Vigencia (días)" : "Validity (days)"}<input className={field} name="vigenciaDias" type="number" min={1} max={365} required defaultValue={defaults.vigenciaDias} /></label>
      <label className="text-sm">{es ? "Garantía (días)" : "Warranty (days)"}<input className={field} name="garantiaDias" type="number" min={0} max={3650} required defaultValue={defaults.garantiaDias} /></label>
      <label className="text-sm">{es ? "Garantía (km)" : "Warranty (km)"}<input className={field} name="garantiaKm" type="number" min={0} max={100000} required defaultValue={defaults.garantiaKm} /></label>
    </div>
    <h2 className="mt-6 font-semibold">{es ? "Datos del taller" : "Workshop details"}</h2>
    <label className="mt-2 block max-w-sm text-sm">{es ? "Teléfono público (10 dígitos)" : "Public phone (10 digits)"}<input className={field} name="telefono" type="tel" maxLength={30} defaultValue={defaults.telefono} /></label>
    <p className="mt-1 text-xs text-slate-600">{es ? "Aparece en los PDF y en la tarjeta de lealtad. El sitio web y la SmartCard se actualizan aparte." : "Shown on PDFs and the loyalty card. The website and SmartCard are updated separately."}</p>
    <h3 className="mt-4 text-sm font-semibold">{es ? "Días cerrados y festivos" : "Closed days and holidays"}</h3>
    <p className="text-xs text-slate-600">{es ? "Esos días no se ofrecen horarios en el sitio, el chat ni las citas internas. El horario semanal y la zona horaria se cambian en Citas → Configurar." : "No times are offered on those days on the website, chat or internal booking. Weekly hours and time zone are set in Appointments → Configure."}</p>
    <div className="mt-2 flex flex-wrap items-end gap-2">
      <label className="text-sm">{es ? "Fecha" : "Date"}<input className={field} type="date" value={day} onChange={(event) => setDay(event.target.value)} /></label>
      <button type="button" disabled={!day} onClick={() => { setDays((old) => [...new Set([...old, day])].sort()); setDay(""); }} className="min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-blue-800 disabled:opacity-50">{es ? "Agregar día" : "Add day"}</button>
    </div>
    {days.length ? <ul className="mt-2 flex flex-wrap gap-2">{days.map((d) => <li key={d} className="flex items-center gap-2 rounded-md border border-slate-300 px-2 py-1 text-sm">{new Date(d + "T12:00:00Z").toLocaleDateString(es ? "es-MX" : "en-US", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })}<button type="button" aria-label={(es ? "Quitar " : "Remove ") + d} onClick={() => setDays((old) => old.filter((x) => x !== d))} className="px-1 font-bold">×</button></li>)}</ul> : <p className="mt-2 text-sm text-slate-600">{es ? "Sin días cerrados." : "No closed days."}</p>}
    <button disabled={busy} className="mt-4 rounded-md bg-[#245A9F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{es ? "Guardar configuración" : "Save settings"}</button>
  </form>;
}
