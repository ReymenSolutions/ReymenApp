import Link from "next/link";
import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/modules";
import { workshopNumbers } from "@/lib/workshop/panel-board";
import { mxn } from "@/lib/workshop/format";

/** «El taller hoy»: los mismos números del Panel, con enlace a donde se atienden. No aparece sin Talleres ni para el mecánico. */
export async function WorkshopToday({ organizationId, role, timezone, es, month = false }: { organizationId: string; role: UserRole; timezone: string; es: boolean; month?: boolean }) {
  if (role === "AGENT" || !(await hasModule(organizationId, "WORKSHOP"))) return null;
  const finances = ["OWNER", "ADMIN", "SUPER_ADMIN"].includes(role);
  const n = await workshopNumbers(prisma, organizationId, timezone, new Date());
  const base = "/portal/workshop?tab=";
  const cash = n.cash.open ? (n.cash.overdue ? (es ? "Falta cerrar la caja de un día anterior" : "An earlier shift is still open") : (es ? "Caja abierta" : "Cash box open")) : (es ? "Caja sin abrir" : "Cash box not opened");
  const cells: { label: string; value: string | number; hint?: string; href: string }[] = [
    { label: es ? "Solicitudes del sitio" : "Website requests", value: n.requests, hint: es ? "Esperan cotización" : "Waiting for a quote", href: base + "quotes&view=pending" },
    { label: es ? "Citas por confirmar" : "Appointments to confirm", value: n.webAppointments, hint: es ? "Pedidas en línea" : "Booked online", href: base + "quotes&view=pending#citas-sitio" },
    { label: es ? "Citas de hoy" : "Today's appointments", value: n.appointmentsToday, href: "/portal/appointments" },
    ...(finances ? [{ label: es ? "Por cotizar" : "To quote", value: n.toQuote, hint: es ? "Sitio, taller y borradores" : "Site, shop and drafts", href: base + "panel&do=cotizar" }] : []),
    { label: es ? "Por autorizar" : "Awaiting approval", value: n.approve, href: finances ? base + "panel&do=autorizar" : base + "quotes&view=mine" },
    { label: es ? "En el taller" : "In the shop", value: n.shop, href: finances ? base + "panel&do=taller" : base + "orders" },
    ...(finances ? [
      { label: es ? "Por cobrar" : "To collect", value: mxn(n.receivable), hint: es ? `${n.receivableOrders} ${n.receivableOrders === 1 ? "orden" : "órdenes"} con saldo` : `${n.receivableOrders} with balance`, href: base + "cash" },
      { label: month ? (es ? "Ingresos del mes" : "Income this month") : (es ? "Ingresos de hoy" : "Income today"), value: mxn(month ? n.incomeMonth : n.incomeToday), hint: cash, href: base + (month ? "cash&p=month" : "cash&p=today") },
    ] : []),
  ];
  return <section aria-labelledby="taller-hoy" className="mb-6">
    <h2 id="taller-hoy" className="mb-3 text-base font-semibold text-slate-900">{es ? "El taller hoy" : "The shop today"}</h2>
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">{cells.map((cell) => <li key={cell.label}>
      <Link href={cell.href} className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-4 transition-colors hover:border-brand-300">
        <span className="text-sm text-slate-600">{cell.label}</span>
        <span className="mt-1 text-xl font-bold tabular-nums text-slate-900 [overflow-wrap:anywhere] sm:text-2xl">{cell.value}</span>
        {cell.hint && <span className="text-sm text-slate-600">{cell.hint}</span>}
      </Link>
    </li>)}</ul>
  </section>;
}
