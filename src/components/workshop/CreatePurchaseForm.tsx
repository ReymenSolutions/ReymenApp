"use client";

import { WorkshopPartPicker } from "./WorkshopPartPicker";
import { useState } from "react";
import { mxn } from "@/lib/workshop/format";
import { useWorkshopAttempt, useRefreshSuccess } from "./useWorkshopAttempt";
import { toast } from "sonner";
import { createWorkshopPurchase, previewWorkshopPurchase, recoverPurchase } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";
import { askConfirm } from "@/components/ui/confirm";

type PurchaseLine = { partId: string; cantidad: string; costoUnitarioNeto: string };
const blank = (): PurchaseLine => ({ partId: "", cantidad: "1", costoUnitarioNeto: "" });

export function CreatePurchaseForm({ scope, lang, parts, initiallyPaid = false }: { scope: string; initiallyPaid?: boolean; lang: string; parts: { id: string; sku: string; nombre: string; costoNeto: string; unidad: string; precioVentaNeto: string }[] }) {
  const [lines, setLines] = useState<PurchaseLine[]>([blank()]);
  const [conflict,setConflict] = useState<{id:string;label:string}>();
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState(initiallyPaid);
  const attempt = useWorkshopAttempt(scope, "purchase", "", recoverPurchase);
  const refresh = useRefreshSuccess();
  const es = lang === "es";
  const field = "w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    try {
      const separate = !!conflict && (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name")==="separate";
      const requestKey = await attempt.begin(separate);
      if (separate) setConflict(undefined);
      const payload = {
        scope, requestKey, proveedor: String(data.get("proveedor") ?? ""), folioProveedor: String(data.get("folioProveedor") ?? ""),
        paid, method: paid ? String(data.get("method")) as "EFECTIVO" | "TRANSFERENCIA" | "TARJETA" : undefined,
        lines,
      };
      const amounts = await previewWorkshopPurchase(scope, lines);
      const methods = es ? {EFECTIVO:"Efectivo",TRANSFERENCIA:"Transferencia",TARJETA:"Tarjeta"}
        : {EFECTIVO:"Cash",TRANSFERENCIA:"Bank transfer",TARJETA:"Card"};
      const names = new Map(parts.map(part => [part.id, part]));
      if (!(await askConfirm({
        title: es?"¿Registrar la compra?":"Record the purchase?",
        note: es?"Al guardarla, las piezas se suman al inventario.":"Saving it adds the parts to stock.",
        rows: [
          [es?"Proveedor":"Supplier", [payload.proveedor, payload.folioProveedor].filter(Boolean).join(" · ")],
          ...lines.filter(line => names.has(line.partId)).map((line,i): [string,string] => [(es?"Pieza ":"Part ")+(i+1), Number(line.cantidad)+" "+names.get(line.partId)!.unidad+" · "+names.get(line.partId)!.nombre]),
          [es?"Pago":"Payment", payload.method ? (es?"Egreso de Caja · ":"Cash expense · ")+methods[payload.method] : (es?"Pendiente de pago · sin egreso":"Unpaid · no cash expense")],
          ["Subtotal", mxn(amounts.subtotal)], [es?"IVA":"VAT", mxn(amounts.iva)], ["Total", mxn(amounts.total)],
        ],
        confirm: es?"Sí, registrar compra":"Yes, record purchase",
      }))) return;
      let saved = await createWorkshopPurchase(payload);
      if (saved.warning) {
        if (!(await askConfirm(es ? { title: "¿Registrar otra compra?", note: "Ya hay una compra con este proveedor y folio.", confirm: "Sí, registrar otra", danger: true } : { title: "Record another purchase?", note: "This supplier reference already exists.", confirm: "Yes, record another", danger: true }))) return;
        saved = await createWorkshopPurchase({ ...payload, confirmReference: true });
      }
      if ("conflict" in saved && saved.conflict) {
        setConflict({id:saved.id,label:saved.label});
        return;
      }
      attempt.complete(requestKey, { id: saved.id, label: [payload.proveedor, payload.folioProveedor].filter(Boolean).join(" · ") });
      setLines([blank()]); setPaid(initiallyPaid);
      refresh(es ? "Compra registrada" : "Purchase recorded");
    } catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo registrar" : "Could not record")); }
    finally { setBusy(false); }
  }

  if (attempt.checking) return <p role="status">{es?"Consultando el último intento…":"Checking last attempt…"}</p>;
  if (attempt.failed) return <button onClick={attempt.retry}>{es ? "No se pudo consultar la compra. Reintentar" : "Could not check purchase. Retry"}</button>;
  if (attempt.receipt) return <section className="space-y-3 break-words rounded-lg border p-4">
    <p role="status">{es ? "Compra registrada" : "Purchase recorded"} · {attempt.receipt.label}</p>
    <button className={field} onClick={attempt.another}>{es ? "Registrar otra compra" : "Record another purchase"}</button>
  </section>;
  return <form onSubmit={submit} className="space-y-3 rounded-card border border-slate-200 bg-white p-4 shadow-card"><h2 className="font-semibold">{es ? "Registrar compra" : "Record purchase"}</h2><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">{es ? "Proveedor" : "Supplier"}<input className={field} name="proveedor" required /></label><label className="text-sm">{es ? "Folio del proveedor" : "Supplier reference"}<input className={field} name="folioProveedor" /></label></div>
    {lines.map((line, index) => <div key={index} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-3"><WorkshopPartPicker initial={parts} value={line.partId} label={es ? "Refacción" : "Part"} es={es}
      onSelect={part => setLines(current => current.map((row,i) => i === index ? {...row,partId:part?.id ?? "",costoUnitarioNeto:part?.costoNeto ?? ""} : row))} /><label className="text-sm">{es ? "Cantidad" : "Quantity"}<input aria-label={es ? "Cantidad" : "Quantity"} className={field} type="number" min="0.001" step="0.001" required value={line.cantidad} onChange={(event) => setLines((current) => current.map((row, i) => i === index ? { ...row, cantidad: event.target.value } : row))} /></label><label className="text-sm">{es ? "Costo unitario neto" : "Net unit cost"}<input aria-label={es ? "Costo unitario neto" : "Net unit cost"} className={field} type="number" min="0" step="0.01" required value={line.costoUnitarioNeto} onChange={(event) => setLines((current) => current.map((row, i) => i === index ? { ...row, costoUnitarioNeto: event.target.value } : row))} /></label>{lines.length > 1 && <button type="button" className="text-left text-xs text-blue-800" onClick={() => setLines((current) => current.filter((_, i) => i !== index))}>{es ? "Quitar" : "Remove"}</button>}</div>)}
    <button type="button" className="rounded-md border border-slate-300 px-3 py-2 text-sm" onClick={() => setLines((current) => [...current, blank()])}>{es ? "Agregar línea" : "Add line"}</button>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={paid} onChange={(event) => setPaid(event.target.checked)} />{es ? "Pagada ahora (registrar egreso de caja)" : "Paid now (record cash egress)"}</label>
    {paid && <select className={field} name="method" aria-label={es ? "Método de pago" : "Payment method"}><option value="EFECTIVO">{es ? "Efectivo" : "Cash"}</option><option value="TRANSFERENCIA">{es ? "Transferencia" : "Bank transfer"}</option><option value="TARJETA">{es ? "Tarjeta" : "Card"}</option></select>}
    <div><button disabled={busy || attempt.checking} className="rounded-md bg-[#245A9F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? (es ? "Guardando…" : "Saving…") : (es ? "Guardar compra" : "Save purchase")}</button></div>
    {conflict && <div role="alert" className="grid gap-2 rounded border border-amber-500 p-3 text-sm [overflow-wrap:anywhere]">
      <p>{es?"Ya se guardó otra compra. Conservamos lo que escribiste.":"Another purchase was saved. Your entries are still here."} {conflict.label}</p>
      <a target="_blank" rel="noopener" className="underline" href={"/portal/workshop?tab=purchases&purchaseId="+conflict.id+"#purchase-"+conflict.id}>{es?"Abrir la guardada":"Open saved purchase"}</a>
      <button type="submit" name="separate" className={field} disabled={busy}>{es?"Guardar esta como otra":"Save this as another purchase"}</button>
    </div>}
  </form>;
}
