"use client";

import { useEnabledModules } from "@/context/modules";
import { usePreferences } from "@/context/preferences";

/**
 * Ronda 6: quien usa Reventa entra al CRM y al Dashboard sin conocer esas palabras. Este recuadro (plegable) las
 * explica con lo que ella ya hace en Reventa. Solo aparece en negocios con el módulo de Reventa.
 */
export function ResaleCrmGlossary({ where }: { where: "crm" | "dashboard" | "lead" }) {
  const modules = useEnabledModules();
  const { lang } = usePreferences();
  if (!modules.includes("RESALE")) return null;
  const es = lang !== "en";
  return (
    <details className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-slate-700" data-testid="resale-crm-glossary">
      <summary className="cursor-pointer font-semibold text-blue-900">
        {where === "dashboard"
          ? (es ? "¿Qué es esta pantalla? (Resumen / Dashboard)" : "What is this screen? (Dashboard)")
          : (es ? "¿Qué significan estas palabras? (CRM, Inbox, lead, Score AI, etapas)" : "What do these words mean? (CRM, Inbox, lead, AI Score, stages)")}
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {es ? (
          <>
            <li><b>Dashboard</b> = resumen: números de tu negocio en una pantalla. Tus ventas y ganancias de Reventa están en <b>Reventa → Inicio</b>.</li>
            <li><b>CRM</b> = tu lista de clientes: quién te preguntó, qué le toca y en qué va.</li>
            <li><b>Contactos</b> (en inglés «Leads») = personas que te preguntaron por un producto. Se agregan solas desde «Interesados».</li>
            <li><b>Nuevo lead / Agregar contacto</b> = dar de alta a alguien a mano. Con Reventa no hace falta: usa «Agregar interesado» en el producto.</li>
            <li><b>Inbox / Mensajes</b> = conversaciones de WhatsApp u otros canales conectados. Facebook Marketplace no llega aquí: esos chats siguen en Facebook.</li>
            <li><b>Score AI</b> = calificación automática de qué tan probable es que compre. Es solo una pista; puedes ignorarla.</li>
            <li><b>Pipeline / Seguimiento</b> = tablero con una columna por etapa; cada tarjeta es una oportunidad.</li>
            <li><b>RV-0012</b> (en inglés «SKU») = la clave de cada producto. Tú los reconoces por su foto; la clave solo sirve para buscar.</li>
            <li><b>OWNER</b> = dueña de la cuenta. Solo aparece si alguien de soporte entra a ayudarte.</li>
            <li><b>Oportunidad</b> = un producto por el que preguntó esa persona (una por producto).</li>
            <li><b>Etapas</b>: Contactado = preguntó · Calificado = ofreció · Propuesta = apartó · Ganado = compró · Perdido = no compró.</li>
            <li>No tienes que mover nada aquí: Reventa lo actualiza cuando registras una oferta, un apartado o una venta.</li>
          </>
        ) : (
          <>
            <li><b>Dashboard</b> = summary: your business numbers on one screen. Resale sales and profit are in <b>Resale → Home</b>.</li>
            <li><b>CRM</b> = your customer list: who asked, what’s next and how it’s going.</li>
            <li><b>Contacts</b> (“Leads”) = people who asked about an item. They’re added from “Interested”.</li>
            <li><b>New lead</b> = add someone by hand. With Resale you don’t need it: use “Add interested” on the item.</li>
            <li><b>Inbox</b> = WhatsApp or other connected chats. Facebook Marketplace chats stay in Facebook.</li>
            <li><b>AI Score</b> = automatic guess of how likely they are to buy. Just a hint; you can ignore it.</li>
            <li><b>Pipeline / Follow-up</b> = board with one column per stage; each card is an opportunity.</li>
            <li><b>Opportunity</b> = one item that person asked about (one per item).</li>
            <li><b>Stages</b>: Contacted = asked · Qualified = made an offer · Proposal = on hold · Won = bought · Lost = didn’t buy.</li>
            <li>You don’t need to move anything here: Resale updates it when you record an offer, hold or sale.</li>
          </>
        )}
      </ul>
    </details>
  );
}
