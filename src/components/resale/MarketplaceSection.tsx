"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, ExternalLink, FileText, Pencil, RefreshCw, Sparkles } from "lucide-react";
import { generateResaleDescription, linkResaleMarketplace, saveResaleListingDescription, updateResaleListing, reopenResaleListingReminder } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import { btnPrimary, btnSecondary, btnSoft, card, input } from "./ui";
import { CopyButton } from "./CopyButton";
import { useFreshRefresh } from "./useFreshRefresh";

type Listing = { id: string; channel: string; url: string | null; status: string; needsManualUpdate: boolean; publishedPrice: string | null };


/** Marketplace asistido: texto listo para copiar (sin costo ni piso), enlace de la publicación y avisos manuales. */
export function MarketplaceSection({ lang, productId, text, hasPrice, listings, aiDescriptions, soldOut, saved }: { lang: Lang; productId: string; text: { title: string; description: string }; hasPrice: boolean; listings: Listing[]; aiDescriptions: boolean; soldOut: boolean; saved: { text: string; stale: boolean } | null }) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  // Ronda 13: «Ya la marqué vendida» pide confirmación (y se puede deshacer).
  const [confirmSold, setConfirmSold] = useState<string | null>(null);
  const [generated, setGenerated] = useState<{ text: string; source: "IA" | "PLANTILLA" } | null>(null);
  const [variant, setVariant] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(saved?.text ?? "");
  async function save(textToSave: string, ok: string) {
    setBusy(true);
    try { await saveResaleListingDescription(productId, textToSave); setGenerated(null); setEditing(false); await refreshNow(); toast.success(ok); }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar", "Could not save"))); }
    finally { setBusy(false); }
  }
  async function generate() {
    setBusy(true);
    try {
      const r = await generateResaleDescription(productId, variant);
      setGenerated(r);
      setVariant((v) => v + 1);
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo generar", "Could not generate"))); }
    finally { setBusy(false); }
  }
  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    try { await fn(); await refreshNow(); toast.success(ok); } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); } finally { setBusy(false); }
  }
  return (
    <div className={card}>
      <p className="text-xl font-black">Marketplace</p>
      {soldOut ? (
        <p className="text-sm text-slate-500">{t("Ya no tienes piezas de este producto: no hay nada que publicar. Abajo quedan sus publicaciones como historial.", "No items left: nothing to list. Its listings stay below as history.")}</p>
      ) : !hasPrice ? (
        <p className="text-sm text-slate-500">{t("Aprueba el precio para preparar la publicación.", "Approve the price to prepare the listing.")}</p>
      ) : (
        <>
          <p className="text-sm text-slate-500">{t("Copia y pega en Facebook. Reymen no publica solo ni usa tu contraseña.", "Copy and paste into Facebook. Reymen doesn't post or use your password.")}</p>
          {saved && saved.stale && <p className="mt-2 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-800">{t("Tu descripción guardada ya no coincide con el precio actual. Genera otra o edítala.", "Your saved description no longer matches the current price. Generate another or edit it.")}</p>}
          <div className="mt-2 rounded-2xl bg-slate-50 p-3 text-sm">
            <p className="break-words font-black [overflow-wrap:anywhere]">{text.title}</p>
            {saved && !editing && <p className="mt-0.5 text-xs font-bold text-emerald-700">{t("Tu descripción guardada", "Your saved description")}</p>}
            {!editing && <p className="mt-0.5 text-[11px] text-slate-500">{t("Texto para Marketplace: sale de la descripción del producto. «Editar texto» cambia solo este texto; «Generar» no lo reemplaza hasta que toques «Usar esta».", "Marketplace text: built from the item description. “Edit text” changes only this text; “Generate” won't replace it until you tap “Use this”.")}</p>}
            {editing ? (
              <>
                <textarea className={`${input} mt-1 text-base`} rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} aria-label={t("Descripción", "Description")} />
                <p className="mt-1 text-xs text-slate-500">{t("No pongas tu costo ni lo menos que aceptas.", "Don't include your cost or the lowest you accept.")}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button className={btnSoft} disabled={busy} onClick={() => { setEditing(false); setDraft(saved?.text ?? ""); }}>{t("Cancelar", "Cancel")}</button>
                  <button className={btnPrimary} disabled={busy || draft.trim().length < 10} onClick={() => save(draft, t("Descripción guardada", "Description saved"))}><Check className="h-4 w-4" aria-hidden />{t("Guardar texto", "Save text")}</button>
                </div>
              </>
            ) : (
              <p className="whitespace-pre-wrap break-words text-slate-700 [overflow-wrap:anywhere]">{saved && !saved.stale ? saved.text : text.description}</p>
            )}
          </div>
          {!editing && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <CopyButton className={btnSecondary} lang={lang} text={text.title} label={t("Copiar título", "Copy title")} />
              <CopyButton className={btnSecondary} lang={lang} text={saved && !saved.stale ? saved.text : text.description} label={t("Copiar texto", "Copy text")} />
              <button className={`${btnSoft} col-span-2`} onClick={() => { setDraft(saved && !saved.stale ? saved.text : text.description); setEditing(true); }}><Pencil className="h-4 w-4" aria-hidden />{t("Editar texto", "Edit text")}</button>
            </div>
          )}

          <button className={`${btnPrimary} mt-2`} disabled={busy} onClick={generate}>
            {generated ? <RefreshCw className="h-5 w-5" aria-hidden /> : aiDescriptions ? <Sparkles className="h-5 w-5" aria-hidden /> : <FileText className="h-5 w-5" aria-hidden />}
            {busy ? t("Generando…", "Generating…") : generated ? t("Generar otra descripción", "Generate another") : aiDescriptions ? t("Generar descripción con IA", "Generate description with AI") : t("Generar descripción (plantilla)", "Generate description (template)")}
          </button>
          {!generated && <p className="mt-1 text-xs text-slate-500">{aiDescriptions ? t("La IA redacta solo con tus datos; Reymen la revisa antes de mostrarla.", "AI writes only from your data; Reymen checks it before showing it.") : t("Sin IA: se arma con una plantilla a partir de tus datos.", "No AI: it's built from a template with your data.")}</p>}
          {generated && (
            <div className="mt-2 rounded-2xl border border-blue-200 bg-blue-50 p-3 text-sm">
              <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{generated.text}</p>
              <p className="mt-1 text-xs text-slate-500">{generated.source === "IA" ? t("Redactada con IA solo con los datos que capturaste y revisada por Reymen (sin costo ni piso).", "Written by AI only from your data and checked by Reymen (no cost or floor).") : t("Hecha con una plantilla a partir de tus datos (la IA no está disponible). Revisada por Reymen.", "Made from a template with your data (AI unavailable). Checked by Reymen.")}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button className={btnPrimary} disabled={busy} onClick={() => save(generated.text, saved ? t("Listo: reemplazaste tu descripción", "Done: description replaced") : t("Descripción guardada", "Description saved"))}><Check className="h-4 w-4" aria-hidden />{saved ? t("Usar esta (reemplaza)", "Use this (replace)") : t("Usar esta", "Use this")}</button>
                <CopyButton className={btnSecondary} lang={lang} text={generated.text} label={t("Copiar", "Copy")} />
              </div>
              {saved && <p className="mt-1 text-xs text-slate-500">{t("Tu descripción guardada no cambia hasta que toques «Usar esta».", "Your saved description doesn't change until you tap “Use this”.")}</p>}
            </div>
          )}
          <a href="https://www.facebook.com/marketplace/create/item" target="_blank" rel="noopener noreferrer" className={`${btnSoft} mt-2`}><ExternalLink className="h-4 w-4" aria-hidden />{t("Abrir Marketplace", "Open Marketplace")}</a>
        </>
      )}

      {listings.map((l) => (
        <div key={l.id} className={`mt-3 rounded-2xl p-3 ${l.needsManualUpdate ? "border-l-[6px] border-l-amber-400 bg-amber-50" : "bg-slate-50"}`}>
          <p className="font-black">{l.channel} · {l.status === "ACTIVA" ? t("Publicada", "Live") : l.status === "VENDIDA" ? t("Marcada vendida", "Marked sold") : l.status}{l.publishedPrice ? ` · ${fmtMoney(l.publishedPrice, lang)}` : ""}</p>
          {l.needsManualUpdate && l.status === "VENDIDA" && <p className="text-sm font-bold text-amber-800">{t("Se deshizo la venta y tienes la pieza otra vez: en Facebook vuelve a ponerla disponible.", "The sale was undone and you have the item again: make it available again on Facebook.")}</p>}
          {l.needsManualUpdate && l.status !== "VENDIDA" && <p className="text-sm font-bold text-amber-800">{soldOut ? t("Ya no tienes piezas: márcala vendida en Facebook.", "No items left: mark it sold on Facebook.") : t("Hay que actualizarla a mano (se apartó o cambió el precio).", "Needs a manual update (held or price changed).")}</p>}
          <div className="mt-2 grid grid-cols-2 gap-2">
            {l.url && <a href={l.url} target="_blank" rel="noopener noreferrer" className={btnSoft}>{t("Abrir", "Open")}</a>}
            {l.needsManualUpdate && l.status === "VENDIDA" && <button className={btnPrimary} disabled={busy} onClick={() => run(() => updateResaleListing(l.id, productId, "ACTIVA"), t("Listo: publicada otra vez", "Done: live again"))}>{t("Ya la reactivé", "Reactivated")}</button>}
            {l.needsManualUpdate && l.status !== "VENDIDA" && confirmSold !== l.id && <button className={btnPrimary} disabled={busy} onClick={() => setConfirmSold(l.id)}>{t("Ya la marqué vendida", "Marked sold")}</button>}
            {confirmSold === l.id && (
              <div className="col-span-2 rounded-xl bg-white p-2 text-sm ring-1 ring-amber-200" data-testid="confirm-marked-sold">
                <p className="font-bold">{t("¿Ya aparece como vendida en Facebook?", "Does it already show as sold on Facebook?")}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button className={btnSoft} disabled={busy} onClick={() => setConfirmSold(null)}>{t("Todavía no", "Not yet")}</button>
                  <button className={btnPrimary} disabled={busy} onClick={() => run(async () => { await updateResaleListing(l.id, productId, "VENDIDA"); setConfirmSold(null); }, t("Listo: la quitamos de tus pendientes", "Done: removed from your to-dos"))}>{t("Sí, ya", "Yes")}</button>
                </div>
              </div>
            )}
            {!l.needsManualUpdate && l.status === "VENDIDA" && soldOut && <button className={`${btnSoft} col-span-2 text-sm`} disabled={busy} onClick={() => run(() => reopenResaleListingReminder(l.id, productId), t("Listo: te lo vuelvo a recordar", "Done: reminder is back"))}>{t("Me equivoqué: todavía no la marco", "My mistake: not marked yet")}</button>}
            {l.needsManualUpdate && l.status !== "VENDIDA" && !soldOut && <button className={btnSecondary} disabled={busy} onClick={() => run(() => updateResaleListing(l.id, productId, "ACTIVA"), t("Listo", "Done"))}>{t("Ya la actualicé", "Updated")}</button>}
          </div>
        </div>
      ))}

      {!soldOut && <div className="mt-3">
        <p className="text-sm font-bold">{t("¿Ya lo publicaste? Pega el enlace:", "Already listed? Paste the link:")}</p>
        <input className={`${input} mt-1 text-base`} placeholder="https://www.facebook.com/marketplace/item/…" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className={`${btnSecondary} mt-2`} disabled={busy || !url.trim()} onClick={() => run(async () => { await linkResaleMarketplace(productId, url); setUrl(""); }, t("Publicación ligada", "Listing linked"))}>{t("Guardar enlace", "Save link")}</button>
      </div>}
    </div>
  );
}
