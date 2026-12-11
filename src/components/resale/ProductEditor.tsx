"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { deleteResaleProduct, pauseResaleProduct, shrinkResaleProduct, updateResaleProduct } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CONDITION_LABEL, tr, type Lang } from "@/lib/resale/labels";
import { btnDanger, btnPrimary, btnSoft, card, input } from "./ui";

type P = { id: string; title: string; brand: string | null; variant: string | null; condition: string; categoryKind: string; description: string | null; defects: string | null; accessories: string | null; unitCost: string | null; extraCosts: string; minProfitMxn: string | null; defaultMinProfit: string | null; quantityOnHand: number; quantityReserved: number; paused: boolean };

/** Corregir datos sin castigo: cambiar estado o variante invalida la revisión de precio vigente. */
export function ProductEditor({ lang, product }: { lang: Lang; product: P }) {
  const t = tr(lang);
  const router = useRouter();
  const [f, setF] = useState({ ...product, brand: product.brand ?? "", variant: product.variant ?? "", description: product.description ?? "", defects: product.defects ?? "", accessories: product.accessories ?? "", unitCost: product.unitCost ?? "", minProfitMxn: product.minProfitMxn ?? "", quantity: String(product.quantityOnHand) });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function run(fn: () => Promise<void>, ok: string, then?: () => void) {
    setBusy(true);
    try { await fn(); toast.success(ok); if (then) then(); else router.refresh(); } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); } finally { setBusy(false); }
  }
  return (
    <details className={card}>
      <summary className="cursor-pointer font-black">{t("Corregir datos", "Edit details")}</summary>
      <div className="mt-3 space-y-2">
        <label className="block text-sm font-bold">{t("Qué es", "What it is")}<input className={input} value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={140} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-bold">{t("Marca", "Brand")}<input className={input} value={f.brand} onChange={(e) => set("brand", e.target.value)} maxLength={80} /></label>
          <label className="block text-sm font-bold">{t("Color / talla", "Color / size")}<input className={input} value={f.variant} onChange={(e) => set("variant", e.target.value)} maxLength={120} /></label>
        </div>
        <label className="block text-sm font-bold">{t("Estado", "Condition")}
          <select className={input} value={f.condition} onChange={(e) => set("condition", e.target.value)}>{Object.keys(CONDITION_LABEL).map((c) => <option key={c} value={c}>{CONDITION_LABEL[c][lang]}</option>)}</select>
        </label>
        <label className="block text-sm font-bold">{t("Descripción", "Description")}<textarea className={input} rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} /></label>
        <label className="block text-sm font-bold">{t("Incluye (accesorios)", "Includes (accessories)")}<input className={input} value={f.accessories} onChange={(e) => set("accessories", e.target.value)} maxLength={1000} /></label>
        <label className="block text-sm font-bold">{t("Detalles o defectos", "Flaws")}<input className={input} value={f.defects} onChange={(e) => set("defects", e.target.value)} maxLength={1000} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-bold">{t("Costo por pieza", "Cost per item")}<input className={input} inputMode="decimal" value={f.unitCost} onChange={(e) => set("unitCost", e.target.value)} /></label>
          <label className="block text-sm font-bold">{t("Gastos extra por pieza", "Extra costs per item")}<input className={input} inputMode="decimal" value={f.extraCosts} onChange={(e) => set("extraCosts", e.target.value)} /></label>
        </div>
        <label className="block text-sm font-bold">{t("Ganancia mínima de esta pieza", "Minimum profit for this item")}<input className={input} inputMode="decimal" placeholder={product.defaultMinProfit ? t(`General: $${product.defaultMinProfit}`, `General: $${product.defaultMinProfit}`) : "$"} value={f.minProfitMxn} onChange={(e) => set("minProfitMxn", e.target.value)} /><span className="mt-0.5 block text-xs font-normal text-slate-500">{t("Vacío = usa la general. Si la cambias, vuelve a revisar el precio.", "Empty = uses the general one. If you change it, re-check the price.")}</span></label>
        <label className="block text-sm font-bold">{t("Piezas que tienes", "Items on hand")}<input className={input} inputMode="numeric" value={f.quantity} onChange={(e) => set("quantity", e.target.value)} /></label>
        <button className={btnPrimary} disabled={busy} onClick={() => run(() => updateResaleProduct(product.id, {
          title: f.title, brand: f.brand || null, variant: f.variant || null, condition: f.condition as "DESCONOCIDO", description: f.description || null, accessories: f.accessories || null, defects: f.defects || null, unitCost: f.unitCost || null, extraCosts: f.extraCosts || null, minProfitMxn: f.minProfitMxn.trim() || null, quantity: Number(f.quantity), identificationConfirmed: true,
        }), t("Guardado", "Saved"))}>{t("Guardar cambios", "Save changes")}</button>
        <div className="grid grid-cols-2 gap-2 pt-2">
          <button className={btnSoft} disabled={busy} onClick={() => run(() => pauseResaleProduct(product.id, !product.paused), product.paused ? t("Reanudado", "Resumed") : t("Pausado", "Paused"))}>{product.paused ? t("Reanudar", "Resume") : t("Pausar", "Pause")}</button>
          <button className={btnSoft} disabled={busy} onClick={() => { const r = window.prompt(t("¿Qué pasó? (dañado, perdido…)", "What happened? (damaged, lost…)")); if (r?.trim()) void run(() => shrinkResaleProduct(product.id, 1, r), t("Merma registrada", "Shrinkage recorded")); }}>{t("Se dañó / perdió 1", "1 damaged / lost")}</button>
        </div>
        <button className={btnDanger} disabled={busy} onClick={() => { if (window.confirm(t("¿Borrar este producto? Se conserva su historial.", "Delete this product? History is kept."))) void run(() => deleteResaleProduct(product.id), t("Borrado", "Deleted"), () => router.push("/portal/reventa?v=productos")); }}>{t("Borrar producto", "Delete product")}</button>
      </div>
    </details>
  );
}
