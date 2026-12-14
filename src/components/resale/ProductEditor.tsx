"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { deleteResaleProduct, pauseResaleProduct, shrinkResaleProduct, updateResaleProduct } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CONDITION_LABEL, tr, type Lang } from "@/lib/resale/labels";
import { btnDanger, btnPrimary, btnSoft, card, input } from "./ui";

type P = { id: string; title: string; brand: string | null; variant: string | null; condition: string; categoryKind: string; description: string | null; defects: string | null; accessories: string | null; unitCost: string | null; extraCosts: string; minProfitMxn: string | null; defaultMinProfit: string | null; quantityOnHand: number; quantityReserved: number; paused: boolean; soldOut: boolean };

/** Corregir datos sin castigo: cambiar estado o variante invalida la revisión de precio vigente. */
export function ProductEditor({ lang, product }: { lang: Lang; product: P }) {
  const t = tr(lang);
  const router = useRouter();
  const [f, setF] = useState({ ...product, brand: product.brand ?? "", variant: product.variant ?? "", description: product.description ?? "", defects: product.defects ?? "", accessories: product.accessories ?? "", unitCost: product.unitCost ?? "", minProfitMxn: product.minProfitMxn ?? "", quantity: String(product.quantityOnHand) });
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<null | "delete" | "shrink">(null);
  const [shrinkWhy, setShrinkWhy] = useState("");
  const [deleted, setDeleted] = useState(false);
  // La confirmación aparece donde ella la ve (antes quedaba abajo, fuera de pantalla).
  const askRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ask) askRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [ask]);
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
        {/* Pausar / merma / borrar solo tienen sentido si quedan piezas: un producto agotado se queda como historial. */}
        {!product.soldOut && (
          <div className="grid grid-cols-2 gap-2 pt-2">
            <button className={btnSoft} disabled={busy} onClick={() => run(() => pauseResaleProduct(product.id, !product.paused), product.paused ? t("Reanudado", "Resumed") : t("Pausado: no se ofrece a clientes", "Paused: not offered to customers"))}>{product.paused ? t("Reanudar", "Resume") : t("Pausar", "Pause")}</button>
            <button className={btnSoft} disabled={busy} onClick={() => setAsk(ask === "shrink" ? null : "shrink")}>{t("Se dañó / perdió 1", "1 damaged / lost")}</button>
          </div>
        )}
        {ask === "shrink" && (
          <div ref={askRef} className="space-y-2 rounded-2xl bg-amber-50 p-3">
            <label className="block text-sm font-bold text-amber-900" htmlFor="shrink-why">{t("¿Qué pasó con la pieza?", "What happened to the item?")}</label>
            <input id="shrink-why" className={input} placeholder={t("Ej. se rompió el cierre", "e.g. the zipper broke")} value={shrinkWhy} onChange={(e) => setShrinkWhy(e.target.value)} maxLength={200} />
            <div className="grid grid-cols-2 gap-2">
              <button className={btnSoft} disabled={busy} onClick={() => { setAsk(null); setShrinkWhy(""); }}>{t("Cancelar", "Cancel")}</button>
              <button className={btnDanger} disabled={busy || shrinkWhy.trim().length < 3} onClick={() => run(() => shrinkResaleProduct(product.id, 1, shrinkWhy.trim()), t("Listo: se descontó 1 pieza", "Done: 1 item removed"), () => { setAsk(null); setShrinkWhy(""); router.refresh(); })}>{t("Descontar 1 pieza", "Remove 1 item")}</button>
            </div>
          </div>
        )}
        {!product.soldOut && ask !== "delete" && <button className={btnDanger} disabled={busy} onClick={() => setAsk("delete")}>{t("Borrar producto", "Delete product")}</button>}
        {ask === "delete" && !deleted && (
          <div ref={askRef} className="space-y-2 rounded-2xl bg-red-50 p-3">
            <p className="text-sm font-black text-red-800">{t("¿Seguro que quieres borrar este producto?", "Delete this product for sure?")}</p>
            <p className="text-xs text-red-800">{product.quantityReserved > 0 ? t("Tiene un apartado activo: primero libéralo (arriba).", "It has an active hold: release it first (above).") : t("Deja de aparecer en tu lista y en el catálogo. Sus ventas y su historial se conservan.", "It stops showing in your list and catalog. Its sales and history are kept.")}</p>
            <div className="grid grid-cols-2 gap-2">
              <button className={btnSoft} disabled={busy} onClick={() => setAsk(null)}>{t("No, dejarlo", "No, keep it")}</button>
              <button className={btnDanger} disabled={busy || product.quantityReserved > 0} onClick={() => run(() => deleteResaleProduct(product.id), t("Producto borrado", "Product deleted"), () => { setDeleted(true); router.push("/portal/reventa?v=productos"); })}>{busy ? t("Borrando…", "Deleting…") : t("Sí, borrar", "Yes, delete")}</button>
            </div>
          </div>
        )}
        {deleted && <p className="rounded-2xl bg-emerald-50 p-3 text-sm font-black text-emerald-800">{t("Producto borrado. Regresando a tu lista…", "Product deleted. Going back to your list…")}</p>}
      </div>
    </details>
  );
}
