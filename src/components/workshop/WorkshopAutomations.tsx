import Link from "next/link";
import { getConnectedChannels } from "@/lib/whatsapp-connection";

/** Lo que el taller ya hace solo, sin instalar nada, y lo que espera a que haya WhatsApp. */
export async function WorkshopAutomations({ organizationId, es }: { organizationId: string; es: boolean }) {
  const whatsapp = (await getConnectedChannels(organizationId)).some((c) => /whatsapp/i.test(c));
  const active = es
    ? [["Cotización enviada sin respuesta", "A los 2 días te deja una tarea para preguntar. Se cierra cuando la autorizan o se cierra."], ["Auto listo para entregar", "Te deja una tarea para avisarle al cliente. Se cierra al entregar."], ["Auto entregado con saldo", "A los 7 días te deja una tarea para cobrar. Se cierra cuando pagan todo."], ["Cita en pie", "Te deja una tarea para recordársela al cliente un día antes. Si la cita se mueve o se cancela, la tarea también."], ["El asistente pasa un chat a una persona", "Te deja una tarea para contestar hoy."]]
    : [["Quote sent, no answer", "After 2 days you get a task to follow up. It closes when the quote is approved or closed."], ["Vehicle ready", "You get a task to tell the customer. It closes on delivery."], ["Delivered with a balance", "After 7 days you get a task to collect. It closes when fully paid."], ["Upcoming appointment", "You get a task to remind the customer the day before. It moves or closes with the appointment."], ["Assistant hands a chat over", "You get a task to answer today."]];
  const waiting = es ? ["Avisos de la cita al cliente", "Recordatorio de mantenimiento"] : ["Appointment notices to the customer", "Maintenance reminder"];
  const row = "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3";
  return <section className="mb-5 rounded-card border border-slate-200 bg-white p-4 shadow-card">
    <h2 className="text-base font-semibold text-slate-900">{es ? "Lo que tu taller ya hace solo" : "What your workshop already does by itself"}</h2>
    <ul className="mt-2 divide-y divide-slate-200">
      {active.map(([title, text]) => <li key={title} className={row}><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900">{title}</p><p className="text-sm text-slate-600">{text}</p></div><span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800">{es ? "Funcionando" : "Working"}</span></li>)}
      {waiting.map((title) => <li key={title} className={row}><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900">{title}</p><p className="text-sm text-slate-600">{es ? "Se manda por WhatsApp y solo a quien dio permiso." : "Sent by WhatsApp, only to people who agreed."}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">{whatsapp ? (es ? "Apagado, pídelo a Reymen" : "Off, ask Reymen") : (es ? "Falta conectar WhatsApp" : "WhatsApp not connected")}</span></li>)}
    </ul>
    <Link href="/portal/tasks" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline">{es ? "Ver mis tareas" : "See my tasks"}</Link>
  </section>;
}
