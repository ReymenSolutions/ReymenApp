"use client";

import { useState } from "react";
import { searchWorkshopParts } from "@/actions/workshop";

export type CatalogPart = {id:string; sku:string; nombre:string; unidad:string; costoNeto:string; precioVentaNeto:string};
type Props = {initial:CatalogPart[]; value:string; label:string; es:boolean; onSelect:(part:CatalogPart | undefined) => void; fallback?:string};

export function WorkshopPartPicker({initial,value,label,es,onSelect,fallback}:Props) {
  const [term,setTerm] = useState("");
  const [result,setResult] = useState<{items:CatalogPart[]; query:string; page:number}>();
  const [selected,setSelected] = useState<CatalogPart>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const items = result?.items ?? initial;
  const page = result?.page ?? 1;
  const rows = items.slice(0,20);
  const pinned = selected?.id === value ? selected : initial.find(p => p.id === value);
  async function load(query:string, page:number) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const items = await searchWorkshopParts(query,page);
      setResult({items,query,page});
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  const field = "min-w-0 w-full rounded-md border border-slate-300 bg-white p-2 text-sm";
  return <div className="min-w-0 space-y-2">
    <div className="flex flex-wrap gap-2">
      <input aria-label={es?"Buscar por código o nombre":"Search by code or name"} placeholder={es?"Código o nombre":"Code or name"}
        className={field} value={term} maxLength={100} onChange={e => setTerm(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void load(term,1); } }}/>
      <button type="button" disabled={busy} className="p-2 underline" onClick={() => load(term,1)}>{es?"Buscar pieza":"Search parts"}</button>
      {page > 1 && <button type="button" disabled={busy} className="p-2 underline" onClick={() => load(result?.query ?? "",page-1)}>{es?"Anterior":"Previous"}</button>}
      {items.length > 20 && <button type="button" disabled={busy} className="p-2 underline" onClick={() => load(result?.query ?? "",page+1)}>{es?"Siguiente":"Next"}</button>}
    </div>
    <p role="status" className="text-xs">{busy ? (es?"Buscando…":"Searching…") : error ? (es?"No se pudo buscar. Reintenta.":"Search failed. Try again.") :
      !rows.length ? (es?"Sin resultados":"No results") : (es?"Página ":"Page ") + page}</p>
    <select required aria-label={label} className={field} value={value} onChange={e => {
      const part = rows.find(p => p.id === e.target.value);
      setSelected(part);
      onSelect(part);
    }}>
      <option value="">{es?"Seleccionar refacción":"Select part"}</option>
      {value && !rows.some(p => p.id === value) && <option value={value}>{pinned ? pinned.sku+" · "+pinned.nombre : fallback ?? value}</option>}
      {rows.map(p => <option key={p.id} value={p.id}>{p.sku} · {p.nombre}</option>)}
    </select>
  </div>;
}
