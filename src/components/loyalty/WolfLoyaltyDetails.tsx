import css from "./PremiumLoyaltyCard.module.css";
/** Confirmed public business details. No reward or eligibility rules are inferred here. */
export function WolfLoyaltyDetails({ lang, joined = false }: { lang: string; joined?: boolean }) {
  return <address className={joined ? css.joinedDetails : "mx-6 my-4 space-y-1 rounded-xl bg-slate-950 p-4 text-center text-sm not-italic text-white"}>
    <p className="font-semibold">Taller Wolf · Mecánica que te respalda</p>
    <p>Burocratas 515, Col. Burócratas del Estado, Monterrey, N.L.</p>
    <p>{lang === "es" ? "Lun–Vie 9:00–19:00 · Sáb 9:00–15:00" : "Mon–Fri 9am–7pm · Sat 9am–3pm"}</p>
    <a className="inline-block rounded-lg px-3 py-2 font-semibold underline" href="https://wa.me/528711079931" target="_blank" rel="noopener noreferrer">WhatsApp · 871 107 9931</a>
  </address>;
}
