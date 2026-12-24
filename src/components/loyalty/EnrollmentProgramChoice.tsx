"use client";
import { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import { classicTokens } from "./ClassicLoyaltyCard";
import classicCss from "./ClassicLoyaltyCard.module.css";
import css from "./PremiumLoyaltyCard.module.css";
import { cardStyle } from "@/lib/loyalty/card-style";

/** GET navigation only: enrollment still happens exclusively in EnrollForm. */
export function EnrollmentProgramChoice({ slug, branch, current, programs, lang, theme }: {
  slug: string; branch?: string; current: string; programs: { id: string; name: string }[]; lang: string;
  theme: { cardTemplate?: string | null; cardColor?: string | null; cardAccent?: string | null };
}) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(current);
  const id = useId();
  const es = lang === "es";
  const premium = theme.cardTemplate === "premium";
  const style = cardStyle(theme);
  return <form action={`/lealtad/${encodeURIComponent(slug)}`} method="get" style={premium ? undefined : classicTokens(theme)} className={premium ? css.choice : `${css.choice} ${classicCss.choice}`}>
    <p className={css.choiceLabel}>{es ? "Programa" : "Program"}</p>
    <input type="hidden" name="program" value={choice} />
    {branch && <input type="hidden" name="suc" value={branch} />}
    <div className={css.programPill}>
      <span className={css.programName}>{programs.find(p => p.id === choice)?.name}</span>
      <button type="button" className={css.changeButton} style={{ background: premium ? style.accent : "var(--brand-color)", color: premium ? style.onAccent : "var(--brand-contrast)" }} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{es ? "Cambiar" : "Change"}<ChevronRight size={16} aria-hidden="true" /></button>
    </div>
    {open && <fieldset id={id} className={css.programOptions}>
      <legend>{es ? "Elige tu programa" : "Choose your program"}</legend>
      {programs.map(p => <label key={p.id} className={css.programOption}><input type="radio" name={`${id}-option`} checked={choice === p.id} onChange={() => setChoice(p.id)} /><span>{p.name}</span></label>)}
    </fieldset>}
    <button type="submit" disabled={choice === current} className={css.confirmButton}>{es ? "Elegir programa" : "Choose program"}</button>
  </form>;
}
