"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createWorkshopVehicle } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";
import vehicleCatalog from "@/lib/workshop/vehicle-catalog.json";
import { confirmPhoneOwner } from "./confirmPhoneOwner";
import { VehicleCatalogPicker } from "./VehicleCatalogPicker";
import { maxVehicleYear } from "@/lib/workshop/vehicle-year";

const NEW_CUSTOMER = "new";

export function CreateVehicleForm({ lang, customers, initialCustomerId = "" }: { lang: string; customers: { id: string; name: string | null; phone: string }[]; initialCustomerId?: string }) {
  const [savedId,setSavedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [customerId, setCustomerId] = useState(initialCustomerId || (customers.length ? "" : NEW_CUSTOMER));
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const router = useRouter();
  const es = lang === "es";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    try {
      const vehicle = {
        customerId: customerId === NEW_CUSTOMER ? "" : customerId,
        newCustomer: customerId === NEW_CUSTOMER ? { name: String(data.get("customerName") ?? ""), phone: String(data.get("customerPhone") ?? "") } : undefined,
        placas: String(data.get("placas") ?? ""),
        vin: String(data.get("vin") ?? ""),
        marca: String(data.get("marca") ?? ""),
        modelo: String(data.get("modelo") ?? ""),
        anio: String(data.get("anio") ?? ""),
        kilometrajeActual: String(data.get("kilometrajeActual") ?? ""),
      };
      let saved = await createWorkshopVehicle(vehicle);
      if (saved.owner) {
        if (!await confirmPhoneOwner(saved.owner, es)) return;
        saved = await createWorkshopVehicle({ ...vehicle, phoneConfirmed: true });
      }
      toast.success(es ? "Vehículo guardado" : "Vehicle saved");
      setSavedId(saved.id ?? "");
      form.reset();
      setCustomerId("");
      setMake("");
      setModel("");
      router.refresh();
    } catch (error) {
      toast.error(getErrorMessage(error, es ? "No se pudo guardar" : "Could not save"));
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full min-w-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-500";
  const models = Object.entries(vehicleCatalog).find(([name]) => name.toLocaleLowerCase() === make.trim().toLocaleLowerCase())?.[1] ?? [];
  return <form onSubmit={submit} className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
    <h2 className="font-semibold text-slate-900">{es ? "Agregar vehículo" : "Add vehicle"}</h2>
    <p className="mt-1 text-xs text-slate-500">{es ? "Elige al cliente o regístralo aquí mismo con su nombre y teléfono." : "Choose the customer or add them here with their name and phone."}</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="text-sm text-slate-700">{es ? "Cliente" : "Customer"}<select className={field} name="customerId" required value={customerId} onChange={(event) => setCustomerId(event.target.value)}><option value="">{es ? "Seleccionar" : "Select"}</option><option value={NEW_CUSTOMER}>{es ? "+ Cliente nuevo" : "+ New customer"}</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name ?? customer.phone} · {customer.phone}</option>)}</select></label>
      {customerId === NEW_CUSTOMER && <>
        <label className="text-sm text-slate-700">{es ? "Nombre del cliente" : "Customer name"}<input className={field} name="customerName" required minLength={2} maxLength={120} autoComplete="off" /></label>
        <label className="text-sm text-slate-700">{es ? "Teléfono (10 dígitos)" : "Phone (10 digits)"}<input className={field} name="customerPhone" type="tel" inputMode="tel" required minLength={10} maxLength={30} autoComplete="off" /></label>
      </>}
      <label className="text-sm text-slate-700">{es ? "Placas (opcional)" : "Plates (optional)"}<input className={field} name="placas" maxLength={20} /></label>
      <label className="text-sm text-slate-700">VIN {es ? "(opcional)" : "(optional)"}<input className={field} name="vin" maxLength={17} /></label>
      <VehicleCatalogPicker name="marca" label={es ? "Marca" : "Make"} value={make} onChange={(next) => { setMake(next); setModel(""); }} options={Object.keys(vehicleCatalog)} placeholder={es ? "Busca o elige la marca" : "Search or choose a make"} />
      <VehicleCatalogPicker name="modelo" label={es ? "Modelo" : "Model"} value={model} onChange={setModel} options={models} placeholder={es ? "Busca o elige el modelo" : "Search or choose a model"} />
      <label className="text-sm text-slate-700">{es ? "Año" : "Year"}<input className={field} name="anio" type="number" min={1900} max={maxVehicleYear()} required /></label>
      <label className="text-sm text-slate-700">{es ? "Kilometraje actual (opcional)" : "Current mileage (optional)"}<input className={field} name="kilometrajeActual" type="number" min={0} /></label>
    </div>
    {savedId && <Link className="mr-3 inline-block rounded-lg bg-[#245A9F] px-4 py-3 text-[#fff]" href={`/portal/workshop/quotes/new?vehicleId=${savedId}`}>{es?"Cotizar este auto":"Quote this vehicle"}</Link>}
    <button disabled={busy} className="mt-4 rounded-md bg-[#245A9F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? (es ? "Guardando…" : "Saving…") : (es ? "Guardar vehículo" : "Save vehicle")}</button>
  </form>;
}
