"use client";

import { useState } from "react";
import { toast } from "sonner";
import { undoResaleShrink } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { tr, type Lang } from "@/lib/resale/labels";
import { btnSoft } from "./ui";
import { ResaleConflictNotice, useResaleConflict } from "./ResaleConflictNotice";
import { useFreshRefresh } from "./useFreshRefresh";

/** Ronda 13: «se dañó / perdió» registrado por error se deshace (con confirmación y auditoría). */
export function UndoShrink({ lang, productId, version, lostQty }: { lang: Lang; productId: string; version: number; lostQty: number }) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  const [ask, setAsk] = useState<number | null>(null);
  const conflict = useResaleConflict(() => setAsk(null));
  const [busy, setBusy] = useState(false);
  async function undo() {
    setBusy(true);
    try {
      if (ask === null) return;
      const r = await undoResaleShrink(productId, ask);
      if ("conflict" in r) { conflict.show(r.conflict); return; }
      await refreshNow();
      toast.success(t("Listo: la pieza regresó a tu inventario", "Done: the item is back in stock"));
      setAsk(null);
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); }
  }
  return (
    <div className="mt-2 rounded-xl bg-red-50 p-2 text-sm text-red-800" data-testid="undo-shrink">
      <p className="font-bold">{lostQty === 1 ? t("Registraste 1 pieza como dañada o perdida.", "You recorded 1 item as damaged or lost.") : t(`Registraste ${lostQty} piezas como dañadas o perdidas.`, `You recorded ${lostQty} items as damaged or lost.`)}</p>
      <ResaleConflictNotice lang={lang} notice={conflict.notice} review={conflict.review} busy={busy || conflict.reviewing} />
      {ask === null ? (
        <button type="button" className="mt-1 font-black underline" onClick={() => setAsk(version)}>{t("¿Fue un error? Deshacer la última", "Was it a mistake? Undo the last one")}</button>
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button className={btnSoft} disabled={busy} onClick={() => setAsk(null)}>{t("No", "No")}</button>
          <button className={`${btnSoft} bg-white text-red-700`} disabled={busy} onClick={undo}>{t("Sí, deshacer", "Yes, undo")}</button>
        </div>
      )}
    </div>
  );
}
