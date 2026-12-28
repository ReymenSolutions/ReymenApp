import { phoneKey, spacedPhone } from "@/lib/phone";
import css from "./PremiumLoyaltyCard.module.css";
/** Datos de Talleres → Configuración. No reward or eligibility rules are inferred here. */
export function WolfLoyaltyDetails({ lang, phone, address, hours, joined = false }: { lang: string; phone: string; address: string; hours: string | null; joined?: boolean }) {
  return <address className={joined ? css.joinedDetails : "mx-6 my-4 space-y-1 rounded-xl bg-slate-950 p-4 text-center text-sm not-italic text-white"}>
    <p className="font-semibold">Taller Wolf · Mecánica que te respalda</p>
    <p>{address}</p>
    {hours && <p>{hours}</p>}
    <a className="inline-block rounded-lg px-3 py-2 font-semibold underline" href={`https://wa.me/52${phoneKey(phone)}`} target="_blank" rel="noopener noreferrer">WhatsApp · {spacedPhone(phone)}</a>
  </address>;
}
