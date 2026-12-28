"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { saveWorkshopSettings } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";
import { isOfficialHoliday, officialHolidays } from "@/lib/workshop/holidays";
import { BELL_KINDS } from "@/lib/workshop/bell-kinds";
import { zoneLabel } from "@/lib/workshop/format";

const BELL_LABELS: Record<(typeof BELL_KINDS)[number], [string, string]> = {
  request: ["Solicitud nueva del sitio", "New website request"], appointment: ["Cita en línea por confirmar", "Online appointment to confirm"], cancelled: ["Cita cancelada", "Cancelled appointment"],
  approved: ["Cotización autorizada sin orden", "Approved quote without an order"], payment: ["Pago registrado o por revisar", "Payment recorded or to review"], expiring: ["Cotización por vencer", "Quote about to expire"],
  ready: ["Auto listo para entregar", "Vehicle ready"], overdue: ["Saldo atrasado", "Overdue balance"], site: ["Falla del sitio al guardar", "Website failed to save"],
};
const dayLabel = (day: string, es: boolean) => new Date(day + "T12:00:00Z").toLocaleDateString(es ? "es-MX" : "en-US", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });

export function WorkshopSettingsForm({ lang, defaults }: { lang: string; defaults: { vigenciaDias: number; garantiaDias: number; garantiaKm: number; telefono: string; direccion: string; publishedAddress: string | null; diasCerrados: string[]; festivosAbiertos: string[]; avisosApagados: string[]; hours: string | null; timezone: string; today: string } }) {
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(() => defaults.diasCerrados.filter((d) => !isOfficialHoliday(d)));
  const [opened, setOpened] = useState(defaults.festivosAbiertos);
  const [muted, setMuted] = useState(defaults.avisosApagados);
  const [day, setDay] = useState("");
  const [address, setAddress] = useState(defaults.direccion);
  const addDay = () => {
    if (isOfficialHoliday(day)) setOpened((old) => old.filter((d) => d !== day));
    else setDays((old) => [...new Set([...old, day])].sort());
    setDay("");
  };
  const year = Number(defaults.today.slice(0, 4));
  const holidays = [...officialHolidays(year), ...officialHolidays(year + 1)].filter((d) => d >= defaults.today).slice(0, 8);
  const router = useRouter();
  const es = lang === "es";
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await saveWorkshopSettings({ vigenciaDias: Number(data.get("vigenciaDias")), garantiaDias: Number(data.get("garantiaDias")), garantiaKm: Number(data.get("garantiaKm")), telefono: String(data.get("telefono") ?? ""), direccion: String(data.get("direccion") ?? ""), diasCerrados: days, festivosAbiertos: opened, avisosApagados: muted as (typeof BELL_KINDS)[number][] });
      toast.success(es ? "Configuración guardada" : "Settings saved"); router.refresh();
    } catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo guardar" : "Could not save")); }
    finally { setBusy(false); }
  }
  const missing = [!defaults.telefono && (es ? "el teléfono" : "phone"), !defaults.direccion && (es ? "la dirección" : "address"), !defaults.hours && (es ? "el horario (Citas → Configurar)" : "hours (Appointments → Configure)")].filter(Boolean);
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
    <label className="mt-2 block max-w-sm text-sm">{es ? "Teléfono público (10 dígitos)" : "Public phone (10 digits)"}<input className={field} name="telefono" type="tel" autoComplete="off" maxLength={30} defaultValue={defaults.telefono} /></label>
    <label className="mt-3 block max-w-xl text-sm">{es ? "Dirección" : "Address"}<input className={field} name="direccion" autoComplete="off" maxLength={160} value={address} onChange={(event) => setAddress(event.target.value)} /></label>
    {defaults.publishedAddress && address.trim() !== defaults.publishedAddress && <div role="status" className="mt-2 max-w-xl rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><p>{es ? `Es distinta de la dirección confirmada del taller: ${defaults.publishedAddress}` : `This differs from the shop’s confirmed address: ${defaults.publishedAddress}`}</p><button type="button" onClick={() => setAddress(defaults.publishedAddress!)} className="mt-2 min-h-11 font-semibold underline">{es ? "Usar la del sitio" : "Use the website address"}</button></div>}
    <dl className="mt-3 text-sm"><div className="flex flex-wrap gap-x-2"><dt className="font-medium">{es ? "Horario:" : "Hours:"}</dt><dd>{defaults.hours ?? (es ? "sin guardar" : "not set")}</dd></div><div className="flex flex-wrap gap-x-2"><dt className="font-medium">{es ? "Zona horaria:" : "Time zone:"}</dt><dd>{zoneLabel(defaults.timezone, es)}</dd></div></dl>
    {missing.length ? <p role="status" className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{es ? `Falta ${missing.join(" y ")}. Mientras tanto no sale en los PDF.` : `Missing: ${missing.join(", ")}. PDFs leave it out for now.`}</p>
      : <p className="mt-1 text-xs text-slate-600">{es ? "La dirección y el horario salen de aquí en el sitio, el chat, los PDF y la tarjeta de lealtad. El horario se edita en Citas → Configurar y es el mismo que abre las citas. El teléfono de las páginas del sitio y la SmartCard publicada se cambian aparte." : "The website, chat, PDFs and loyalty card use this address and these hours. Hours are edited in Appointments → Configure and also open the booking times. The phone on website pages and the published SmartCard are changed separately."}</p>}
    <h3 className="mt-4 text-sm font-semibold">{es ? "Días cerrados y festivos" : "Closed days and holidays"}</h3>
    <p className="text-xs text-slate-600">{es ? "Esos días no se ofrecen horarios en el sitio, el chat ni las citas internas. El horario semanal y la zona horaria se cambian en Citas → Configurar." : "No times are offered on those days on the website, chat or internal booking. Weekly hours and time zone are set in Appointments → Configure."}</p>
    <fieldset className="mt-3"><legend className="text-sm font-medium">{es ? "Festivos oficiales: cerrados, salvo los que marques" : "Official holidays: closed unless you tick them"}</legend>
      <div className="mt-1 grid gap-x-4 sm:grid-cols-2">{holidays.map((d) => <label key={d} className="flex min-h-11 min-w-0 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={opened.includes(d)} onChange={(event) => setOpened((old) => event.target.checked ? [...old, d] : old.filter((x) => x !== d))} /><span className="min-w-0">{es ? "Sí abrimos el " : "Open on "}{dayLabel(d, es)}<span className={`ml-2 whitespace-nowrap text-xs font-semibold ${opened.includes(d) ? "text-emerald-700" : "text-slate-600"}`}>{opened.includes(d) ? (es ? "Abierto" : "Open") : (es ? "Cerrado" : "Closed")}</span></span></label>)}</div>
    </fieldset>
    <fieldset className="mt-3"><legend className="text-sm font-medium">{es ? "Avisos en la campana" : "Bell notifications"}</legend>
      <div className="mt-1 grid gap-x-4 sm:grid-cols-2">{BELL_KINDS.map((kind) => <label key={kind} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={!muted.includes(kind)} onChange={(event) => setMuted((old) => event.target.checked ? old.filter((x) => x !== kind) : [...old, kind])} />{BELL_LABELS[kind][es ? 0 : 1]}</label>)}</div>
    </fieldset>
    <p className="mt-3 text-sm font-medium">{es ? "Otros días cerrados" : "Other closed days"}</p>
    <div className="mt-2 grid max-w-sm grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
      <label className="min-w-0 text-sm">{es ? "Fecha" : "Date"}<input className={field} type="date" value={day} onChange={(event) => setDay(event.target.value)} /></label>
      <button type="button" disabled={!day} onClick={addDay} className="min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-blue-800 disabled:opacity-50">{es ? "Agregar día" : "Add day"}</button>
    </div>
    {days.length ? <ul className="mt-2 flex flex-wrap gap-2">{days.map((d) => <li key={d} className="flex items-center gap-2 rounded-md border border-slate-300 px-2 py-1 text-sm">{dayLabel(d, es)}<button type="button" aria-label={(es ? "Quitar " : "Remove ") + d} onClick={() => setDays((old) => old.filter((x) => x !== d))} className="px-1 font-bold">×</button></li>)}</ul> : <p className="mt-2 text-sm text-slate-600">{es ? "Ninguno." : "None."}</p>}
    <button disabled={busy} className="mt-4 rounded-md bg-[#245A9F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{es ? "Guardar configuración" : "Save settings"}</button>
  </form>;
}
