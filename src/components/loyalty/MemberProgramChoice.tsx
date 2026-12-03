"use client";
import css from "./PremiumLoyaltyCard.module.css";
import { cardStyle } from "@/lib/loyalty/card-style";
import { useId, useState, useTransition } from "react";
import { ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { selectMyLoyaltyProgram } from "@/actions/loyalty-public";
import { memberCardPath } from "@/lib/loyalty/token";
import { getErrorMessage } from "@/lib/user-error";
export function MemberProgramChoice({ slug, token, current, selected, programs, lang, theme }: { slug: string; token: string; current: string; selected: boolean; programs: { id: string; name: string }[]; lang: string; theme?: { cardTemplate?: string | null; cardColor?: string | null; cardAccent?: string | null } }) {
  const [choice, setChoice] = useState(current), [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const pickerId = useId();
  const premium = theme?.cardTemplate === "premium";
  const style = cardStyle(theme || {});
  const router = useRouter();
  const es = lang === "es";
  const disabled = pending || (choice === current && selected);
  const pausedLabel = es ? "Programa en pausa" : "Paused program";
  const note = !selected && <p>{es ? "Esta tarjeta muestra un programa anterior. Tus visitas suman al programa que elegiste." : "This card shows a previous program. Visits accrue to your selected program."}</p>;
  function confirmChoice() {
    start(async () => {
      setError("");
      try { const result = await selectMyLoyaltyProgram({ slug, token, programId: choice }); router.replace(memberCardPath(slug, result.token)); router.refresh(); }
      catch(e) { setError(getErrorMessage(e, es ? "No se pudo cambiar el programa" : "Unable to change program")); }
    });
  }
  if (premium) return <div className={css.choice}>
    <p className={css.choiceLabel}>{es ? "Programa" : "Program"}</p>
    {note}
    <div className={css.programPill}>
      <span className={css.programName} title={programs.find(p => p.id === choice)?.name}>{programs.find(p => p.id === choice)?.name || pausedLabel}</span>
      <button type="button" className={css.changeButton} style={{ background: style.accent, color: style.onAccent }} aria-expanded={open} aria-controls={pickerId} disabled={pending} onClick={() => setOpen(!open)}>
        {es ? "Cambiar" : "Change"}<ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
    {open && <fieldset id={pickerId} className={css.programOptions} disabled={pending}>
      <legend>{es ? "Elige tu programa" : "Choose your program"}</legend>
      {programs.map(p => <label key={p.id} className={css.programOption}>
        <input type="radio" name={pickerId} value={p.id} checked={choice === p.id} onChange={() => { setChoice(p.id); setError(""); }} />
        <span>{p.name}</span>
      </label>)}
    </fieldset>}
    <button type="button" className={css.confirmButton} disabled={disabled} onClick={confirmChoice}>{pending ? "…" : es ? "Elegir programa" : "Choose program"}</button>
    {error && <p role="alert" className={css.choiceError}>{error}</p>}
  </div>;
  return <div className="space-y-2 px-6 py-4 text-sm">
    <label htmlFor={pickerId}>{es ? "Programa para mis nuevas visitas" : "Program for my new visits"}</label>
    {note}
    <select id={pickerId} value={choice} disabled={pending} onChange={(e) => setChoice(e.target.value)} className="w-full rounded border p-2">
      {!programs.some(p => p.id === current) && <option value={current} disabled>{pausedLabel}</option>}
      {programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
    <button type="button" disabled={disabled} className="rounded border px-3 py-2" onClick={confirmChoice}>{pending ? "…" : es ? "Cambiar programa" : "Change program"}</button>
    {error && <p role="alert">{error}</p>}
  </div>;
}
