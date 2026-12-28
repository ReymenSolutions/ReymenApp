import type { SiteStatus as Status } from "@/lib/workshop/bell";

/** Sitio conectado al portal: a dónde llega cada formulario, qué fue lo último que llegó y si algo falló. */
export function SiteStatus({ site, es, timezone }: { site: Status; es: boolean; timezone: string }) {
  const when = (at: Date | null) => at ? at.toLocaleString(es ? "es-MX" : "en-US", { timeZone: timezone, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : es ? "Todavía nada" : "Nothing yet";
  const rows: [string, string, string][] = es
    ? [["Cotizar", "Talleres → Cotizaciones → Por atender, y Contactos", when(site.request)], ["Agendar y tarjeta digital", "Citas, y Por atender hasta que la confirmes", when(site.appointment)], ["Chat", "Mensajes; si deja su WhatsApp, también Contactos y una tarea", when(site.chat)]]
    : [["Get a quote", "Workshop → Quotes → To review, and Contacts", when(site.request)], ["Book and digital card", "Appointments, and To review until confirmed", when(site.appointment)], ["Chat", "Messages; with a phone number, also Contacts and a task", when(site.chat)]];
  return <section id="sitio-web" className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
    <h2 className="font-semibold">{es ? "Sitio web" : "Website"}</h2>
    <p className="mt-1 text-sm text-slate-700">{site.on ? (es ? "Conectado al portal. " : "Connected to the portal. ") : (es ? "Apagado: los formularios no están recibiendo. " : "Off: forms are not receiving. ")}
      {site.url ? <a href={site.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-800 underline">{site.url.replace(/^https?:\/\//, "")}</a> : (es ? "Falta guardar la dirección del sitio en el servidor." : "The site address is not set on the server.")}</p>
    {site.failures > 0 && <p role="alert" className="mt-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">{es ? `${site.failures} ${site.failures === 1 ? "envío no se pudo guardar" : "envíos no se pudieron guardar"} en los últimos 7 días. La persona vio un error y pudo reintentar. Avisa a Reymen.` : `${site.failures} submission(s) could not be saved in the last 7 days. Tell Reymen.`}</p>}
    <dl className="mt-3 divide-y divide-slate-200">{rows.map(([form, goes, last]) => <div key={form} className="grid gap-x-4 py-2 text-sm sm:grid-cols-[12rem_minmax(0,1fr)_auto]"><dt className="font-medium">{form}</dt><dd className="text-slate-700">{goes}</dd><dd className="text-slate-700">{es ? "Último: " : "Last: "}{last}</dd></div>)}</dl>
  </section>;
}
