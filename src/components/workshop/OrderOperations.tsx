"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { advanceWorkshopOrder, authorizeWorkshopCredit, deliverWorkshopOrder, recordWorkshopOrderPayment, saveWorkshopReception, setWorkshopInvoiceRequested } from "@/actions/workshop";
import { PaymentReceipt, usePaymentReceipt } from "./PaymentReceipt";
import { useRefreshSuccess } from "./useWorkshopAttempt";
import { mergeReception, receptionChanges, type Decisions } from "@/lib/workshop/reception";
import { getErrorMessage } from "@/lib/user-error";
import { mxn } from "@/lib/workshop/format";
import { compressImage } from "@/components/resale/compress-image";
import { PHOTO_HINT, PHOTO_SEND_LIMIT, looksHeic, photoErrorCode, photoErrorText, type PhotoErrorCode } from "@/lib/workshop/photo-errors";
import { askConfirm } from "@/components/ui/confirm";

type Phase = "RECEPCION" | "PROCESO" | "ENTREGA";

export function OrderOperations({ folio, creditTerms, reason, version, scope, quoteId, canCollectDelivered = false, id, estado, kilometrajeIngreso, nivelCombustible, fallaReportada, diagnostico, checklist, saldo, facturaSolicitada, canManageFinancials, lang }: { folio: string; creditTerms?:string|null; version: string; scope: string; quoteId: string; canCollectDelivered?:boolean; id: string; estado: string; kilometrajeIngreso: number | null; reason?:string|null; nivelCombustible: string | null; fallaReportada: string | null; diagnostico: string | null; checklist: { sinDanos?:string; danosPrevios?: string; testigos?: string; pertenencias?: string }; saldo?: string; facturaSolicitada?: boolean; canManageFinancials: boolean; lang: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const attempt = usePaymentReceipt(canManageFinancials ? scope : "", quoteId);
  const refresh = useRefreshSuccess();
  const [payment, setPayment] = useState("");
  const [method, setMethod] = useState<"EFECTIVO" | "TRANSFERENCIA" | "TARJETA">("EFECTIVO");
  const [creditReason,setCreditReason] = useState("");
  const [creditNote, setCreditNote] = useState("");
  const [deliveryKm, setDeliveryKm] = useState("");
  const [parts,setParts] = useState<"NONE"|"RETURNED"|"KEPT"|"">("");
  const [same,setSame] = useState(false);
  const [noReading,setNoReading] = useState(false);
  const [exitReason,setExitReason] = useState("");
  const mileage = noReading ? null : same ? kilometrajeIngreso : deliveryKm ? Number(deliveryKm) : null;
  const es = lang === "es";
  const partsLabel = { NONE:es?"No se sustituyeron piezas":"No parts replaced", RETURNED:es?"Piezas entregadas":"Parts returned", KEPT:es?"Piezas no entregadas":"Parts not returned" };
  const button = "rounded-md bg-[#245A9F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1C4A84] disabled:opacity-50";
  const field = "w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";
  const steps: Record<string, [string, string, string, string]> = {
    RECEPCION: ["1 · Recibir vehículo", "1 · Receive vehicle", "Anota la falla, revisa el vehículo y sube una foto de recepción.", "Record the issue, inspect the vehicle, and upload an arrival photo."],
    DIAGNOSTICO: ["2 · Diagnosticar", "2 · Diagnose", "Escribe qué encontraste antes de iniciar la reparación.", "Record what you found before starting the repair."],
    EN_REPARACION: ["3 · Reparar", "3 · Repair", "Sube fotos del trabajo. Al terminar, marca la orden lista para entregar.", "Upload work photos. When finished, mark the order ready for delivery."],
    LISTA_PARA_ENTREGA: ["4 · Entregar", "4 · Deliver", "Sube una foto final, confirma el kilometraje y entrega el vehículo.", "Upload a final photo, confirm the mileage, and hand over the vehicle."],
    ENTREGADA: ["Entregada", "Delivered", "Esta orden ya está cerrada.", "This order is closed."],
    CANCELADA: ["Cancelada", "Canceled", "Esta orden está cancelada.", "This order is canceled."],
  };
  const step = steps[estado] ?? [estado, estado, "", ""];

  async function run(operation: () => Promise<unknown>, message: string) {
    setBusy(true);
    try { await operation(); refresh(message); }
    catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo completar" : "Could not complete")); }
    finally { setBusy(false); }
  }

  async function upload(phase: Phase, input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true); setPhotoError("");
    const fail = (code: PhotoErrorCode) => new Error(photoErrorText(code, es));
    try {
      if (!file.size) throw fail("empty");
      // Se reduce en el propio celular: una foto de cámara pesa varios MB y el proxy corta en 1 MB.
      const photo = await compressImage(file);
      if (photo === file && looksHeic(file)) throw fail("heic");
      if (photo.size > PHOTO_SEND_LIMIT) throw fail("too_large");
      const data = new FormData(); data.set("phase", phase); data.set("file", photo);
      const response = await fetch(`/api/workshop/orders/${id}/photos`, { method: "POST", body: data })
        .catch(() => { throw new Error(es ? "Se cortó la conexión. Revisa tu internet y vuelve a subir la foto." : "The connection dropped. Check your internet and upload the photo again."); });
      if (response.redirected || !response.ok) throw fail(await photoErrorCode(response));
      toast.success(es ? "Foto guardada" : "Photo saved"); router.refresh();
    } catch (error) {
      const message = getErrorMessage(error, photoErrorText("server", es));
      setPhotoError(message); toast.error(message);
    } finally {
      input.value = ""; // Permite volver a elegir el mismo archivo.
      setBusy(false);
    }
  }

  const fields = { kilometrajeIngreso: String(kilometrajeIngreso ?? ""), unreadable:kilometrajeIngreso === null ? "yes" : "",
    noDamage:checklist.sinDanos ?? "", reason:reason ?? "", nivelCombustible: nivelCombustible ?? "",
    fallaReportada: fallaReportada ?? "", diagnostico: diagnostico ?? "", danosPrevios: checklist.danosPrevios ?? "",
    testigos: checklist.testigos ?? "", pertenencias: checklist.pertenencias ?? "" };
  type Fields = typeof fields;
  const [draft, setDraft] = useState<{version:string; base:Fields; values:Fields}>();
  const [conflict, setConflict] = useState<{version:string; fields:Fields}>();
  const values = draft?.values ?? fields;
  const [choices,setChoices]=useState<Decisions>({});
  const changes=conflict?receptionChanges(draft?.base ?? fields,values,conflict.fields):[];
  const describe=(group:string[],source:Fields)=>group.map(key=>{
    if (key==="noDamage") return source.noDamage ? (es?"Sin daños":"No damage") : "";
    if (key==="unreadable") return source.unreadable ? (es?"No legible":"Unreadable") : "";
    if (key==="danosPrevios" && source.noDamage || key==="kilometrajeIngreso" && source.unreadable || key==="reason" && !source.unreadable) return "";
    return source[key as keyof Fields];
  }).filter(Boolean).join(" · ") || "—";
  const editable = ["RECEPCION", "DIAGNOSTICO"].includes(estado);
  function flag(key:"unreadable"|"noDamage") {
    return {checked:!!values[key],disabled:busy || !!conflict || !editable,onChange:(e:React.ChangeEvent<HTMLInputElement>)=>setDraft({
      version:draft?.version ?? version,base:draft?.base ?? fields,values:{...values,[key]:e.target.checked ? "yes" : ""},
    })};
  }
  function bind(key: keyof Fields) {
    return { name:key, value:values[key], disabled: busy || !!conflict || !editable,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft({
        version: draft?.version ?? version, base: draft?.base ?? fields, values: {...values,[key]:e.target.value},
      }) };
  }
  async function saveReception(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || conflict || !editable) return;
    setBusy(true);
    try {
      const result = await saveWorkshopReception(id, { ...values, version: draft?.version ?? version, noDamage:!!values.noDamage, unreadable:!!values.unreadable,kilometrajeIngreso:values.unreadable || !values.kilometrajeIngreso ? null : Number(values.kilometrajeIngreso) });
      if (result.conflict) { setChoices({}); setConflict(result); return; }
      setConflict(undefined);
      setDraft(undefined);
      refresh(es ? "Recepción guardada" : "Reception saved");
    } catch (error) {
      toast.error(getErrorMessage(error, es ? "No se pudo guardar" : "Could not save"));
    } finally { setBusy(false); }
  }

  return <div className="space-y-4 border-t border-slate-100 pt-4">
    <div className="rounded-lg bg-slate-50 p-3"><p className="font-semibold text-slate-900">{es ? step[0] : step[1]}</p><p className="mt-1 text-xs text-slate-600">{es ? step[2] : step[3]}</p></div>
    {canManageFinancials && <a href={`/api/workshop/orders/${id}/pdf`} className="inline-block rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold">{es ? "Descargar orden PDF" : "Download work order PDF"}</a>}
    {(editable || draft) && <form onSubmit={saveReception} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
      <label><input type="checkbox" {...flag("unreadable")}/> {es?"Odómetro no legible":"Unreadable odometer"}</label>
      {values.unreadable ? <label>{es?"Motivo de lectura imposible":"Reason mileage cannot be read"}<input className={field} {...bind("reason")} required minLength={3}/></label> :
      <label className="text-xs font-medium">{es ? "Kilometraje de ingreso" : "Arrival mileage"}<input className={`${field} mt-1`} type="number" {...bind("kilometrajeIngreso")} min="0" max="10000000" required /></label>}
      <label className="text-xs font-medium">{es ? "Nivel de combustible" : "Fuel level"}<input className={`${field} mt-1`} {...bind("nivelCombustible")} required /></label>
      <label className="text-xs font-medium sm:col-span-2">{es ? "¿Qué falla reporta el cliente?" : "What issue did the customer report?"}<input className={`${field} mt-1`} {...bind("fallaReportada")} /></label>
      <label className="text-xs font-medium sm:col-span-2">{es ? "¿Qué encontraste al revisar?" : "What did you find?"}<input className={`${field} mt-1`} {...bind("diagnostico")} /></label>
      <details className="sm:col-span-2"><summary className="cursor-pointer text-xs font-semibold text-blue-800">{es ? "Checklist del vehículo: daños, testigos y pertenencias" : "Vehicle checklist: damage, warning lights and belongings"}</summary><div className="mt-2 grid gap-2 sm:grid-cols-3">
        <label><input type="checkbox" {...flag("noDamage")}/> {es?"Sin daños visibles":"No visible damage"}</label>
        {!values.noDamage && <label className="text-xs">{es ? "Daños previos" : "Prior damage"}<input className={`${field} mt-1`} {...bind("danosPrevios")} /></label>}
        <label className="text-xs">{es ? "Testigos encendidos" : "Warning lights"}<input className={`${field} mt-1`} {...bind("testigos")} /></label>
        <label className="text-xs">{es ? "Objetos de valor (indica si no hay)" : "Valuables (state if none)"}<input className={`${field} mt-1`} {...bind("pertenencias")} /></label>
      </div></details>
      {!editable && <p role="alert">{es ? "La orden avanzó. Conservamos tu captura para que puedas copiarla." : "The order advanced. Your entries are still here to copy."}</p>}
      {conflict && <div role="alert" className="min-w-0 break-words rounded-lg border border-amber-500 p-3 text-sm sm:col-span-2">
        <p>{es ? "La recepción cambió. Compara lo guardado con tus datos." : "Reception changed. Compare the saved details with your entries."}</p>
        {changes.map(({id:key,group,both})=><fieldset key={key} className="my-3 min-w-0">
          <legend className="font-medium">{({noDamage:es?"Daños":"Damage",kilometrajeIngreso:"Km",nivelCombustible:es?"Combustible":"Fuel",
            fallaReportada:es?"Falla":"Issue",diagnostico:es?"Diagnóstico":"Diagnosis",testigos:es?"Testigos":"Warnings",
            pertenencias:es?"Pertenencias":"Belongings"} as Record<string,string>)[key]}</legend>
          {both ? <>
            <p>{es?"Ambos lo cambiaron. Elige qué conservar.":"Both edited this. Choose what to keep."}</p>
            {(["mine","saved"] as const).map(option=><label key={option} className="block py-2">
              <input type="radio" name={"choice-"+key} checked={choices[key]===option}
                onChange={()=>setChoices(prev=>({...prev,[key]:option}))}/>
              {option==="mine" ? (es?" Mis datos · ":" My entry · ")+(describe(group,values)) :
                (es?" Datos guardados · ":" Saved entry · ")+describe(group,conflict.fields)}
            </label>)}
          </> : <p>{es?"Cambió la otra persona. Se usará · ":"Someone else updated this. Using · "}{describe(group,conflict.fields)}</p>}
        </fieldset>)}
        <button type="button" className={button} disabled={changes.some(c=>c.both && !choices[c.id])} onClick={() => {
          setDraft({version:conflict.version,base:conflict.fields,values:mergeReception(draft?.base ?? fields,values,conflict.fields,choices)});
          setConflict(undefined);
        }}>{es ? "Traer lo guardado y conservar mis cambios para revisar" : "Load saved details and keep my changes for review"}</button>
      </div>}
      <button disabled={busy || !!conflict || !editable} className={`${button} sm:col-span-2`}>{es ? "Guardar datos del vehículo" : "Save vehicle details"}</button>
    </form>}
    {["RECEPCION", "EN_REPARACION", "LISTA_PARA_ENTREGA"].includes(estado) && <label className="block text-xs text-slate-600">{es ? "Subir foto" : "Upload photo"} · {estado === "LISTA_PARA_ENTREGA" ? (es ? "entrega" : "delivery") : estado === "EN_REPARACION" ? (es ? "proceso" : "work") : (es ? "recepción" : "reception")}<input className="mt-1 block w-full text-xs" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" disabled={busy} onChange={(event) => upload(estado === "LISTA_PARA_ENTREGA" ? "ENTREGA" : estado === "EN_REPARACION" ? "PROCESO" : "RECEPCION", event.currentTarget)} /><span className="mt-1 block">{PHOTO_HINT[es ? "es" : "en"]}</span></label>}
    {photoError && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">{photoError}</p>}
    {editable && (draft || conflict) && <p role="status" className="text-sm font-semibold">
      {es ? "Guarda los cambios de recepción y diagnóstico antes de avanzar." : "Save reception and diagnosis changes before continuing."}
    </p>}
    {estado === "RECEPCION" && <button className={button} disabled={busy || !!draft || !!conflict} onClick={() => run(() => advanceWorkshopOrder(id, "DIAGNOSTICO", version), es ? "Orden en diagnóstico" : "Order in diagnosis")}>{es ? "Pasar a diagnóstico" : "Move to diagnosis"}</button>}
    {estado === "DIAGNOSTICO" && <button className={button} disabled={busy || !!draft || !!conflict} onClick={() => run(() => advanceWorkshopOrder(id, "EN_REPARACION", version), es ? "Trabajo iniciado" : "Work started")}>{es ? "Iniciar reparación" : "Start repair"}</button>}
    {estado === "EN_REPARACION" && <button className={button} disabled={busy} onClick={() => run(() => advanceWorkshopOrder(id, "LISTA_PARA_ENTREGA"), es ? "Lista para entregar" : "Ready for delivery")}>{es ? "Lista para entregar" : "Ready for delivery"}</button>}
    {canManageFinancials && saldo !== undefined && <div className="text-xs font-semibold text-slate-700">{es ? "Saldo pendiente" : "Outstanding balance"}: {mxn(saldo)}</div>}
    {canManageFinancials && facturaSolicitada !== undefined && <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={facturaSolicitada} disabled={busy || ["ENTREGADA", "CANCELADA"].includes(estado)} onChange={(event) => run(() => setWorkshopInvoiceRequested(id, event.target.checked), es ? "Solicitud de factura actualizada" : "Invoice request updated")} />{es ? "El cliente solicitó factura (se emite fuera de Reymen)" : "Customer requested an invoice (issued outside Reymen)"}</label>}
    {canManageFinancials && saldo !== undefined && <PaymentReceipt attempt={attempt} es={es} balance={saldo}/>}
    {!attempt.receipt && !attempt.failed && !attempt.checking && canManageFinancials && saldo !== undefined && Number(saldo) > 0 && estado !== "CANCELADA" && (estado !== "ENTREGADA" || canCollectDelivered) && <div id={`payment-${id}`} className="flex flex-wrap items-center gap-2"><p className="w-full text-sm font-semibold">{es ? "Registrar un pago" : "Record a payment"}</p><input placeholder={es ? "Monto" : "Amount"} aria-label={es ? "Monto del pago" : "Payment amount"} className={`${field} max-w-40`} type="number" min="0.01" step="0.01" max={saldo} value={payment} onChange={(event) => setPayment(event.target.value)} /><select aria-label={es ? "Método de pago" : "Payment method"} className={field} value={method} onChange={(event) => setMethod(event.target.value as typeof method)}><option value="EFECTIVO">{es ? "Efectivo" : "Cash"}</option><option value="TRANSFERENCIA">{es ? "Transferencia" : "Bank transfer"}</option><option value="TARJETA">{es ? "Tarjeta" : "Card"}</option></select><button className={button} disabled={busy || !(Number(payment) > 0)} onClick={async () => {
      const methodName = (es ? {EFECTIVO:"Efectivo",TARJETA:"Tarjeta",TRANSFERENCIA:"Transferencia"} : {EFECTIVO:"Cash",TARJETA:"Card",TRANSFERENCIA:"Transfer"})[method];
      const remaining = (Number(saldo)-Number(payment)).toFixed(2);
      if (!(await askConfirm({ title: es?"¿Registrar pago?":"Record payment?", rows: [
        [es?"Orden":"Order", folio], [es?"Método":"Method", methodName], [es?"Saldo actual":"Current balance", mxn(saldo)],
        [es?"Pago":"Payment", mxn(payment)], [es?"Saldo que queda":"Remaining balance", mxn(remaining)],
      ], confirm: es?"Sí, registrar":"Yes, record" }))) return;
      void run(async () => {const requestKey = await attempt.begin();
      const saved = await recordWorkshopOrderPayment(id, { scope, requestKey, monto: payment, metodo: method, expectedBalance: saldo });
      attempt.complete(requestKey, { id: saved.id, label: mxn(payment) });
      setPayment("");}, es ? "Pago registrado" : "Payment recorded");}}>{["RECEPCION","DIAGNOSTICO","ESPERA_AUTORIZACION"].includes(estado) ? (es ? "Registrar anticipo" : "Record deposit") : (es ? "Registrar pago" : "Record payment")}</button></div>}
    {estado === "LISTA_PARA_ENTREGA" && <div className="space-y-2">
      {canManageFinancials && saldo !== undefined && Number(saldo) > 0 && <div className="grid gap-2">
        {canCollectDelivered && <>
          <p className="break-words">{es?"Crédito autorizado":"Approved terms"} · {creditTerms}</p>
          <label>{es?"Motivo de corrección":"Reason for correction"}<input className={field} value={creditReason} onChange={e=>setCreditReason(e.target.value)}/></label>
        </>}
        <label>{es?"Condiciones del crédito":"Credit terms"}<input className={field} value={creditNote} onChange={e=>setCreditNote(e.target.value)}/></label>
        <button className={button} disabled={busy || creditNote.trim().length < 10 || (canCollectDelivered && creditReason.trim().length<10)} onClick={async ()=>{
          if (!(await askConfirm({title:es?"¿Confirmar crédito?":"Confirm credit?",note:[creditNote,creditReason].filter(Boolean).join("\n"),rows:[[es?"Orden":"Order",folio],[es?"Saldo a crédito":"Balance on credit",mxn(saldo)]],confirm:es?"Sí, confirmar":"Yes, confirm"}))) return;
          void run(async ()=>{await authorizeWorkshopCredit(id,creditNote,version,creditReason);setCreditNote("");setCreditReason("");},es?"Crédito registrado":"Credit recorded");
        }}>{canCollectDelivered ? (es?"Corregir crédito":"Correct credit") : (es?"Autorizar crédito":"Authorize credit")}</button>
      </div>}
      <div className="grid min-w-0 gap-2">
        <label><input type="checkbox" checked={noReading} onChange={e=>{setNoReading(e.target.checked);setSame(false);}}/> {es?"Odómetro no legible al entregar":"Unreadable odometer at delivery"}</label>
        {noReading ? <label>{es?"Motivo":"Reason"}<input className={field} value={exitReason} onChange={e=>setExitReason(e.target.value)}/></label> : <>
          {kilometrajeIngreso !== null && <label><input type="checkbox" checked={same} onChange={e=>setSame(e.target.checked)}/> {es?"Sin cambio desde el ingreso":"Unchanged since arrival"} · {kilometrajeIngreso} km</label>}
          {!same && <label>{es?"Kilometraje de entrega":"Delivery mileage"}<input className={field} type="number" min={kilometrajeIngreso ?? 0} value={deliveryKm} onChange={e=>setDeliveryKm(e.target.value)}/></label>}
        </>}
        {(["NONE","RETURNED","KEPT"] as const).map(option=><label key={option}>
          <input type="radio" name={"parts-"+id} checked={parts===option} onChange={()=>setParts(option)}/> {partsLabel[option]}
        </label>)}
        {!same && !noReading && mileage !== null && mileage===kilometrajeIngreso && <p>{es?"Confirma que no cambió el kilometraje.":"Confirm that mileage is unchanged."}</p>}
        <button className={button} disabled={busy || !parts || (noReading ? exitReason.trim().length<3 : mileage===null || (!same && mileage===kilometrajeIngreso))} onClick={async ()=>{
          if (!parts) return;
          const credit = saldo === undefined ? (es?"Caja comprobará el saldo.":"The register will check the balance.") :
            mxn(saldo)+(creditTerms ? " · "+creditTerms : "");
          if(!(await askConfirm({title:es?"¿Cerrar y entregar?":"Close and deliver?",rows:[[es?"Orden":"Order",folio],[es?"Piezas":"Parts",partsLabel[parts]],[es?"Odómetro":"Odometer",noReading ? exitReason : mileage+" km"],[es?"Saldo":"Balance",credit]],confirm:es?"Sí, entregar":"Yes, deliver"}))) return;
          void run(()=>deliverWorkshopOrder(id,{version,confirmed:true,parts,unchanged:same,mileage,unreadable:noReading,reason:exitReason}),
            es?"Orden entregada":"Order delivered");
        }}>{es?"Marcar entregada":"Mark delivered"}</button>
      </div>
    </div>}
  </div>;
}
