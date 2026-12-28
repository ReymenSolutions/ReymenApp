import { toggleWorkshopCash } from "@/actions/workshop";
import { mxn } from "@/lib/workshop/format";
import type { CashState } from "@/lib/workshop/panel-board";

/** Estado de la caja e ingresos de hoy: lo mismo que dice el Panel, con el botón para abrirla o cerrarla. */
export function CashBox({ es, cash, timezone }: { es: boolean; cash: CashState & { today: string }; timezone: string }) {
  const since = cash.openedAt ? new Date(cash.openedAt).toLocaleString(es ? "es-MX" : "en-US", { timeZone: timezone, day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) : "";
  return <section className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-slate-200 bg-white p-4 shadow-card">
    <div>
      <h2 className="text-lg font-semibold text-slate-950">{cash.open ? (cash.overdue ? (es ? "Falta cerrar la caja de un día anterior" : "An earlier cash shift is still open") : (es ? "Caja abierta" : "Cash box open")) : (es ? "Caja sin abrir" : "Cash box not opened")}</h2>
      <p className="text-sm text-slate-700">{cash.open ? (es ? `Desde el ${since.replace(/\.$/, "")}. ` : `Since ${since}. `) : ""}{es ? "Hoy entraron " : "Received today: "}<strong className="text-slate-950">{mxn(cash.today)}</strong></p>
      {!cash.open && <p className="text-sm text-slate-700">{es ? "Los pagos se registran aunque la caja esté sin abrir." : "Payments are recorded even if the cash box is not open."}</p>}
    </div>
    <form action={toggleWorkshopCash}>
      <input type="hidden" name="opened" value={cash.openedAt} />
      <button name="action" value={cash.open ? "close" : "open"} className="min-h-11 rounded-md bg-[#245A9F] px-4 text-sm font-semibold text-[#fff] hover:bg-[#1C4A84]">{cash.open ? (es ? "Cerrar caja" : "Close cash box") : (es ? "Abrir caja" : "Open cash box")}</button>
    </form>
  </section>;
}
