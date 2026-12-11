import Link from "next/link";
import {
  BookOpen, Camera, CircleAlert, CircleCheck, CircleDollarSign, Clock, LayoutGrid, MessageCircle, PackagePlus, Settings, ShieldCheck, Sparkles, Store, Tag, TrendingUp, Wrench,
} from "lucide-react";
import type { Lang } from "@/lib/resale/labels";
import { card } from "./ui";

type Step = { es: string; en: string };
type Section = { id: string; Icon: React.ElementType; title: Step; intro?: Step; warn?: boolean; steps: Step[]; tip?: Step; href?: { to: string; es: string; en: string } };

/**
 * Guía «Cómo usar» del módulo completo, en palabras simples, para una usuaria sin experiencia en sistemas.
 * Describe solo lo que existe hoy; lo que todavía no está conectado se dice como tal.
 */
const SECTIONS: Section[] = [
  {
    id: "empezar", Icon: Settings,
    title: { es: "1. Antes de empezar (una sola vez)", en: "1. Before you start (once)" },
    steps: [
      { es: "Toca «Ajustes» en Inicio.", en: "Tap “Settings” on Home." },
      { es: "Escribe tu ganancia mínima general: lo menos que quieres ganar por pieza. Con eso Reymen calcula tu precio piso (lo menos que aceptas). Solo tú lo ves.", en: "Enter your general minimum profit: the least you want to make per item. Reymen uses it for your floor price (the lowest you'll accept). Only you see it." },
      { es: "Si alguna pieza deja menos (o más), ponle su propia ganancia mínima al agregarla o en «Corregir datos».", en: "If an item makes less (or more), give it its own minimum when adding it or in “Edit details”." },
      { es: "Elige cuántas horas le guardas una pieza a quien la aparta (por ejemplo, 24 = un día). Si no pasa por ella, vuelve a estar disponible sola.", en: "Choose how many hours you hold an item for whoever reserves it (e.g. 24 = one day). If they don't pick it up, it becomes available again." },
    ],
    href: { to: "/portal/reventa?v=ajustes", es: "Ir a Ajustes", en: "Go to Settings" },
  },
  {
    id: "agregar", Icon: Camera,
    title: { es: "2. Agregar un producto", en: "2. Add a product" },
    steps: [
      { es: "Toca el botón azul «Agregar» de abajo.", en: "Tap the blue “Add” button at the bottom." },
      { es: "Toma la foto del producto (o «Sin foto por ahora»).", en: "Take the product photo (or “No photo for now”)." },
      { es: "Escribe qué es, como lo buscaría un cliente (ej. «Bolsa Coach Nolita 19»), la marca, color o talla, y elige el estado. Toca «Sí, es eso».", en: "Write what it is as a buyer would search it, the brand, color or size, and pick the condition. Tap “Yes, that's it”." },
      { es: "Escribe cuánto te costó y cuántas tienes. Si esta pieza debe dejar otra ganancia mínima, escríbela; si no, déjalo vacío. Toca «Guardar y ver precio».", en: "Enter what it cost you and how many you have. If this item needs a different minimum profit, enter it; otherwise leave it empty. Tap “Save and see price”." },
    ],
    tip: { es: "El costo nunca aparece en publicaciones ni en respuestas a clientes.", en: "The cost never appears in listings or customer replies." },
  },
  {
    id: "precio", Icon: Tag,
    title: { es: "3. Ponerle precio", en: "3. Set the price" },
    steps: [
      { es: "Busca en internet cuánto cuesta nueva (tienda oficial o departamental) y, si puedes, en cuánto se ha vendido en Marketplace.", en: "Look up the new price online (official store or retailer) and, if you can, what it sold for on Marketplace." },
      { es: "Elige de dónde sacaste el precio, escríbelo y toca «Calcular precio». Puedes agregar varias fuentes.", en: "Choose where you got the price, enter it and tap “Calculate price”. You can add several sources." },
      { es: "Reymen te dice en cuánto publicarla, cuánto ganas y lo menos que debes aceptar.", en: "Reymen tells you the listing price, your profit and the lowest you should accept." },
      { es: "Si te gusta, toca «Usar este precio». Si no, «Cambiar precio» y escribe el tuyo.", en: "If you like it, tap “Use this price”. Otherwise, “Change price” and enter yours." },
    ],
    tip: { es: "Verde = precio revisado con buenas fuentes. Amarillo = por confirmar (tú decides). Si sale «No encontré un precio seguro», pon tu precio y confírmalo. Si un precio rompe una regla (por ejemplo, más caro que nueva), Reymen te pide el motivo.", en: "Green = checked with good sources. Yellow = to confirm (you decide). If it says “I couldn't find a safe price”, set yours and confirm. If a price breaks a rule (e.g. above new), Reymen asks for the reason." },
  },
  {
    id: "publicar", Icon: Sparkles,
    title: { es: "4. Publicar en Marketplace", en: "4. List it on Marketplace" },
    steps: [
      { es: "En la ficha del producto, baja a «Marketplace».", en: "On the product page, scroll to “Marketplace”." },
      { es: "Toca «Generar descripción del producto»: te da un texto corto y llamativo con el producto y su precio. Si no te gusta, toca «Generar otra».", en: "Tap “Generate product description”: you get a short, catchy text with the product and its price. Don't like it? Tap “Generate another”." },
      { es: "Toca «Copiar descripción» (o «Copiar título»), luego «Abrir Marketplace» y pega el texto en tu publicación.", en: "Tap “Copy description” (or “Copy title”), then “Open Marketplace” and paste it into your listing." },
      { es: "Cuando la publiques, copia el enlace de la publicación y pégalo en «¿Ya la publicaste? Pega el enlace». Así Reymen te avisa cuando haya que marcarla vendida.", en: "Once listed, copy the listing link and paste it under “Already listed? Paste the link”. Reymen will remind you to mark it sold." },
    ],
    tip: { es: "Reymen nunca publica solo ni te pide tu contraseña de Facebook. La descripción nunca incluye tu costo ni tu piso.", en: "Reymen never posts by itself or asks for your Facebook password. The description never includes your cost or floor." },
  },
  {
    id: "interesados", Icon: MessageCircle,
    title: { es: "5. Cuando alguien pregunta", en: "5. When someone asks" },
    steps: [
      { es: "En la ficha del producto, en «Interesados», escribe el nombre de quien preguntó (y su teléfono si lo tienes) y toca +. Si tienes el CRM, también queda guardado ahí como contacto, con la nota de lo que preguntó.", en: "On the product page, under “Leads”, type who asked (and their phone if you have it) and tap +. If you have the CRM, they're also saved there as a contact, with a note of what they asked." },
      { es: "Toca lo que te preguntaron: «¿Sigue disponible?», «¿Cuánto cuesta?» o escribe cuánto te ofreció y toca «Responder».", en: "Tap what they asked: “Still available?”, “How much?” or type their offer and tap “Reply”." },
      { es: "Toca «Copiar» y pega la respuesta en Messenger o WhatsApp.", en: "Tap “Copy” and paste the reply into Messenger or WhatsApp." },
    ],
    tip: { es: "Si te ofrecen menos de tu piso, Reymen no acepta: te sugiere una contraoferta y te deja una tarea para que tú decidas. Una respuesta en rojo está bloqueada porque rompía una regla.", en: "If they offer less than your floor, Reymen won't accept: it suggests a counteroffer and leaves you a task. A red reply is blocked because it broke a rule." },
  },
  {
    id: "apartar", Icon: Clock,
    title: { es: "6. Apartar", en: "6. Hold an item" },
    intro: { es: "Apartar es guardarle la pieza a alguien que dijo que la compra. Mientras está apartada, no se le ofrece a nadie más.", en: "Holding means saving an item for someone who said they'll buy it. While held, it isn't offered to anyone else." },
    steps: [
      { es: "Toca «Apartar» (o «Apartar para esta persona» desde Interesados) y escribe el nombre.", en: "Tap “Hold” (or “Hold for them” from Leads) and enter the name." },
      { es: "La pieza deja de ofrecerse mientras esté apartada.", en: "The item stops being offered while it's on hold." },
      { es: "Si pasa por ella, toca «Ya pasó y pagó». Si no viene, toca «Liberar» o espera a que venza.", en: "If they pick it up, tap “Picked up & paid”. If not, tap “Release” or let it expire." },
    ],
  },
  {
    id: "vender", Icon: CircleDollarSign,
    title: { es: "7. Registrar una venta", en: "7. Record a sale" },
    steps: [
      { es: "Abre el producto y toca «Ya se vendió».", en: "Open the product and tap “It sold”." },
      { es: "El precio, el lugar (Mercado) y el pago (Efectivo) ya vienen puestos. Cámbialos con un toque si fue distinto.", en: "Price, place (Market) and payment (Cash) are pre-filled. Change them with one tap if different." },
      { es: "Toca «Guardar venta». Reymen descuenta el inventario y te dice cuánto ganaste.", en: "Tap “Save sale”. Reymen updates stock and shows your profit." },
    ],
    tip: { es: "Si te pagaron por transferencia y aún no lo ves en tu cuenta, desmarca «Ya tengo el dinero»: quedará «por cobrar». Una captura de pantalla no cuenta como pago. ¿Te equivocaste? Toca «Deshacer venta».", en: "If paid by transfer and you don't see it yet, uncheck “I have the money”: it stays “to collect”. A screenshot isn't payment. Mistake? Tap “Undo sale”." },
  },
  {
    id: "marketplace-vendida", Icon: Store,
    title: { es: "8. Si lo vendiste en el mercado", en: "8. If you sold it at the market" },
    steps: [
      { es: "Reymen te deja una tarea y un aviso en Inicio: «Falta actualizar Marketplace».", en: "Reymen leaves you a task and a Home alert: “Update Marketplace”." },
      { es: "Toca «Abrir», márcala vendida en Facebook y vuelve a tocar «Ya la marqué vendida».", en: "Tap “Open”, mark it sold on Facebook, then tap “Marked sold”." },
    ],
  },
  {
    id: "resultados", Icon: TrendingUp,
    title: { es: "9. Ver cómo te va", en: "9. See how it's going" },
    steps: [
      { es: "Inicio: lo que vendiste y ganaste hoy, disponibles, apartados y avisos.", en: "Home: today's sales and profit, available, held and alerts." },
      { es: "Ventas: los últimos 7 días por lugar y la lista de ventas («Ya me pagó», «Deshacer venta»).", en: "Sales: last 7 days by place and the sales list (“Got paid”, “Undo sale”)." },
      { es: "«Cómo te va»: 30 días, cuánto tarda una pieza en venderse, productos detenidos, qué conviene volver a comprar y qué conviene anunciar.", en: "“How it's going”: 30 days, selling time, slow products, what to buy again and what to advertise." },
    ],
    href: { to: "/portal/reventa?v=reportes", es: "Ver cómo te va", en: "See report" },
  },
  {
    id: "corregir", Icon: Wrench,
    title: { es: "10. Corregir errores", en: "10. Fix mistakes" },
    steps: [
      { es: "En la ficha, abre «Corregir datos» para cambiar nombre, estado, costo o cantidad.", en: "On the product page, open “Edit details” to change name, condition, cost or quantity." },
      { es: "«Pausar» lo deja de ofrecer sin borrarlo. «Se dañó / perdió 1» descuenta una pieza con motivo.", en: "“Pause” stops offering it without deleting. “1 damaged / lost” removes one item with a reason." },
      { es: "Si cambias el estado o la variante, vuelve a revisar el precio.", en: "If you change the condition or variant, re-check the price." },
    ],
  },
  {
    id: "whatsapp", Icon: PackagePlus,
    title: { es: "11. WhatsApp y catálogo (cuando se conecten)", en: "11. WhatsApp & catalog (once connected)" },
    warn: true,
    intro: { es: "Todavía no hay número de WhatsApp conectado, así que esto aún no funciona en tu teléfono.", en: "No WhatsApp number is connected yet, so this doesn't work on your phone yet." },
    steps: [
      { es: "Cuando se conecte, al compartir un producto en el chat el asistente te ofrecerá el botón «Generar descripción» y te responderá con el texto listo para publicar.", en: "Once connected, when you share a product in the chat the assistant will offer a “Generate description” button and reply with ready-to-post text." },
      { es: "El asistente solo usará tus precios aprobados. Si un cliente ofrece menos de tu piso, te pasará la conversación.", en: "The assistant only uses your approved prices. If a customer offers less than your floor, it hands the chat to you." },
      { es: "En Ajustes → «Catálogo para Facebook e Instagram» puedes crear el enlace del catálogo; Reynol lo da de alta en Meta.", en: "In Settings → “Facebook & Instagram catalog” you can create the catalog link; Reynol registers it in Meta." },
    ],
  },
];

const RULES: Step[] = [
  { es: "Tu costo, tu piso y tu ganancia nunca se muestran a clientes.", en: "Your cost, floor and profit are never shown to customers." },
  { es: "Un producto sin precio aprobado no se ofrece ni se aparta.", en: "A product without an approved price isn't offered or held." },
  { es: "Reymen no publica solo, no envía mensajes solo y no usa tu contraseña de Facebook.", en: "Reymen doesn't post or send messages by itself and doesn't use your Facebook password." },
  { es: "Nunca pidas ni des códigos de verificación por chat.", en: "Never ask for or give verification codes by chat." },
];

export function HowToGuide({ lang }: { lang: Lang }) {
  const L = (s: Step) => s[lang];
  return (
    <div className="space-y-3">
      <div className={`${card} flex gap-3 bg-blue-50`}>
        <BookOpen className="mt-0.5 h-6 w-6 shrink-0 text-blue-600" aria-hidden />
        <div>
          <p className="font-black">{lang === "es" ? "Así se usa Reventa" : "How Resale works"}</p>
          <p className="text-sm text-slate-600">{lang === "es" ? "Foto, costo, precio y venta. Reymen hace las cuentas. Toca cada tema para ver los pasos." : "Photo, cost, price and sale. Reymen does the math. Tap each topic to see the steps."}</p>
        </div>
      </div>

      {SECTIONS.map((s, i) => (
        <details key={s.id} className={card} open={i === 0}>
          <summary className="flex cursor-pointer list-none items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600"><s.Icon className="h-5 w-5" aria-hidden /></span>
            <span className="font-black">{L(s.title)}</span>
          </summary>
          {s.intro && (s.warn
            ? <p className="mt-3 flex gap-2 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-800"><CircleAlert className="h-4 w-4 shrink-0" aria-hidden />{L(s.intro)}</p>
            : <p className="mt-3 rounded-xl bg-blue-50 p-2 text-sm text-slate-700">{L(s.intro)}</p>)}
          <ol className="mt-3 space-y-2">
            {s.steps.map((st, j) => (
              <li key={j} className="flex gap-2.5 text-[15px] leading-snug">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-blue-600 text-xs font-black text-white">{j + 1}</span>
                <span>{L(st)}</span>
              </li>
            ))}
          </ol>
          {s.tip && <p className="mt-3 flex gap-2 rounded-xl bg-slate-50 p-2.5 text-sm text-slate-700"><CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />{L(s.tip)}</p>}
          {s.href && <Link href={s.href.to} className="mt-3 inline-flex items-center gap-1 text-sm font-black text-blue-600"><LayoutGrid className="h-4 w-4" aria-hidden />{s.href[lang]}</Link>}
        </details>
      ))}

      <div className={card}>
        <p className="flex items-center gap-2 font-black"><ShieldCheck className="h-5 w-5 text-emerald-600" aria-hidden />{lang === "es" ? "Reglas que te protegen" : "Rules that protect you"}</p>
        <ul className="mt-2 space-y-1.5 text-sm">{RULES.map((r, i) => <li key={i} className="flex gap-2"><CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />{L(r)}</li>)}</ul>
      </div>
    </div>
  );
}
