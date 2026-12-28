"use client";

import {useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {toast} from "sonner";
import {discardMechanicDraft} from "@/actions/workshop";
import {getErrorMessage} from "@/lib/user-error";
import { askConfirm } from "@/components/ui/confirm";

export function MechanicDraftList({es,title,drafts,total,page,pages,pageHref}:{
  es:boolean; title:string; drafts:{id:string;label:string;href?:string}[];
  total:number; page:number; pages:number; pageHref:string;
}) {
  const router=useRouter();
  const [busy,setBusy]=useState(false);
  async function discard(id:string,label:string) {
    if (!(await askConfirm({title:es?"¿Descartar este borrador?":"Discard this draft?",note:(es?"El registro se conserva.":"The record is kept.")+"\n"+label,confirm:es?"Sí, descartar":"Yes, discard",danger:true}))) return;
    setBusy(true);
    try {
      await discardMechanicDraft(id);
      router.refresh();
    } catch (error) {
      toast.error(getErrorMessage(error,es?"No se pudo descartar":"Could not discard"));
    } finally { setBusy(false); }
  }
  if (!total) return null;
  return <section className="space-y-2 rounded border bg-white p-3 text-slate-900">
    <h3 className="font-semibold">{title} ({total})</h3>
    <ul>{drafts.map(d=><li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
      {d.href ? <Link className="min-w-0 break-words p-2 text-blue-800 underline" href={d.href}>{d.label}</Link>
        : <span className="min-w-0 break-words p-2">{d.label}</span>}
      <button type="button" disabled={busy} className="min-h-11 rounded border px-3 text-sm font-semibold text-red-700 disabled:opacity-50"
        onClick={()=>discard(d.id,d.label)}>{es?"Descartar":"Discard"}</button>
    </li>)}</ul>
    {pages>1 && <nav aria-label={es?"Páginas de borradores":"Draft pages"} className="flex flex-wrap justify-between gap-2 text-sm">
      {page>1 && <Link className="text-blue-800 underline" href={pageHref+(page-1)}>{es?"Anterior":"Previous"}</Link>}
      <span>{es?"Página":"Page"} {page} / {pages}</span>
      {page<pages && <Link className="text-blue-800 underline" href={pageHref+(page+1)}>{es?"Siguiente":"Next"}</Link>}
    </nav>}
  </section>;
}
