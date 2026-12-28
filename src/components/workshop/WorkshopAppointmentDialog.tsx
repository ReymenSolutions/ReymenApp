"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { usePreferences } from "@/context/preferences";
import { createWorkshopAppointment, getWorkshopSlots } from "@/actions/workshop-appointments";
import { confirmPhoneOwner } from "./confirmPhoneOwner";
import { getErrorMessage, translateMessage } from "@/lib/user-error";
import { maxVehicleYear } from "@/lib/workshop/vehicle-year";

type Vehicle = { id: string; marca: string | null; modelo: string | null; anio: number | null; placas: string | null };
type Customer = { id: string; name: string | null; phone: string; workshopVehicles: Vehicle[] };
const NEW = "new";
const field = "mt-1 block w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";

/** Cita interna del taller: cliente, auto y uno de los horarios libres, los mismos que ofrece el sitio. */
export function WorkshopAppointmentDialog({ customers, services, timezone, canCreateCustomer }: { customers: Customer[]; services: { id: string; name: string }[]; timezone: string; canCreateCustomer: boolean }) {
  const { lang } = usePreferences();
  const es = lang === "es";
  const router = useRouter();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [customerId, setCustomerId] = useState(""), [vehicleId, setVehicleId] = useState(""), [savedVehicle, setSavedVehicle] = useState("");
  const [serviceId, setServiceId] = useState((services.find((s) => /recepci/i.test(s.name)) ?? services[0])?.id ?? "");
  const [day, setDay] = useState(""), [slots, setSlots] = useState<string[] | null>(null), [slot, setSlot] = useState(""), [slotError, setSlotError] = useState("");
  const asked = useRef(0);
  const vehicles = customers.find((c) => c.id === customerId)?.workshopVehicles ?? [];
  const newVehicle = !savedVehicle && (customerId === NEW || vehicleId === NEW);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());

  async function load(service: string, date: string) {
    const turn = ++asked.current;
    setSlot(""); setSlots(null); setSlotError("");
    if (!service || !date) return;
    try { const found = await getWorkshopSlots(service, date); if (turn === asked.current) setSlots(found); }
    catch (error) { if (turn === asked.current) setSlotError(getErrorMessage(error, es ? "No se pudieron consultar los horarios" : "Could not load times")); }
  }
  function reset() { setCustomerId(""); setVehicleId(""); setSavedVehicle(""); setDay(""); setSlots(null); setSlot(""); setSlotError(""); }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!slot) { toast.error(es ? "Elige un horario" : "Choose a time"); return; }
    const data = new FormData(event.currentTarget), text = (key: string) => String(data.get(key) ?? "");
    setBusy(true);
    try {
      const send = (phoneConfirmed: boolean) => createWorkshopAppointment({
        serviceId, startsAt: slot, reason: text("reason"),
        ...(newVehicle ? { vehicle: { phoneConfirmed, customerId: customerId === NEW ? "" : customerId, newCustomer: customerId === NEW ? { name: text("name"), phone: text("phone") } : undefined, marca: text("marca"), modelo: text("modelo"), anio: text("anio"), placas: text("placas") } } : { vehicleId: savedVehicle || vehicleId }),
      });
      let result = await send(false);
      if ("owner" in result) {
        if (!await confirmPhoneOwner(result.owner, es)) return;
        result = await send(true);
      }
      if ("owner" in result) return;
      if ("error" in result) { setSavedVehicle(result.vehicleId); toast.error(translateMessage(result.error)); await load(serviceId, day); return; }
      toast.success(es ? "Cita guardada" : "Appointment saved");
      reset(); setOpen(false); router.refresh();
    } catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo guardar la cita" : "Could not save the appointment")); }
    finally { setBusy(false); }
  }

  return <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) reset(); }}>
    <DialogTrigger asChild><Button size="sm"><Plus className="h-4 w-4" />{es ? "Nueva cita" : "New appointment"}</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>{es ? "Nueva cita del taller" : "New workshop appointment"}</DialogTitle></DialogHeader>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <label className="block">{es ? "Cliente" : "Customer"}<select className={field} required value={customerId} disabled={!!savedVehicle} onChange={(e) => { setCustomerId(e.target.value); setVehicleId(""); }}>
          <option value="">{es ? "Seleccionar" : "Select"}</option>{canCreateCustomer && <option value={NEW}>{es ? "+ Cliente nuevo" : "+ New customer"}</option>}
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name ?? c.phone} · {c.phone}</option>)}
        </select></label>
        {customerId === NEW && !savedVehicle && <div className="grid gap-3 sm:grid-cols-2">
          <label>{es ? "Nombre" : "Name"}<input className={field} name="name" required minLength={2} maxLength={120} /></label>
          <label>{es ? "Teléfono (10 dígitos)" : "Phone (10 digits)"}<input className={field} name="phone" type="tel" required minLength={10} maxLength={30} /></label>
        </div>}
        {customerId && customerId !== NEW && !savedVehicle && <label className="block">{es ? "Auto" : "Vehicle"}<select className={field} required value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
          <option value="">{es ? "Seleccionar" : "Select"}</option>{canCreateCustomer && <option value={NEW}>{es ? "+ Auto nuevo" : "+ New vehicle"}</option>}
          {vehicles.map((v) => <option key={v.id} value={v.id}>{[v.marca, v.modelo, v.anio, v.placas].filter(Boolean).join(" · ")}</option>)}
        </select></label>}
        {newVehicle && <div className="grid grid-cols-2 gap-3">
          <label>{es ? "Marca" : "Make"}<input className={field} name="marca" required maxLength={80} /></label>
          <label>{es ? "Modelo" : "Model"}<input className={field} name="modelo" required maxLength={80} /></label>
          <label>{es ? "Año" : "Year"}<input className={field} name="anio" type="number" min={1900} max={maxVehicleYear()} required /></label>
          <label>{es ? "Placas (opcional)" : "Plates (optional)"}<input className={field} name="placas" maxLength={20} /></label>
        </div>}
        {savedVehicle && <p role="status">{es ? "El auto ya quedó guardado. Solo falta elegir otro horario." : "The vehicle is saved. Just choose another time."}</p>}
        <label className="block">{es ? "Servicio de agenda" : "Booking service"}<select className={field} required value={serviceId} onChange={(e) => { setServiceId(e.target.value); void load(e.target.value, day); }}><option value="">{es ? "Seleccionar" : "Select"}</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="block">{es ? "Fecha" : "Date"}<input className={field} type="date" required min={today} value={day} onChange={(e) => { setDay(e.target.value); void load(serviceId, e.target.value); }} /></label>
        {slotError ? <p role="alert" className="text-red-700">{slotError}</p> : day && serviceId && <fieldset><legend>{es ? "Horarios libres" : "Available times"}</legend>
          {slots === null ? <p>{es ? "Consultando…" : "Loading…"}</p> : !slots.length ? <p>{es ? "No hay horarios ese día: está cerrado o lleno." : "No times that day: closed or full."}</p>
            : <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-4">{slots.map((time) => <button key={time} type="button" aria-pressed={slot === time} onClick={() => setSlot(time)} className={`min-h-11 rounded-md border px-2 ${slot === time ? "border-[#245A9F] bg-[#245A9F] font-semibold text-[#fff]" : "border-slate-300"}`}>{new Date(time).toLocaleTimeString(es ? "es-MX" : "en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit" })}</button>)}</div>}
        </fieldset>}
        <label className="block">{es ? "Motivo (opcional)" : "Reason (optional)"}<textarea className={field} name="reason" rows={2} maxLength={1500} /></label>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>{es ? "Cancelar" : "Cancel"}</Button><Button type="submit" disabled={busy}>{busy ? (es ? "Guardando…" : "Saving…") : (es ? "Guardar cita" : "Save appointment")}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
