"use client";

import {useState} from "react";
import {recoverMechanicDraft,saveMechanicDraft} from "@/actions/workshop";
import type {MechanicContent} from "@/lib/workshop/mechanic-draft";
import {getErrorMessage} from "@/lib/user-error";
import {useRefreshSuccess,useWorkshopAttempt} from "./useWorkshopAttempt";

type Line = MechanicContent["lines"][number];
const blank=():Line=>({tipo:"MANO_DE_OBRA",concepto:"",cantidad:"1",unidad:""});
const field="block w-full min-w-0 rounded border p-2";
const button="min-h-11 rounded border bg-white p-2 font-semibold text-blue-900 disabled:opacity-50";

export function MechanicDraftForm({scope,es}:{scope:string;es:boolean}) {
  const [lines,setLines]=useState([blank()]);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [conflict,setConflict]=useState("");
  const attempt=useWorkshopAttempt(scope,"mechanic","",recoverMechanicDraft);
  const refresh=useRefreshSuccess();
  const change=(index:number,patch:Partial<Line>)=>setLines(items=>items.map((item,i)=>i===index?{...item,...patch}:item));

  async function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data=new FormData(event.currentTarget);
    const separate=!!conflict && (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name")==="separate";
    setBusy(true);
    setError("");
    try {
      const key=await attempt.begin(separate);
      setConflict("");
      const result=await saveMechanicDraft(scope,key,{vehicle:String(data.get("vehicle")),title:String(data.get("title")),lines});
      if (result.conflict) {setConflict(result.label);return;}
      attempt.complete(key,result);
      setLines([blank()]);
      refresh(es?"Borrador enviado a revisión":"Draft submitted for review");
    } catch(err) {
      setError(getErrorMessage(err,es?"Revisa el borrador":"Check draft"));
    } finally {setBusy(false);}
  }

  if (attempt.checking) return <p>{es?"Consultando borrador…":"Checking draft…"}</p>;
  if (attempt.failed) return <button className={button} onClick={attempt.retry}>{es?"Volver a consultar":"Check again"}</button>;
  if (attempt.receipt) return <section className="break-words rounded bg-white p-3">
    <p role="status">{es?"Borrador enviado a revisión":"Draft submitted for review"} · {attempt.receipt.label}</p>
    <button className={button} onClick={attempt.another}>{es?"Otro borrador":"Another draft"}</button>
  </section>;

  return <details className="rounded border bg-white p-3 text-sm text-slate-900">
    <summary className="cursor-pointer font-semibold">{es?"Preparar cotización sin precios":"Prepare unpriced quote"}</summary>
    <form onSubmit={submit}>
      <fieldset disabled={busy} className="mt-3 min-w-0 space-y-3">
        <p>{es?"Describe lo necesario. Administración verificará el vehículo y pondrá los precios.":"Describe what is needed. Office staff will verify the vehicle and set prices."}</p>
        <label className="block">{es?"Placas, VIN u otra identificación del auto":"Plates, VIN or other vehicle ID"}
          <input name="vehicle" required minLength={3} maxLength={160} className={field}/></label>
        <label className="block">{es?"Trabajo solicitado":"Requested work"}
          <input name="title" required minLength={2} maxLength={160} className={field}/></label>
        {lines.map((line,i)=><fieldset key={i} className="min-w-0 space-y-2 rounded border p-3">
          <legend>{es?"Concepto":"Item"} {i+1}</legend>
          <select className={field} aria-label={es?"Tipo":"Type"} value={line.tipo} onChange={e=>change(i,{tipo:e.target.value as Line["tipo"]})}>
            <option value="MANO_DE_OBRA">{es?"Mano de obra":"Labor"}</option>
            <option value="REFACCION">{es?"Refacción":"Part"}</option>
            <option value="SERVICIO">{es?"Servicio":"Service"}</option>
          </select>
          <label className="block">{es?"Descripción":"Description"}<input required minLength={2} maxLength={160} className={field} value={line.concepto} onChange={e=>change(i,{concepto:e.target.value})}/></label>
          <label className="block">{es?"Cantidad":"Quantity"}<input type="number" required min="0.001" step="0.001" className={field} value={line.cantidad} onChange={e=>change(i,{cantidad:e.target.value})}/></label>
          <label className="block">{es?"Unidad":"Unit"}<input required maxLength={24} className={field} value={line.unidad} onChange={e=>change(i,{unidad:e.target.value})}/></label>
          {lines.length>1 && <button type="button" className={button} onClick={()=>setLines(lines.filter((_,index)=>index!==i))}>{es?"Quitar":"Remove"}</button>}
        </fieldset>)}
        <div className="flex flex-wrap gap-2">
          <button className={button} type="button" disabled={lines.length>=100} onClick={()=>setLines([...lines,blank()])}>{es?"Agregar concepto":"Add item"}</button>
          <button className={button}>{es?"Enviar a revisión interna":"Submit for internal review"}</button>
        </div>
        {conflict && <div role="alert" className="break-words">
          <p>{es?"Ya hay otro borrador guardado":"Another draft was saved"} · {conflict}</p>
          <button className={button} name="separate">{es?"Guardar este como otro":"Save this as another draft"}</button>
        </div>}
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </form>
  </details>;
}
