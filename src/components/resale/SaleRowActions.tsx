"use client";

import { useState } from "react";
import { toast } from "sonner";
import { cancelResaleSale, markResaleSalePaid } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { tr, type Lang } from "@/lib/resale/labels";
import { useFreshRefresh } from "./useFreshRefresh";

// El motivo se guarda siempre en español (es el idioma del historial y del CRM).
const REASONS = [
  { es: "Me equivoqué al registrarla", en: "I logged it by mistake" },
  { es: "El cliente no pagó", en: "The customer didn't pay" },
  { es: "El cliente lo devolvió", en: "The customer returned it" },
];

export function SaleRowActions({ saleId, paid, lang }: { saleId: string; paid: boolean; lang: Lang }) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    try { await fn(); await refreshNow(); toast.success(ok); }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); }
  }
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        {!paid && <button disabled={busy} className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800" onClick={() => run(() => markResaleSalePaid(saleId), t("Marcada como pagada", "Marked as paid"))}>{t("Ya me pagó", "Got paid")}</button>}
        {!asking && <button disabled={busy} className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-700" onClick={() => setAsking(true)}>{t("Deshacer venta", "Undo sale")}</button>}
      </div>
      {asking && (
        <div className="space-y-2 rounded-2xl bg-amber-50 p-3">
          <p className="text-sm font-black text-amber-900">{t("¿Deshacer esta venta? La pieza regresa a tu inventario.", "Undo this sale? The item goes back to your stock.")}</p>
          <div className="flex flex-wrap gap-1.5">
            {REASONS.map((r) => (
              <button key={r.es} type="button" onClick={() => setReason(r.es)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${reason === r.es ? "bg-amber-600 text-white" : "bg-white text-amber-900"}`}>{lang === "es" ? r.es : r.en}</button>
            ))}
          </div>
          <div className="flex gap-2">
            <button disabled={busy} className="flex-1 rounded-xl bg-white px-3 py-2 text-sm font-bold text-slate-700" onClick={() => { setAsking(false); setReason(""); }}>{t("No", "No")}</button>
            <button disabled={busy || !reason} className="flex-1 rounded-xl bg-amber-600 px-3 py-2 text-sm font-black text-white disabled:opacity-50" onClick={() => run(() => cancelResaleSale(saleId, reason), t("Venta deshecha; la pieza regresó al inventario", "Sale undone; item back in stock"))}>{t("Sí, deshacer", "Yes, undo")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
