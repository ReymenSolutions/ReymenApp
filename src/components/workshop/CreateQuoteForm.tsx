"use client";

import { vehicleLabel } from "@/lib/workshop/vehicle-identity";
import { WorkshopPartPicker } from "./WorkshopPartPicker";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useWorkshopAttempt } from "./useWorkshopAttempt";
import { createWorkshopQuote, recoverManualQuote } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";
import { askConfirm } from "@/components/ui/confirm";
import { durationText, mxn } from "@/lib/workshop/format";

type Line = {
  tipo: "REFACCION" | "MANO_DE_OBRA" | "SERVICIO";
  partId: string;
  concepto: string;
  cantidad: string;
  unidad: string;
  precioUnitarioNeto: string;
  costoUnitarioNeto: string;
  detalle?: string;
};
const blankLine = (): Line => ({
  tipo: "SERVICIO",
  partId: "",
  concepto: "",
  cantidad: "1",
  unidad: "serv.",
  precioUnitarioNeto: "",
  costoUnitarioNeto: "",
});

export function CreateQuoteForm({
  back="/portal/workshop?tab=quotes&view=pending", technical, scope, lang,
  vehicles,
  parts,
  services,
  initialVehicleId,
  initialService,
  requestId, requestVersion,
  edit,
}: {
  back?:string;
  technical?:{id:string;lines:Pick<Line,"tipo"|"concepto"|"cantidad"|"unidad">[]};
  scope: string;
  lang: string;
  vehicles: {
    id: string;
    placas: string | null; identificacionAlterna?:string|null;
    vin: string | null;
    kilometrajeActual: number | null;
    marca: string | null;
    modelo: string | null;
    anio: number | null;
    customer: { name: string | null; phone: string };
  }[];
  parts: {
    id: string;
    nombre: string;
    sku: string;
    unidad: string;
    precioVentaNeto: string;
    costoNeto: string;
  }[];
  services: {
    id: string;
    nameEs: string;
    nameEn: string;
    precioVentaNeto: string;
    costoNeto: string;
    duracionMin?: number | null;
  }[];
  initialVehicleId?: string;
  initialService?: string;
  requestId?: string;
  requestVersion?: string;
  edit?: {
    id: string;
    updatedAt: string;
    incluyeIva: boolean;
    items: Line[];
    notas: string;
    tiempoEstimado: string;
  };
}) {
  const [items, setItems] = useState<Line[]>(edit?.items ?? technical?.lines.map(line=>({...blankLine(),...line})) ?? [blankLine()]);
  const [dirty,setDirty]=useState(false);
  const [removed,setRemoved]=useState<{index:number;line:Line}[]>([]);
  useEffect(()=>{
    if (!dirty) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState(initialService?.slice(0, 160) ?? "");
  const [duration, setDuration] = useState(edit?.tiempoEstimado ?? "");
  const [conflict, setConflict] = useState<{id:string; label?:string}>();
  const [busy, setBusy] = useState(false);
  const [incluyeIva, setIncluyeIva] = useState(edit?.incluyeIva ?? true);
  const [selectedVehicleId, setSelectedVehicleId] = useState(
    initialVehicleId ?? "",
  );
  const router = useRouter();
  const manual = !technical && !edit && !requestId;
  const attempt = useWorkshopAttempt(manual ? scope : "", "quote", "", recoverManualQuote);
  const es = lang === "es";
  const field =
    "w-full min-w-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-500";
  const selectedVehicle = vehicles.find(
    (vehicle) => vehicle.id === selectedVehicleId,
  );

  function change(index: number, key: keyof Line, value: string) {
    setItems((current) =>
      current.map((item, i) =>
        i === index ? { ...item, [key]: value } : item,
      ),
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    try {
      const separate = manual && !!conflict && (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name")==="separate";
      const creationKey = manual ? await attempt.begin(separate) : undefined;
      if (separate) setConflict(undefined);
      const payload = {
        scope, creationKey, mechanicDraftId:technical?.id,
        vehicleId: String(data.get("vehicleId") ?? ""),
        requestId, requestVersion,
        incluyeIva,
        servicioTitulo: String(data.get("servicioTitulo") ?? ""),
        tiempoEstimado: String(data.get("tiempoEstimado") ?? ""),
        notas: String(data.get("notas") ?? ""),
        items: items.map((item) => ({
          ...item,
          partId: item.partId || undefined,
          costoUnitarioNeto: item.costoUnitarioNeto || undefined,
        })),
      };
      const saved = edit
        ? await createWorkshopQuote(payload, {
            id: edit.id,
            updatedAt: edit.updatedAt,
          })
        : await createWorkshopQuote(payload);
      if ("conflict" in saved && saved.conflict) { setConflict({id:saved.id,label:saved.label}); return; }
      setDirty(false);
      if (payload.creationKey) attempt.complete(payload.creationKey, {id: saved.id, label: payload.servicioTitulo});
      router.push("/portal/workshop?tab=quotes&view=mine&quoteId=" + saved.id);
      router.refresh();
    } catch (error) {
      toast.error(
        getErrorMessage(error, es ? "No se pudo guardar" : "Could not save"),
      );
    } finally {
      setBusy(false);
    }
  }

  const goBack=<Link href={back} className="text-sm font-semibold text-blue-800 underline" onClick={async e=>{
    if (!busy && !dirty) return;
    e.preventDefault();
    if (!busy && await askConfirm(es?{title:"¿Salir y perder los cambios?",note:"Hay cambios sin guardar.",confirm:"Sí, salir",danger:true}:{title:"Leave and discard changes?",note:"You have unsaved changes.",confirm:"Yes, leave",danger:true})) router.push(back);
  }}>← {es?"Volver a cotizaciones":"Back to quotes"}</Link>;
  if (manual && attempt.checking) return <p role="status">{es?"Consultando el último intento…":"Checking last attempt…"}</p>;
  if (manual && attempt.failed) return <button onClick={attempt.retry}>{es ? "Volver a consultar el borrador" : "Check the draft again"}</button>;
  if (manual && attempt.receipt) return <div className="grid gap-4 break-words rounded-lg border p-4">
    {goBack}
    <p role="status">{es ? "Cotización guardada" : "Saved quote"} · {attempt.receipt.label}</p>
    <a className="underline" href={"/portal/workshop?tab=quotes&view=mine&quoteId=" + attempt.receipt.id}>{es ? "Abrir cotización" : "Open quote"}</a>
    <button className={field} onClick={attempt.another}>{es ? "Crear otra cotización" : "Create another quote"}</button>
  </div>;
  return (
    <form
      onSubmit={submit} onChange={()=>setDirty(true)}
      className="space-y-4 rounded-card border border-slate-200 bg-white p-4 shadow-card"
    >
      {goBack}
      <h2 className="text-xl font-semibold">
        {step} / 3 ·{" "}
        {
          (es
            ? ["Auto que llegó", "Servicio", "Precio"]
            : ["Vehicle received", "Service", "Price"])[step - 1]
        }
      </h2>
      <div>
        <p className="text-xs text-slate-600">
          {es
            ? "Se guarda como borrador sin folio. Captura precios y costos sin IVA."
            : "Saved as a draft without a reference number. Enter prices and costs before tax."}
        </p>
      </div>
      <div hidden={step !== 3}>
        <label className="flex items-center gap-3 rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm font-semibold text-slate-900">
          <input
            type="checkbox"
            checked={incluyeIva}
            onChange={(event) => setIncluyeIva(event.target.checked)}
            className="h-4 w-4 accent-[#245A9F]"
          />
          {es ? "Incluye IVA (16%)" : "Includes VAT (16%)"}
        </label>
        {!incluyeIva && (
          <p
            role="status"
            className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
          >
            {es
              ? "El total va sin IVA. Revisa esta elección antes de enviar la cotización."
              : "The total has no VAT. Review this choice before sending the quote."}
          </p>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label hidden={step !== 1} className="text-sm">
          {es ? "Vehículo" : "Vehicle"}
          <select
            className={field}
            name="vehicleId"
            required
            value={selectedVehicleId}
            onChange={(event) => setSelectedVehicleId(event.target.value)}
          >
            <option value="">{es ? "Seleccionar" : "Select"}</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.marca} {v.modelo} {v.anio} · {vehicleLabel(v,es)} ·{" "}
                {v.customer.name ?? v.customer.phone}
              </option>
            ))}
          </select>
        </label>
        <label hidden={step !== 2} className="text-sm">
          {es ? "Servicio" : "Service"}
          <input
            className={field}
            name="servicioTitulo"
            required={step === 2}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label hidden={step !== 2} className="text-sm">
          {es ? "Tiempo estimado" : "Estimated time"}
          <input
            className={field}
            name="tiempoEstimado"
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            maxLength={100}
          />
        </label>
        <label hidden={step !== 2} className="text-sm sm:col-span-2">
          {es
            ? "Notas para el cliente (aparecen en el PDF)"
            : "Customer notes (shown in the PDF)"}
          <textarea
            className={field}
            name="notas"
            maxLength={2000}
            rows={2}
            defaultValue={edit?.notas ?? initialService}
          />
        </label>
      </div>
      {selectedVehicle && (!selectedVehicle.placas || selectedVehicle.kilometrajeActual === null) &&
        <p role="status">{es ? "Guarda el borrador para completar placas y kilometraje o documentar por qué faltan." : "Save the draft to complete the plates and mileage or document why they are missing."}</p>}
      {step === 2 && (
        <label>
          {es ? "Usar servicio del catálogo" : "Use catalog service"}
          <select
            className={field}
            defaultValue=""
            onChange={(e) => {
              const service = services.find((s) => s.id === e.target.value);
              if (!service) return;
              const name = es ? service.nameEs : service.nameEn;
              setTitle(name);
              if (service.duracionMin) setDuration(durationText(service.duracionMin));
              setItems((lines) => [
                {
                  ...blankLine(),
                  concepto: name,
                  precioUnitarioNeto: service.precioVentaNeto,
                  costoUnitarioNeto: service.costoNeto,
                },
                ...lines.slice(1),
              ]);
            }}
          >
            <option value="">
              {es ? "Seleccionar plantilla" : "Choose template"}
            </option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {es ? s.nameEs : s.nameEn} ·{" "}
                {s.precioVentaNeto !== ""
                  ? mxn(s.precioVentaNeto)
                  : es ? "Precio por definir" : "Price to be set"}
              </option>
            ))}
          </select>
        </label>
      )}
      {step === 3 && (
        <>
          <div className="space-y-3">
            {items.map((item, index) => (
              <div
                key={index}
                className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-4"
              >
                <select
                  aria-label={es ? "Tipo" : "Type"}
                  className={field}
                  value={item.tipo}
                  onChange={(e) => change(index, "tipo", e.target.value)}
                >
                  <option value="SERVICIO">
                    {es ? "Servicio" : "Service"}
                  </option>
                  <option value="MANO_DE_OBRA">
                    {es ? "Mano de obra" : "Labor"}
                  </option>
                  <option value="REFACCION">{es ? "Refacción" : "Part"}</option>
                </select>
                {item.tipo === "SERVICIO" && (
                  <select
                    aria-label={
                      es ? "Servicio del catálogo" : "Catalog service"
                    }
                    className={field}
                    defaultValue=""
                    onChange={(event) => {
                      const service = services.find(
                        (row) => row.id === event.target.value,
                      );
                      if (!service) return;
                      if (service.duracionMin && !duration.trim()) setDuration(durationText(service.duracionMin));
                      setItems((current) =>
                        current.map((line, i) =>
                          i === index
                            ? {
                                ...line,
                                concepto: es ? service.nameEs : service.nameEn,
                                precioUnitarioNeto: service.precioVentaNeto,
                                costoUnitarioNeto: service.costoNeto,
                              }
                            : line,
                        ),
                      );
                    }}
                  >
                    <option value="">
                      {es
                        ? "Elegir concepto o escribirlo"
                        : "Choose or enter a service"}
                    </option>
                    {services.map((service) => (
                      <option key={service.id} value={service.id}>
                        {es ? service.nameEs : service.nameEn}
                      </option>
                    ))}
                  </select>
                )}
                {item.tipo === "REFACCION" && (
                  <WorkshopPartPicker es={es} initial={parts} label={es ? "Refacción de inventario" : "Inventory part"}
                    value={item.partId} fallback={item.concepto} onSelect={part => {
                      setItems((current) =>
                        current.map((line, i) =>
                          i === index
                            ? {
                                ...line,
                                partId: part?.id ?? "",
                                concepto: part?.nombre ?? line.concepto,
                                unidad: part?.unidad ?? line.unidad,
                                precioUnitarioNeto:
                                  part?.precioVentaNeto ??
                                  line.precioUnitarioNeto,
                                costoUnitarioNeto:
                                  part?.costoNeto ?? line.costoUnitarioNeto,
                              }
                            : line,
                        ),
                      );
                    }} />
                )}
                <input
                  aria-label={es ? "Concepto" : "Description"}
                  className={field}
                  placeholder={es ? "Concepto" : "Description"}
                  value={item.concepto}
                  onChange={(e) => change(index, "concepto", e.target.value)}
                  required
                />
                <input
                  aria-label={es ? "Cantidad" : "Quantity"}
                  className={field}
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={item.cantidad}
                  onChange={(e) => change(index, "cantidad", e.target.value)}
                  required
                />
                <input
                  aria-label={es ? "Unidad" : "Unit"}
                  className={field}
                  value={item.unidad}
                  onChange={(e) => change(index, "unidad", e.target.value)}
                  required
                />
                <input
                  aria-label={es ? "Precio unitario neto" : "Net unit price"}
                  className={field}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={es ? "Precio neto" : "Net price"}
                  value={item.precioUnitarioNeto}
                  onChange={(e) =>
                    change(index, "precioUnitarioNeto", e.target.value)
                  }
                  required
                />
                <input
                  aria-label={es ? "Costo unitario neto" : "Net unit cost"}
                  className={field}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={es ? "Costo neto interno" : "Internal net cost"}
                  value={item.costoUnitarioNeto}
                  onChange={(e) =>
                    change(index, "costoUnitarioNeto", e.target.value)
                  }
                />
                {items.length > 1 && (
                  <button
                    type="button"
                    className="text-left text-xs text-blue-800"
                    onClick={() => {
                      setDirty(true);
                      setRemoved(old=>[...old,{index,line:item}]);
                      setItems(current=>current.filter((_,i)=>i!==index));
                    }}
                  >
                    {es ? "Quitar línea" : "Remove line"}
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              onClick={() => {setDirty(true);setItems(current=>[...current,blankLine()]);}}
            >
              {es ? "Agregar línea" : "Add line"}
            </button>
            {removed.length>0 && <button type="button" className="rounded border p-2" onClick={()=>{
              const last=removed[removed.length-1];
              setItems(current=>[...current.slice(0,last.index),last.line,...current.slice(last.index)]);
              setRemoved(current=>current.slice(0,-1));
            }}>{es?"Deshacer última eliminación":"Undo last removal"}</button>}
          </div>
        </>
      )}
      <div className="flex gap-3">
        {step > 1 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setStep(step - 1)}
          >
            {es ? "Atrás" : "Back"}
          </button>
        )}
        <button
          disabled={busy || attempt.checking || vehicles.length === 0}
          className="rounded-md bg-[#245A9F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy
            ? es
              ? "Guardando…"
              : "Saving…"
            : step < 3
              ? es
                ? "Continuar"
                : "Continue"
              : es
                ? "Guardar borrador"
                : "Save draft"}
        </button>
      </div>
        {conflict && <div role="alert" className="w-full break-words rounded-lg border border-amber-500 p-3 text-sm">
          {manual ? <p>{es?"Ya se guardó otra cotización. Conservamos lo que escribiste.":"Another quote was saved. Your entries are still here."} {conflict.label}</p> : <p>{es ? "Ya se guardó otra cotización para este trabajo. Tus cambios siguen aquí y no se guardaron." : "A different quote was saved for this job. Your changes are still here and were not saved."}</p>}
          <a className="underline" target="_blank" rel="noopener" href={"/portal/workshop?tab=quotes&view=mine&quoteId=" + conflict.id}>
            {manual ? (es?"Abrir la guardada":"Open saved quote") : (es ? "Comparar en otra pestaña" : "Compare in a new tab")}
          </a>
          {manual && <button type="submit" name="separate" className={field} disabled={busy}>{es?"Guardar esta como otra":"Save this as another quote"}</button>}
        </div>}
    </form>
  );
}
