import Form from "next/form";
import Link from "next/link";

type Values = { q?: string; client?: string; vehicle?: string; from?: string; to?: string; p?: string; status?: string };

const STATUSES = [
  ["BORRADOR", "Borrador", "Draft"], ["ENVIADA", "Enviada", "Sent"],
  ["APROBADA", "Aprobada", "Approved"], ["RECHAZADA", "Rechazada", "Rejected"],
  ["VENCIDA", "Vencida", "Expired"], ["CONVERTIDA", "Convertida", "Converted"],
] as const;

export function WorkshopFilters({ lang, tab, view, values, statusFilter = false }: { lang: string; tab: string; view?: string; values: Values; statusFilter?: boolean }) {
  const es = lang === "es";
  const field = "h-9 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-800 placeholder:text-slate-500";
  const label = "flex min-w-0 flex-col gap-1 text-xs font-medium text-slate-500";
  const clear = new URLSearchParams({ tab });
  if (view) clear.set("view", view);
  for (const key of ["p", "from", "to"] as const) if (values[key]) clear.set(key, values[key]);
  const searchPlaceholder = {
    quotes: statusFilter ? (es ? "Folio, servicio, placa o cliente" : "Number, service, plate or customer") : (es ? "Servicio, cliente o teléfono" : "Service, customer or phone"),
    orders: es ? "Folio o falla" : "Number or reported issue",
    vehicles: es ? "Marca, modelo, placa o VIN" : "Make, model, plate or VIN",
    contacts: es ? "Nombre o teléfono" : "Name or phone",
    inventory: es ? "SKU o refacción" : "SKU or part",
    purchases: es ? "Proveedor o folio" : "Supplier or number",
    cash: es ? "Concepto" : "Description",
  }[tab];
  return (
    <Form action="/portal/workshop" scroll={false} className="mb-5 flex flex-wrap items-end gap-2">
      {[...clear].map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <label className={`${label} w-full sm:w-48`}>{es ? "Buscar" : "Search"}
        <input name="q" defaultValue={values.q} className={field} placeholder={searchPlaceholder} />
      </label>
      {tab !== "inventory" && <label className={`${label} flex-1 basis-32 sm:w-48 sm:flex-none`}>{es ? "Cliente" : "Customer"}
        <input name="client" defaultValue={values.client} className={field} placeholder={es ? "Nombre o teléfono" : "Name or phone"} />
      </label>}
      {tab !== "inventory" && <label className={`${label} flex-1 basis-32 sm:w-48 sm:flex-none`}>{es ? "Vehículo" : "Vehicle"}
        <input name="vehicle" defaultValue={values.vehicle} className={field} placeholder={es ? "Marca, modelo o placa" : "Make, model or plate"} />
      </label>}
      {tab === "orders" && <label className={label}>{es ? "Órdenes" : "Orders"}
        <select className={field} name="status" defaultValue={values.status ?? ""}>
          <option value="">{es ? "Todas" : "All"}</option>
          <option value="active">{es ? "Activas" : "Active"}</option>
          <option value="ready">{es ? "Listas para entregar" : "Ready for delivery"}</option>
          {values.status === "handover" && <option value="handover">{es?"Cobrar / entregar":"Collect / deliver"}</option>}
          {values.status === "collect" && <option value="collect">{es ? "Por cobrar" : "Awaiting payment"}</option>}
        </select></label>}
      {tab === "cash" && <label className={label}>{es ? "Movimientos" : "Transactions"}
        <select className={field} name="status" defaultValue={values.status ?? ""}>
          <option value="">{es ? "Todos" : "All"}</option><option value="income">{es ? "Ingresos" : "Income"}</option>
        </select></label>}
      {statusFilter && <label className={`${label} min-w-32`}>{es ? "Estado" : "Status"}
        <select name="status" defaultValue={values.status || ""} className={field}>
          <option value="">{es ? "Todas" : "All"}</option>
          {values.status==="expiring" && <option value="expiring">{es?"Por vencer":"Expiring soon"}</option>}
          <option value="pending">{es ? "Pendientes (borrador o enviada)" : "Pending (draft or sent)"}</option>
          {STATUSES.map(([status, spanish, english]) => <option key={status} value={status}>{es ? spanish : english}</option>)}
        </select>
      </label>}
      <button type="submit" className="h-9 rounded-md bg-[#245A9F] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1C4A84]">{es ? "Filtrar" : "Filter"}</button>
      <Link scroll={false} href={`/portal/workshop?${clear}`} className="px-2 py-2 text-xs font-medium text-slate-600 hover:underline">{es ? "Limpiar" : "Clear"}</Link>
    </Form>
  );
}
