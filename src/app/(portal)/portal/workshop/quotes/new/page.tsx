import { isDiscardedDraft, readDraft } from "@/lib/workshop/mechanic-draft";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getWorkshopContext } from "@/lib/workshop/context";
import { prisma } from "@/lib/prisma";
import { CreateQuoteForm } from "@/components/workshop/CreateQuoteForm";
import { CreateVehicleForm } from "@/components/workshop/CreateVehicleForm";
import { PrepareWorkshopRequest } from "@/components/workshop/PrepareWorkshopRequest";

export default async function NewWorkshopQuotePage({ searchParams }: { searchParams: Promise<{ origin?:string; mechanicDraftId?:string; requestId?: string; vehicleId?:string; editId?:string }> }) {
  const ctx = await getWorkshopContext();
  if (!ctx.canManageFinancials) redirect("/portal/workshop?tab=quotes");
  const es = ctx.lang === "es";
  const { requestId, vehicleId, editId, mechanicDraftId, origin } = await searchParams;
  const back=typeof origin==="string" && origin.startsWith("/portal/workshop?tab=quotes&") ? origin
    : "/portal/workshop?tab=quotes&view="+(editId?"mine":"pending");
  const technical=mechanicDraftId && !editId && !requestId
    ? await prisma.workshopMechanicDraft.findFirst({where:{id:mechanicDraftId,organizationId:ctx.organizationId},
      select:{id:true,content:true,quoteId:true}}) : null;
  if (mechanicDraftId && (!technical || isDiscardedDraft(technical.content))) redirect("/portal/workshop?tab=quotes");
  if (technical?.quoteId) redirect("/portal/workshop?tab=quotes&view=mine&quoteId="+technical.quoteId);
  const draft=technical ? readDraft(technical.content) : null;
  const edit = editId ? await prisma.workshopQuote.findFirst({where:{id:editId,organizationId:ctx.organizationId,estado:"BORRADOR",folio:null,cerradaEn:null},include:{items:true}}) : null;
  if(editId && !edit) redirect("/portal/workshop?tab=quotes&view=mine");
  const request = requestId ? await prisma.workshopLeadRequest.findFirst({ where: { id: requestId, organizationId: ctx.organizationId }, select: { id: true, updatedAt:true, vehicleId: true, discardedAt: true, quote: { select: { id: true } }, marca: true, modelo: true, anio: true, servicioFalla: true, lead: { select: { name: true, phone: true } } } }) : null;
  if (requestId && (!request || request.discardedAt || request.quote)) redirect("/portal/workshop?tab=quotes&view=pending");
  const [vehicles, parts, services] = await Promise.all([
    prisma.workshopVehicle.findMany({ where: { organizationId: ctx.organizationId, ...((request?.vehicleId || edit?.vehicleId || vehicleId) ? { id: request?.vehicleId ?? edit?.vehicleId ?? vehicleId } : {}) }, select: { id: true, placas: true, identificacionAlterna:true, vin: true, kilometrajeActual: true, marca: true, modelo: true, anio: true, customer: { select: { name: true, phone: true } } }, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.workshopPart.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, sku: true, nombre: true, unidad: true, precioVentaNeto: true, costoNeto: true }, orderBy: [{ nombre: "asc" },{id:"asc"}], take: 21 }),
    prisma.workshopService.findMany({ where: { organizationId: ctx.organizationId, active: true }, select: { id: true, nameEs: true, nameEn: true, precioVentaNeto: true, costoNeto: true }, orderBy: { nameEs: "asc" } }),
  ]);
  // El auto se puede dar de alta aquí mismo, con cliente conocido o nuevo, sin salir de la cotización.
  const canAddVehicle = !request && !edit && !vehicleId;
  const customers = canAddVehicle ? await prisma.customer.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true, phone: true }, orderBy: { createdAt: "desc" }, take: 200 }) : [];
  return <div className="mx-auto max-w-5xl space-y-5">
    {request && !request.vehicleId && <Link href={back} className="text-sm font-semibold text-blue-800 underline">← {es ? "Volver a cotizaciones" : "Back to quotes"}</Link>}
    <header className="rounded-xl border border-[#04275A] bg-gradient-to-br from-[#031738] via-[#04275A] to-[#063C82] p-5 text-white"><p className="text-xs font-semibold uppercase tracking-widest text-[#FF858C]">{es ? "Workshop · Cotizaciones" : "Workshop · Quotes"}</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-[#FFFFFF] sm:text-4xl">{edit ? (es?"Editar borrador":"Edit draft") : (es ? "Nueva cotización" : "New quote")}</h1></header>
    {draft && <section className="break-words rounded border bg-white p-4">
      <h2>{es?"Confirma el vehículo y asigna precios":"Verify the vehicle and set prices"} · {draft.vehicle}</h2>
      <p>{draft.title}</p>
      <ul>{draft.lines.map((line,i)=><li key={i}>{line.cantidad} {line.unidad} · {line.concepto}</li>)}</ul>
    </section>}
    {request && <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card text-sm text-slate-800"><p className="font-semibold">{es ? "Solicitud del sitio" : "Website request"}: {request.lead.name} · {request.lead.phone || "—"}</p><p className="mt-1">{request.marca} {request.modelo} {request.anio} · {request.servicioFalla}</p></div>}
    {canAddVehicle && <details open={vehicles.length === 0} className="rounded-card border border-slate-200 bg-white p-4 text-sm shadow-card"><summary className="min-h-11 cursor-pointer font-semibold text-blue-800">{es ? "¿El cliente o su auto no aparecen? Agrégalos aquí" : "Customer or vehicle not listed? Add them here"}</summary><div className="mt-3"><CreateVehicleForm lang={ctx.lang} customers={customers} /></div></details>}
    {request && !request.vehicleId ? <PrepareWorkshopRequest requestId={request.id} lang={ctx.lang} name={request.lead.name} phone={request.lead.phone} vehicle={`${request.marca} ${request.modelo} ${request.anio}`} /> : <CreateQuoteForm back={back} technical={draft && technical ? {id:technical.id,lines:draft.lines} : undefined} scope={ctx.attemptScope} key={technical?.id ?? edit?.updatedAt.toISOString()} edit={edit ? {id:edit.id,updatedAt:edit.updatedAt.toISOString(),incluyeIva:edit.incluyeIva,notas:edit.notas??"",tiempoEstimado:edit.tiempoEstimado??"",items:edit.items.map(i=>({tipo:i.tipo,partId:i.partId??"",concepto:i.concepto,cantidad:i.cantidad.toString(),unidad:i.unidad,precioUnitarioNeto:i.precioUnitarioNeto.toFixed(2),costoUnitarioNeto:i.costoUnitarioNeto?.toFixed(2)??"",detalle:i.detalle??""}))} : undefined} lang={ctx.lang} vehicles={vehicles} parts={parts.map((part) => ({ ...part, precioVentaNeto: part.precioVentaNeto.toString(), costoNeto: part.costoNeto.toString() }))} services={services.map((service) => ({ ...service, precioVentaNeto: service.precioVentaNeto?.toFixed(2) ?? "", costoNeto: service.costoNeto?.toFixed(2) ?? "" }))} initialVehicleId={edit?.vehicleId ?? request?.vehicleId ?? vehicles.find(v=>v.id===vehicleId)?.id} initialService={draft?.title ?? edit?.servicioTitulo ?? request?.servicioFalla} requestId={request?.id} requestVersion={request?.updatedAt.toISOString()} />}
  </div>;
}
