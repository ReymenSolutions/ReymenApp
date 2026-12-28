"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { cancelResaleSale, markResaleSalePaid } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { tr, type Lang } from "@/lib/resale/labels";
import { ResaleConflictNotice, useResaleConflict } from "./ResaleConflictNotice";
import { useFreshRefresh } from "./useFreshRefresh";

// El motivo se guarda siempre en español (es el idioma del historial y del CRM).
const REASONS = [
  { es: "Me equivoqué al registrarla", en: "I logged it by mistake" },
  { es: "El cliente no pagó", en: "The customer didn't pay" },
  { es: "El cliente lo devolvió", en: "The customer returned it" },
];

export function SaleRowActions({ saleId, version, paid, cancelled, lang }: { saleId: string; version: number; paid: boolean; cancelled: boolean; lang: Lang }) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [undoVersion, setUndoVersion] = useState(version);
  const [reason, setReason] = useState("");
  const conflict = useResaleConflict(() => { setAsking(false); setReason(""); });
  const [confirmation, setConfirmation] = useState<"paid" | "cancelled" | null>(null);
  const notified = useRef<typeof confirmation>(null);

  useEffect(() => {
    if (notified.current === confirmation) return;
    if (confirmation === "cancelled" && cancelled) {
      toast.success(lang === "es" ? "Venta deshecha; la pieza regresó al inventario" : "Sale undone; item back in stock");
      notified.current = confirmation;
    }
    if (confirmation === "paid" && paid && !cancelled) {
      toast.success(lang === "es" ? "Marcada como pagada" : "Marked as paid");
      notified.current = confirmation;
    }
  }, [confirmation, cancelled, paid, lang]);

  async function run(next: "paid" | "cancelled") {
    setBusy(true);
    try {
      const r = next === "cancelled" ? await cancelResaleSale(saleId, reason, undoVersion) : await markResaleSalePaid(saleId, version);
      if ("conflict" in r) { conflict.show(r.conflict); return; }
      setConfirmation(next);
      await refreshNow();
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); }
  }
  if (cancelled) return null;
  return (
    <div className="mt-3 space-y-2">
      <ResaleConflictNotice lang={lang} notice={conflict.notice} review={conflict.review} busy={busy || conflict.reviewing} />
      <div className="flex flex-wrap gap-2">
        {!paid && <button disabled={busy} className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800" onClick={() => run("paid")}>{t("Ya me pagó", "Got paid")}</button>}
        {!asking && <button disabled={busy} className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-700" onClick={() => { setUndoVersion(version); setAsking(true); }}>{t("Deshacer venta", "Undo sale")}</button>}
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
            <button disabled={busy || !reason} className="flex-1 rounded-xl bg-amber-600 px-3 py-2 text-sm font-black text-white disabled:opacity-50" onClick={() => run("cancelled")}>{t("Sí, deshacer", "Yes, undo")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
