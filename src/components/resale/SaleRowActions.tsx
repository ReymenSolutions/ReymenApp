"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cancelResaleSale, markResaleSalePaid } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { tr, type Lang } from "@/lib/resale/labels";

export function SaleRowActions({ saleId, paid, lang }: { saleId: string; paid: boolean; lang: Lang }) {
  const t = tr(lang);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    try { await fn(); toast.success(ok); router.refresh(); }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); }
  }
  return (
    <div className="mt-3 flex gap-2">
      {!paid && <button disabled={busy} className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800" onClick={() => run(() => markResaleSalePaid(saleId), t("Marcada como pagada", "Marked as paid"))}>{t("Ya me pagó", "Got paid")}</button>}
      <button disabled={busy} className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-700" onClick={() => {
        const reason = window.prompt(t("¿Por qué deshaces esta venta?", "Why undo this sale?"));
        if (reason?.trim()) void run(() => cancelResaleSale(saleId, reason), t("Venta deshecha; la pieza regresó al inventario", "Sale undone; item back in stock"));
      }}>{t("Deshacer venta", "Undo sale")}</button>
    </div>
  );
}
