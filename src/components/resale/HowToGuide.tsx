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
      { es: "Si quieres, escribe una ganancia mínima general: lo menos que quieres ganar por pieza. Es opcional: si no pones nada, Reymen nunca te deja vender por debajo de lo que te costó.", en: "Optionally enter a general minimum profit: the least you want to make per item. If you leave it empty, Reymen never lets you sell below your cost." },
      { es: "Si alguna pieza deja menos (o más), ponle su propia ganancia mínima al agregarla o en «Corregir datos».", en: "If an item makes less (or more), give it its own minimum when adding it or in “Edit details”." },
      { es: "Elige cuántas horas le guardas una pieza a quien la aparta (por ejemplo, 24 = un día). Si no pasa por ella, vuelve a estar disponible sola.", en: "Choose how many hours you hold an item for whoever reserves it (e.g. 24 = one day). If they don't pick it up, it becomes available again." },
    ],
    href: { to: "/portal/reventa?v=ajustes", es: "Ir a Ajustes", en: "Go to Settings" },
  },
  {
    id: "agregar", Icon: Camera,
    title: { es: "2. Agregar un producto (paso a paso)", en: "2. Add a product (step by step)" },
    intro: { es: "Reymen te hace una pregunta por pantalla. Si te equivocas, toca la flecha para regresar.", en: "Reymen asks one question per screen. If you make a mistake, tap the arrow to go back." },
    steps: [
      { es: "Toca el botón azul «Agregar» de abajo.", en: "Tap the blue “Add” button at the bottom." },
      { es: "Toma una foto o elige de tu galería; puedes marcar varias y tocar «Agregar» (o «Sin foto por ahora»).", en: "Take a photo or pick from your gallery; you can select several and tap “Add” (or “No photo for now”)." },
      { es: "Escribe qué es, como lo buscaría un cliente. Si quieres, agrega marca y color.", en: "Write what it is as a buyer would search it. Optionally add brand and color." },
      { es: "Toca su estado (nueva con etiqueta, usada, etc.).", en: "Tap its condition (new with tags, used, etc.)." },
      { es: "Escribe cuánto te costó y luego cuántas tienes.", en: "Enter what it cost you, then how many you have." },
      { es: "Escribe cuánto quieres ganarle como mínimo, o toca «Omitir». Ahí se guarda el producto.", en: "Enter your minimum profit for it, or tap “Skip”. The product is saved there." },
    ],
    tip: { es: "Un jabón que te costó $75 puede dejarte $55 y una bolsa de $2,750 puede dejarte $249: por eso cada pieza puede tener su propia ganancia mínima.", en: "A $75 soap may make $55 and a $2,750 bag may make $249: that's why each item can have its own minimum." },
  },
  {
    id: "precio", Icon: Tag,
    title: { es: "3. Ponerle precio", en: "3. Set the price" },
    steps: [
      { es: "Pega el enlace de la tienda donde se vende nueva (Coach, Liverpool, Amazon…) y toca «Leer»: Reymen toma el precio de esa página. Revisa que sea el mismo producto.", en: "Paste the link of the store selling it new (Coach, Liverpool, Amazon…) and tap “Read”: Reymen takes the price from that page. Check it's the same product." },
      { es: "Si Reymen no puede leerlo, escribe el precio tú. Si no lo sabes, o la vas a vender al precio de tienda o más (por ejemplo, un sérum a $349), toca «Omitir: pongo mi precio».", en: "If Reymen can't read it, type the price. If you don't know it, or will sell at store price or higher (e.g. a $349 serum), tap “Skip: I'll set my price”." },
      { es: "Reymen te dice en cuánto publicarla, cuánto ganas y lo menos que debes aceptar.", en: "Reymen tells you the listing price, your profit and the lowest you should accept." },
      { es: "Toca «Usar este precio» o «Quiero otro precio» y escribe el tuyo. El motivo es opcional.", en: "Tap “Use this price” or “I want another price” and enter yours. The reason is optional." },
    ],
    tip: { es: "Si el precio de nueva es mucho menor a lo que te costó, Reymen te avisa: casi siempre es un número mal escrito (ej. 34.50 en vez de 3,450). Más caro que nueva solo se permite si la pieza está agotada o es difícil de conseguir.", en: "If the new price is far below your cost, Reymen warns you: it's usually a typo (e.g. 34.50 instead of 3,450). Above the new price is only allowed if the item is sold out or hard to find." },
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
      { es: "«Descargar Excel»: te baja tu «Control de reventa» con todos tus productos, ganancias y el resumen del mes, listo para abrir en Excel o Google Sheets.", en: "“Download Excel”: gets your “Resale control” sheet with all products, profits and the monthly summary, ready for Excel or Google Sheets." },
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
