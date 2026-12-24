"use client";

import { parseWorkshopMileage } from "@/lib/workshop/mileage";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createWorkshopVehicleFromRequest } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";

export function PrepareWorkshopRequest({ requestId, lang, name, phone, vehicle }: { requestId: string; lang: string; name: string; phone: string | null; vehicle: string }) {
  const [busy, setBusy] = useState(false);
  type Result = Awaited<ReturnType<typeof createWorkshopVehicleFromRequest>>;
  const [review,setReview] = useState<Extract<Result,{review:unknown}>["review"]>();
  const [rawKm,setKm] = useState("");
  const km = parseWorkshopMileage(rawKm);
  const router = useRouter();
  const es = lang === "es";
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const result = await createWorkshopVehicleFromRequest(requestId, String(data.get("vin") ?? ""), data.get("confirmedIdentity") === "on", String(data.get("placas") ?? ""), String(data.get("kilometraje") ?? ""),review?.version);
      if ("review" in result && result.review) {setReview(result.review);return;}
      router.refresh();
    } catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo preparar la solicitud" : "Could not prepare request")); }
    finally { setBusy(false); }
  }
  const field = "w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-500";
  return <form onChange={()=>setReview(undefined)} onSubmit={submit} className="space-y-4 rounded-xl border border-slate-300 bg-white p-5">
    <div><h2 className="font-semibold text-slate-900">{es ? "Preparar cliente y vehículo" : "Prepare customer and vehicle"}</h2><p className="mt-1 text-sm text-slate-700">{name} · {phone || "—"} · {vehicle}</p></div>
    <p className="text-sm text-slate-600">{es ? "Confirma la identidad antes de vincular la solicitud. En el borrador puedes completar placas y kilometraje o documentar su ausencia." : "Confirm identity before linking the request. Complete the plates and mileage in the draft or document why they are unavailable."}</p>
    <div className="grid gap-3 sm:grid-cols-3"><label className="text-sm text-slate-700">VIN {es ? "(opcional)" : "(optional)"}<input className={field} name="vin" maxLength={17} /></label><label className="text-sm text-slate-700">{es ? "Placas (opcional)" : "Plates (optional)"}<input className={field} name="placas" maxLength={12} /></label><label className="text-sm text-slate-700">{es ? "Kilometraje (opcional)" : "Mileage (optional)"}<input className={field} name="kilometraje" inputMode="numeric" value={rawKm} onChange={e=>setKm(e.target.value)} />
      {km === undefined ? <span role="alert">{es?"Usa kilómetros enteros, por ejemplo 12000.":"Enter whole kilometers, for example 12000."}</span> : km !== null && <span>{km} km</span>}</label></div>
    <label className="flex items-start gap-2 text-sm text-slate-800"><input type="checkbox" name="confirmedIdentity" required className="mt-1" />{es ? "Verifiqué la identidad del cliente y que este vehículo le pertenece" : "I verified the customer's identity and that this vehicle belongs to them"}</label>
    {review && <div role="status" className="break-words rounded-md border p-3">
      <strong>{review.name}</strong>
      <p>{es?"Placas":"Plates"} · {review.plates || "—"} → {review.newPlates || review.plates || "—"}</p>
      <p>VIN · {review.vin || "—"} → {review.newVin || review.vin || "—"}</p>
      <p>Km · {review.mileage ?? "—"} → {review.newMileage ?? review.mileage ?? "—"}</p>
    </div>}
    <button disabled={busy || km === undefined} className="rounded-md bg-[#245A9F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1C4A84] disabled:opacity-50">{busy ? (es ? "Guardando…" : "Saving…") : review ? (es?"Confirmar datos y vincular":"Confirm details and link") : (es ? "Continuar a cotización" : "Continue to quote")}</button>
  </form>;
}
