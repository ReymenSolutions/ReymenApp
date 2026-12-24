"use client";

import { ExtraCostsWarning } from "./ExtraCostsWarning";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { deleteResaleProduct, pauseResaleProduct, shrinkResaleProduct, updateResaleProduct } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CONDITION_LABEL, fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import { clearResaleDraftForProduct } from "./draft";
import { btnDanger, btnPrimary, btnSoft, card, input } from "./ui";
import { ResaleConflictNotice, useResaleConflict } from "./ResaleConflictNotice";
import { useUnsavedForm } from "./UnsavedChanges";
import { useFreshRefresh } from "./useFreshRefresh";

type P = { id: string; version: number; identificationConfirmed: boolean; title: string; brand: string | null; variant: string | null; condition: string; categoryKind: string; description: string | null; defects: string | null; accessories: string | null; unitCost: string | null; extraCosts: string; minProfitMxn: string | null; defaultMinProfit: string | null; quantityOnHand: number; quantityReserved: number; paused: boolean; soldOut: boolean };

const num = (v: string | null | undefined) => (v && v.trim() ? Number(String(v).replace(/[$,\s]/g, "")) : NaN);

/**
 * «Corregir datos» (sin castigo: cambiar estado o variante invalida la revisión de precio vigente) y, aparte,
 * «Más acciones» (pausar, merma y borrar). Ronda 8: al tocar costo, gastos o ganancia mínima se ve en vivo el piso
 * nuevo (costo + gastos + ganancia mínima) y el servidor lo aplica al guardar.
 */
type Props = { lang: Lang; product: P; approved: { listPrice: string; floorPrice: string } | null; openInquiries: number };

export function ProductEditor(props: Props) {
  const [editing, setEditing] = useState(false);
  const [reopenOnReview, setReopenOnReview] = useState<number | null>(null);
  const [snapshot, setSnapshot] = useState(props);
  if (!editing && snapshot !== props) setSnapshot(props);
  return <ProductEditorForm key={snapshot.product.version} {...snapshot} onDirty={setEditing} onReview={setReopenOnReview} openOnMount={reopenOnReview === snapshot.product.version} />;
}

function ProductEditorForm({ lang, product, approved, openInquiries, onDirty, onReview, openOnMount }: Props & {
  onDirty: (dirty: boolean) => void; onReview: (version: number) => void; openOnMount: boolean;
}) {
  const t = tr(lang);
  const router = useRouter();
  const refreshNow = useFreshRefresh();
  const [conflictLocation, setConflictLocation] = useState<"edit" | "actions">("edit");
  const [title, setTitle] = useState(product.title);
  const [initial] = useState({ brand: product.brand ?? "", variant: product.variant ?? "", description: product.description ?? "", defects: product.defects ?? "", accessories: product.accessories ?? "", unitCost: product.unitCost ?? "", minProfitMxn: product.minProfitMxn ?? "", quantity: String(product.quantityOnHand), condition: product.condition, extraCosts: product.extraCosts });
  const [f, setF] = useState(initial);
  const dirty = title !== product.title || JSON.stringify(f) !== JSON.stringify(initial);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  const leave = useUnsavedForm(dirty, saveEdits, () => { setTitle(product.title); setF(initial); });
  const details = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ kind: "delete" | "shrink"; version: number } | null>(null);
  const conflict = useResaleConflict((current, renderedVersion) => {
    setAsk(null);
    setF(initial);
    setTitle(product.title);
    if (conflictLocation === "edit" && current.kind === "product" && !current.deleted) onReview(renderedVersion);
    onDirty(false);
  });
  const [shrinkWhy, setShrinkWhy] = useState("");
  const [deleted, setDeleted] = useState(false);
  // La confirmación aparece donde ella la ve (antes quedaba abajo, fuera de pantalla).
  const askRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ask) askRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [ask]);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function run(fn: () => ReturnType<typeof pauseResaleProduct>, ok: string, then?: () => void) {
    setBusy(true);
    try { const r = await fn(); if ("conflict" in r) { setConflictLocation("actions"); conflict.show(r.conflict); return; } if (then) then(); await refreshNow(); toast.success(ok); } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); } finally { setBusy(false); }
  }

  async function removeProduct() {
    setBusy(true);
    try {
      if (!ask) return;
      const r = await deleteResaleProduct(product.id, ask.version);
      if ("conflict" in r) { setConflictLocation("actions"); conflict.show(r.conflict); return; }
      const cleared = clearResaleDraftForProduct(product.id);
      setDeleted(true);
      router.replace("/portal/reventa?v=productos");
      toast.success(cleared ? t("Producto borrado. También se quitó el borrador.", "Item deleted. Its draft was also cleared.") : t("Producto borrado", "Product deleted"));
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo borrar", "Could not delete"))); }
    finally { setBusy(false); }
  }

  // Piso automático en vivo: costo + gastos + ganancia mínima (la de esta pieza o la general).
  const cost = num(f.unitCost);
  const extra = f.extraCosts.trim() ? num(f.extraCosts) : 0;
  const minProfit = f.minProfitMxn.trim() ? num(f.minProfitMxn) : Number.isFinite(num(product.defaultMinProfit)) ? num(product.defaultMinProfit) : 0;
  const autoFloor = Number.isFinite(cost) && Number.isFinite(minProfit) ? cost + extra + minProfit : NaN;
  const costEdited = f.unitCost !== (product.unitCost ?? "") || f.extraCosts !== product.extraCosts || f.minProfitMxn !== (product.minProfitMxn ?? "");
  const floorNow = approved ? num(approved.floorPrice) : NaN;
  const listNow = approved ? num(approved.listPrice) : NaN;
  const round = (value: number) => Math.round(value * 100) / 100;
  const originalAutoFloor = round(num(product.unitCost) + num(product.extraCosts) + Number(product.minProfitMxn ?? product.defaultMinProfit ?? 0));
  const manualFloor = Boolean(approved && Number.isFinite(originalAutoFloor) && floorNow !== originalAutoFloor);
  const recalculatedFloor = round(autoFloor);
  const recalculate = Boolean(approved && costEdited && Number.isFinite(recalculatedFloor) &&
    recalculatedFloor !== floorNow && (!manualFloor || recalculatedFloor > floorNow));
  const canApplyFloor = recalculate && recalculatedFloor <= listNow && product.quantityOnHand > 0;
  const visibleFloor = !approved || canApplyFloor ? recalculatedFloor : floorNow;
  const manualPreview = Boolean(approved && visibleFloor !== recalculatedFloor);
  const floorProfit = round(visibleFloor - cost - extra);

  async function save(patch: Parameters<typeof updateResaleProduct>[1], version: number) {
    setBusy(true);
    try {
      const r = await updateResaleProduct(product.id, patch, version);
      if ("conflict" in r) {
        setConflictLocation("edit");
        const current = r.conflict;
        const stockChanged = current.kind === "product" && patch.quantity !== undefined
          && (current.quantity !== product.quantityOnHand || current.reserved !== product.quantityReserved);
        const canKeep = current.kind === "product" && !current.deleted && !stockChanged;
        conflict.show(
          current,
          canKeep ? (fresh) => void save(patch, fresh.version) : undefined,
          stockChanged ? t("Cambió el inventario. Elige «Ver nuevo» para revisar las piezas actuales antes de ajustar la cantidad.", "Stock changed. Choose “View new version” to review the current stock before adjusting the quantity.") : undefined,
        );
        return false;
      }
      conflict.clear();
      onDirty(false);
      const fc = r?.floorChange;
      // Ronda 13: primero la pantalla con el piso nuevo, después el aviso (nunca el aviso con el piso viejo).
      await refreshNow();
      if (fc?.applied) toast.success(t(`Guardado. El mínimo que aceptas pasó de ${fmtMoney(fc.from, lang)} a ${fmtMoney(fc.to, lang)}.`, `Saved. Your floor went from ${fmtMoney(fc.from, lang)} to ${fmtMoney(fc.to, lang)}.`));
      else if (fc && !fc.applied) toast.warning(t(`Guardado, pero el nuevo mínimo (${fmtMoney(fc.to, lang)}) quedaría arriba de tu precio (${fmtMoney(fc.listPrice, lang)}). Sube el precio en «Cambiar precio».`, `Saved, but your new floor (${fmtMoney(fc.to, lang)}) would be above your price (${fmtMoney(fc.listPrice, lang)}). Raise the price in “Change price”.`), { duration: 10_000 });
      else toast.success(t("Guardado", "Saved"));
      return true;
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); return false; }
    finally { setBusy(false); }
  }

  async function saveEdits() {
    return save({
      ...(title !== product.title ? { title } : {}),
      ...(f.brand !== (product.brand ?? "") ? { brand: f.brand || null } : {}),
      ...(f.variant !== (product.variant ?? "") ? { variant: f.variant || null } : {}),
      ...(!product.identificationConfirmed ? { identificationConfirmed: true } : {}),
      ...(f.condition !== product.condition ? { condition: f.condition as "DESCONOCIDO" } : {}),
      ...(f.description !== (product.description ?? "") ? { description: f.description || null } : {}),
      ...(f.accessories !== (product.accessories ?? "") ? { accessories: f.accessories || null } : {}),
      ...(f.defects !== (product.defects ?? "") ? { defects: f.defects || null } : {}),
      ...(f.unitCost !== (product.unitCost ?? "") ? { unitCost: f.unitCost || null } : {}),
      ...(f.extraCosts !== product.extraCosts ? { extraCosts: f.extraCosts || null } : {}),
      ...(f.minProfitMxn !== (product.minProfitMxn ?? "") ? { minProfitMxn: f.minProfitMxn.trim() || null } : {}),
      ...(f.quantity !== String(product.quantityOnHand) ? { quantity: Number(f.quantity), expectedQuantity: product.quantityOnHand } : {}),
    }, product.version);
  }

  const latest = conflict.notice?.current;
  const field = latest?.kind !== "product" ? undefined
    : latest.quantity !== product.quantityOnHand || latest.reserved !== product.quantityReserved ? "stock"
    : latest.description !== product.description ? "description"
    : latest.list !== (approved?.listPrice ?? null) || latest.floor !== (approved?.floorPrice ?? null) ? "price"
    : "product";
  const notice = <ResaleConflictNotice lang={lang} notice={conflict.notice} review={conflict.review} busy={busy || conflict.reviewing} field={field} />;

  return (
    <>
    <details ref={details} className={card} open={openOnMount || undefined}>
      <summary onClick={(event) => { if (details.current?.open && dirty) { event.preventDefault(); leave(() => { if (details.current) details.current.open = false; }); } }} className="cursor-pointer font-black">{t("Corregir datos", "Edit details")}</summary>
      <fieldset className="mt-3 min-w-0 space-y-2" disabled={busy || (conflictLocation === "edit" && Boolean(conflict.notice))}>
        <label className="block text-sm font-bold">{t("Qué es", "What it is")}<input className={input} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={140} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-bold">{t("Marca", "Brand")}<input className={input} value={f.brand} onChange={(e) => set("brand", e.target.value)} maxLength={80} /></label>
          <label className="block text-sm font-bold">{t("Color / talla", "Color / size")}<input className={input} value={f.variant} onChange={(e) => set("variant", e.target.value)} maxLength={120} /></label>
        </div>
        <label className="block text-sm font-bold">{t("Estado", "Condition")}
          <select className={input} value={f.condition} onChange={(e) => set("condition", e.target.value)}>{Object.keys(CONDITION_LABEL).map((c) => <option key={c} value={c}>{CONDITION_LABEL[c][lang]}</option>)}</select>
        </label>
        <label className="block text-sm font-bold">{t("Descripción", "Description")}<textarea className={input} aria-label={t("Descripción", "Description")} rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} /></label>
        <label className="block text-sm font-bold">{t("Incluye (accesorios)", "Includes (accessories)")}<input className={input} value={f.accessories} onChange={(e) => set("accessories", e.target.value)} maxLength={1000} /></label>
        <label className="block text-sm font-bold">{t("Detalles o defectos", "Flaws")}<input className={input} value={f.defects} onChange={(e) => set("defects", e.target.value)} maxLength={1000} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-bold">{t("Costo por pieza", "Cost per item")}<input className={input} inputMode="decimal" value={f.unitCost} onChange={(e) => set("unitCost", e.target.value)} /></label>
          <label className="block text-sm font-bold">{t("Gastos extra por pieza", "Extra costs per item")}<input className={input} inputMode="decimal" value={f.extraCosts} onChange={(e) => set("extraCosts", e.target.value)} /></label>
        </div>
        <ExtraCostsWarning cost={cost} extras={extra} lang={lang} />
        {!manualFloor && (
          <label className="block text-sm font-bold">{t("Ganancia mínima de esta pieza", "Minimum profit for this item")}<input className={input} inputMode="decimal" placeholder={product.defaultMinProfit ? t(`General: $${product.defaultMinProfit}`, `General: $${product.defaultMinProfit}`) : "$"} value={f.minProfitMxn} onChange={(e) => set("minProfitMxn", e.target.value)} /><span className="mt-0.5 block text-xs font-normal text-slate-500">{t("Vacío = usa la general.", "Empty = uses the general one.")}</span></label>
        )}
        {Number.isFinite(visibleFloor) && (
          <div className="rounded-xl bg-blue-50 p-2 text-sm" data-testid="auto-floor-preview">
            {manualFloor && <p className="font-bold">{t("Mínimo puesto a mano", "Manually set floor")}</p>}
            <p>{t("Mínimo que aceptas", "Lowest you accept (floor)")} <b>{fmtMoney(visibleFloor, lang)}</b></p>
            {Number.isFinite(cost) && approved && (
              <p className="text-xs">
                {manualFloor ? t("Ganancia con el mínimo que pusiste", "Implied profit at the floor") : t("Ganancia al vender al mínimo", "Profit at floor")}{" "}
                <b data-testid={manualFloor ? "manual-floor-profit" : undefined}>{fmtMoney(floorProfit, lang)}</b> · {t("ganancia al precio publicado", "profit at listing price")} {fmtMoney(round(listNow - cost - extra), lang)}
              </p>
            )}
            {manualFloor && <p className="text-xs text-slate-600">{t("Puedes ajustar este mínimo en «Cambiar precio».", "You can adjust this floor in “Change price”.")}</p>}
            {!manualPreview && Number.isFinite(recalculatedFloor) && <p className="text-xs text-slate-600">{t(`= costo ${fmtMoney(cost, lang)} + gastos ${fmtMoney(extra, lang)} + ganancia mínima ${fmtMoney(minProfit, lang)}`, `= cost ${fmtMoney(cost, lang)} + extras ${fmtMoney(extra, lang)} + min profit ${fmtMoney(minProfit, lang)}`)}</p>}
            {recalculate && recalculatedFloor > listNow && <p className="mt-1 font-bold text-red-700">{t(`El mínimo automático quedaría arriba de tu precio publicado (${fmtMoney(listNow, lang)}). Puedes ajustarlo en «Cambiar precio».`, `The automatic floor would be above your listing price (${fmtMoney(listNow, lang)}). You can adjust it in “Change price”.`)}</p>}
            {canApplyFloor && <p className="mt-1 font-bold text-blue-800">{t(`Al guardar, el mínimo que aceptas pasa de ${fmtMoney(floorNow, lang)} a ${fmtMoney(visibleFloor, lang)}.`, `On save, your floor goes from ${fmtMoney(floorNow, lang)} to ${fmtMoney(visibleFloor, lang)}.`)}</p>}
          </div>
        )}
        <label className="block text-sm font-bold">{t("Piezas que tienes", "Items on hand")}<input className={input} inputMode="numeric" value={f.quantity} onChange={(e) => set("quantity", e.target.value)} /></label>
        <button className={btnPrimary} disabled={busy || (conflictLocation === "edit" && Boolean(conflict.notice))} onClick={() => void saveEdits()}>{t("Guardar cambios", "Save changes")}</button>
      </fieldset>
      {conflictLocation === "edit" && notice}
    </details>

    {/* Pausar / merma / borrar solo tienen sentido si quedan piezas: un producto agotado se queda como historial. */}
    {!product.soldOut && (
      <details className={card} data-testid="more-actions">
        <summary className="cursor-pointer font-black">{t("Más acciones", "More actions")}</summary>
        {conflictLocation === "actions" && notice}
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button className={btnSoft} disabled={busy} onClick={() => run(() => pauseResaleProduct(product.id, !product.paused, product.version), product.paused ? t("Reanudado", "Resumed") : t("Pausado: no se ofrece a clientes", "Paused: not offered to customers"))}>{product.paused ? t("Reanudar", "Resume") : t("Pausar", "Pause")}</button>
            <button className={btnSoft} disabled={busy} onClick={() => setAsk(ask?.kind === "shrink" ? null : { kind: "shrink", version: product.version })}>{t("Se dañó / perdió 1", "1 damaged / lost")}</button>
          </div>
          {ask?.kind === "shrink" && (
            <div ref={askRef} className="space-y-2 rounded-2xl bg-amber-50 p-3">
              <label className="block text-sm font-bold text-amber-900" htmlFor="shrink-why">{t("¿Qué pasó con la pieza?", "What happened to the item?")}</label>
              <input id="shrink-why" className={input} placeholder={t("Ej. se rompió el cierre", "e.g. the zipper broke")} value={shrinkWhy} onChange={(e) => setShrinkWhy(e.target.value)} maxLength={200} />
              <div className="grid grid-cols-2 gap-2">
                <button className={btnSoft} disabled={busy} onClick={() => { setAsk(null); setShrinkWhy(""); }}>{t("Cancelar", "Cancel")}</button>
                <button className={btnDanger} disabled={busy || shrinkWhy.trim().length < 3} onClick={() => run(() => shrinkResaleProduct(product.id, 1, shrinkWhy.trim(), ask.version), t("Listo: se descontó 1 pieza", "Done: 1 item removed"), () => { setAsk(null); setShrinkWhy(""); })}>{t("Descontar 1 pieza", "Remove 1 item")}</button>
              </div>
            </div>
          )}
          {ask?.kind !== "delete" && <button className={btnDanger} disabled={busy} onClick={() => setAsk({ kind: "delete", version: product.version })}>{t("Borrar producto", "Delete product")}</button>}
          {ask?.kind === "delete" && !deleted && (
            <div ref={askRef} className="space-y-2 rounded-2xl bg-red-50 p-3">
              <p className="text-sm font-black text-red-800">{t("¿Seguro que quieres borrar este producto?", "Delete this product for sure?")}</p>
              {product.quantityReserved > 0 ? (
                <p className="text-xs text-red-800">{t("Tiene un apartado activo: primero libéralo (arriba).", "It has an active hold: release it first (above).")}</p>
              ) : (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-red-800">
                  <li>{t("Deja de aparecer en tu lista y en el catálogo. No se puede deshacer desde la app.", "It stops showing in your list and catalog. It can't be undone from the app.")}</li>
                  <li>{openInquiries > 0
                    ? t(`Sus ${openInquiries} interesada(s) pasan a «No compró» y su oportunidad en el CRM a «Perdido».`, `Its ${openInquiries} interested buyer(s) become “Didn't buy” and their CRM opportunity “Lost”.`)
                    : t("No tiene interesadas abiertas.", "It has no open interested buyers.")}</li>
                  <li>{t("Los contactos se quedan en tu CRM. Sus ventas y su historial se conservan.", "Contacts stay in your CRM. Its sales and history are kept.")}</li>
                </ul>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button className={btnSoft} disabled={busy} onClick={() => setAsk(null)}>{t("No, dejarlo", "No, keep it")}</button>
                <button className={btnDanger} disabled={busy || product.quantityReserved > 0} onClick={removeProduct}>{busy ? t("Borrando…", "Deleting…") : t("Sí, borrar", "Yes, delete")}</button>
              </div>
            </div>
          )}
          {deleted && <p className="rounded-2xl bg-emerald-50 p-3 text-sm font-black text-emerald-800">{t("Producto borrado. Regresando a tu lista…", "Product deleted. Going back to your list…")}</p>}
        </div>
      </details>
    )}
    </>
  );
}
