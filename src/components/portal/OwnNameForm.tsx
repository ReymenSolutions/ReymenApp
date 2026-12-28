"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateOwnName } from "@/actions/team";
import { usePreferences } from "@/context/preferences";
import { getErrorMessage } from "@/lib/user-error";

/** Tu nombre en la lista del equipo, editable ahí mismo. */
export function OwnNameForm({ name }: { name: string }) {
  const es = usePreferences().lang === "es";
  const router = useRouter();
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false);
  if (!editing) return <>{name || (es ? "Sin nombre" : "No name")} <button type="button" onClick={() => setEditing(true)} className="ml-1 min-h-8 text-xs font-semibold text-blue-700 underline">{es ? "Cambiar mi nombre" : "Change my name"}</button></>;
  return <form className="flex flex-wrap items-center gap-2" onSubmit={async (event) => {
    event.preventDefault();
    const next = String(new FormData(event.currentTarget).get("name") ?? "");
    setBusy(true);
    try { await updateOwnName(next); setEditing(false); toast.success(es ? "Nombre guardado" : "Name saved"); router.refresh(); }
    catch (error) { toast.error(getErrorMessage(error, es ? "No se pudo guardar" : "Could not save")); }
    finally { setBusy(false); }
  }}>
    <input name="name" autoFocus defaultValue={name} required minLength={2} maxLength={80} aria-label={es ? "Tu nombre" : "Your name"} className="min-h-10 rounded-md border border-slate-300 bg-white px-3 text-sm" />
    <button disabled={busy} className="min-h-10 rounded-md bg-[#245A9F] px-3 text-sm font-semibold text-[#fff] disabled:opacity-50">{es ? "Guardar" : "Save"}</button>
    <button type="button" onClick={() => setEditing(false)} className="min-h-10 px-2 text-sm font-semibold text-slate-700">{es ? "Volver" : "Back"}</button>
  </form>;
}
