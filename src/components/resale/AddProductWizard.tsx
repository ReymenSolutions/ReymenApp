"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { createResaleProduct } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CONDITION_LABEL, fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import { cn } from "@/lib/utils";
import { bigInput, btnPrimary, btnSoft, card, input } from "./ui";

const CONDITIONS = ["NUEVO_CON_ETIQUETA", "NUEVO_SIN_ETIQUETA", "USADO_EXCELENTE", "USADO_BUENO", "CON_DEFECTO"] as const;

export async function uploadResalePhoto(productId: string, file: File) {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`/api/resale/products/${productId}/photos`, { method: "POST", body });
  if (!res.ok) throw new Error(res.status === 413 ? "photo_too_large" : res.status === 422 ? "photo_limit" : "photo_failed");
}

/**
 * Alta en 3 pasos (meta: < 60 s): foto → qué es → costo y cantidad. La identificación por foto con IA aún no
 * existe (la pasarela de IA no acepta imágenes): la usuaria escribe qué es y lo confirma; no se finge.
 */
export function AddProductWizard({ lang, defaultMinProfit }: { lang: Lang; defaultMinProfit: string | null }) {
  const t = tr(lang);
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [brand, setBrand] = useState("");
  const [variant, setVariant] = useState("");
  const [condition, setCondition] = useState<(typeof CONDITIONS)[number] | null>(null);
  const [fashion, setFashion] = useState(true);
  const [cost, setCost] = useState("");
  const [qty, setQty] = useState(1);
  const [minProfit, setMinProfit] = useState("");
  const [busy, setBusy] = useState(false);

  function pick(f: File | undefined) {
    if (!f) return;
    setPhoto(f);
    setPreview(URL.createObjectURL(f));
    setStep(1);
  }

  async function save() {
    setBusy(true);
    try {
      const { id } = await createResaleProduct({ title, brand: brand || null, variant: variant || null, condition: condition ?? "DESCONOCIDO", categoryKind: fashion ? "MODA_MARCA" : "ESTABLE", unitCost: cost || null, minProfitMxn: minProfit.trim() || null, quantity: qty, identificationConfirmed: true });
      if (photo) {
        try { await uploadResalePhoto(id, photo); }
        catch { toast.error(t("El producto se guardó, pero la foto no. Súbela desde la ficha.", "Product saved, but the photo failed. Upload it from the product page.")); }
      }
      toast.success(t("Producto guardado", "Product saved"));
      router.push(`/portal/reventa/producto/${id}#precio`);
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar", "Could not save"))); setBusy(false); }
  }

  return (
    <div className="space-y-3.5">
      <div className="flex gap-2">{[0, 1, 2].map((i) => <i key={i} className={cn("h-2 flex-1 rounded-full", i <= step ? "bg-blue-600" : "bg-slate-200")} />)}</div>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />

      {step === 0 && (
        <>
          <button type="button" onClick={() => fileRef.current?.click()} className="grid h-64 w-full place-items-center rounded-3xl border-2 border-dashed border-blue-300 bg-gradient-to-br from-blue-100 to-orange-50 p-6 text-center">
            <span className="flex flex-col items-center"><Camera className="h-16 w-16 text-blue-600" aria-hidden strokeWidth={1.8} /><span className="mt-2 block text-xl font-black">{t("Tomar foto del producto", "Take a product photo")}</span></span>
          </button>
          <button className={btnSoft} onClick={() => setStep(1)}>{t("Sin foto por ahora", "No photo for now")}</button>
        </>
      )}

      {step === 1 && (
        <div className={card}>
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:)
            <img src={preview} alt="" className="mb-3 h-40 w-full rounded-2xl object-cover" />
          )}
          <p className="text-2xl font-black leading-tight">{t("¿Qué es?", "What is it?")}</p>
          <p className="mb-3 text-sm text-slate-500">{t("Escríbelo como lo buscaría un cliente.", "Write it as a buyer would search for it.")}</p>
          <input className={input} placeholder={t("Ej. Bolsa Coach Nolita 19", "e.g. Coach Nolita 19 bag")} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} autoFocus />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <input className={input} placeholder={t("Marca", "Brand")} value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} />
            <input className={input} placeholder={t("Color / talla", "Color / size")} value={variant} onChange={(e) => setVariant(e.target.value)} maxLength={120} />
          </div>
          <p className="mt-4 font-black">{t("¿En qué estado está?", "Condition?")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {CONDITIONS.map((c) => <button key={c} type="button" onClick={() => setCondition(c)} className={cn("rounded-full border px-3 py-2 text-sm font-bold", condition === c ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 bg-white")}>{CONDITION_LABEL[c][lang]}</button>)}
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={fashion} onChange={(e) => setFashion(e.target.checked)} className="h-5 w-5" />{t("Es ropa, bolsa o accesorio de marca (los precios cambian rápido)", "Branded fashion item (prices change fast)")}</label>
          <button className={`${btnPrimary} mt-4`} disabled={title.trim().length < 2 || !condition} onClick={() => setStep(2)}>{t("Sí, es eso · Continuar", "Yes, that's it · Continue")}</button>
        </div>
      )}

      {step === 2 && (
        <div className={card}>
          <p className="text-2xl font-black leading-tight">{t("¿Cuánto te costó?", "How much did it cost you?")}</p>
          <p className="mb-3 text-sm text-slate-500">{t("Solo tú lo ves. Nunca aparece en publicaciones ni respuestas.", "Only you see it. Never shown in listings or replies.")}</p>
          <input className={bigInput} inputMode="decimal" placeholder="$0" value={cost} onChange={(e) => setCost(e.target.value)} autoFocus />
          <p className="mt-4 font-black">{t("¿Cuántas tienes?", "How many do you have?")}</p>
          <div className="mt-2 flex items-center justify-center gap-4">
            <button className="h-12 w-12 rounded-2xl bg-slate-100 text-2xl font-black" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
            <span className="w-12 text-center text-3xl font-black">{qty}</span>
            <button className="h-12 w-12 rounded-2xl bg-slate-100 text-2xl font-black" onClick={() => setQty((q) => Math.min(999, q + 1))}>+</button>
          </div>
          <p className="mt-4 font-black">{t("¿Cuánto quieres ganar como mínimo con esta pieza?", "Minimum profit for this item?")}</p>
          <p className="text-sm text-slate-500">{defaultMinProfit ? t(`Si lo dejas vacío se usa tu ganancia general (${fmtMoney(defaultMinProfit, lang)}).`, `Leave empty to use your general minimum (${fmtMoney(defaultMinProfit, lang)}).`) : t("Opcional. Si lo dejas vacío se usa la ganancia general de Ajustes.", "Optional. Leave empty to use the general minimum from Settings.")}</p>
          <input className={`${input} mt-2 text-center`} inputMode="decimal" placeholder={defaultMinProfit ? fmtMoney(defaultMinProfit, lang) : "$"} value={minProfit} onChange={(e) => setMinProfit(e.target.value)} />
          <button className={`${btnPrimary} mt-4`} disabled={busy || !cost.trim()} onClick={save}>{busy ? t("Guardando…", "Saving…") : t("Guardar y ver precio", "Save and see price")}</button>
          <button className={`${btnSoft} mt-2`} onClick={() => setStep(1)}>{t("Atrás", "Back")}</button>
        </div>
      )}
    </div>
  );
}
