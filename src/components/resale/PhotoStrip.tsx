"use client";

import { useRef, useState } from "react";
import { Camera, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { tr, type Lang } from "@/lib/resale/labels";
import { uploadResalePhoto } from "./AddProductWizard";
import { compressImage, photoErrorMessage } from "./compress-image";
import { useFreshRefresh } from "./useFreshRefresh";

const MAX = 8;

/**
 * Fotos del producto. Se pueden elegir varias a la vez (el iPhone muestra «Agregar»); cada una se reduce en el
 * celular antes de subirse. En un producto sin piezas quedan solo como historial (no se agregan ni borran).
 */
export function PhotoStrip({ productId, photos, lang, readOnly = false }: { productId: string; photos: { id: string; isCover: boolean }[]; lang: Lang; readOnly?: boolean }) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  const ref = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  // Vista previa inmediata (blob local) mientras sube; si falla se queda con «Reintentar».
  const [local, setLocal] = useState<{ key: string; url: string; file: File; status: "subiendo" | "error"; error?: string }[]>([]);
  const free = readOnly ? 0 : MAX - photos.length - local.length;

  async function send(item: { key: string; file: File }) {
    setLocal((l) => l.map((x) => (x.key === item.key ? { ...x, status: "subiendo", error: undefined } : x)));
    try {
      await uploadResalePhoto(productId, item.file);
      setLocal((l) => l.filter((x) => x.key !== item.key));
      return true;
    } catch (e) {
      setLocal((l) => l.map((x) => (x.key === item.key ? { ...x, status: "error", error: photoErrorMessage(e, lang) } : x)));
      return false;
    }
  }

  async function upload(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    if (files.length > free) toast.message(t(`Solo caben ${free} foto(s) más; subo las primeras.`, `Only ${free} more photo(s) fit; uploading the first ones.`));
    const batch = files.slice(0, Math.max(0, free));
    setProgress({ done: 0, total: batch.length });
    const items = await Promise.all(batch.map(async (f, i) => {
      const file = await compressImage(f);
      return { key: `${Date.now()}-${i}`, url: URL.createObjectURL(file), file, status: "subiendo" as const };
    }));
    setLocal((l) => [...l, ...items]);
    let ok = 0;
    for (const [i, item] of items.entries()) {
      if (await send(item)) ok++;
      setProgress({ done: i + 1, total: items.length });
    }
    setProgress(null);
    await refreshNow();
    if (ok) toast.success(t(`${ok} foto(s) agregada(s)`, `${ok} photo(s) added`));
    if (ok < items.length) toast.error(t("Una foto no se guardó. Toca «Reintentar» sobre ella.", "A photo wasn't saved. Tap “Retry” on it."));
  }

  async function retry(key: string) {
    const item = local.find((x) => x.key === key);
    if (item && (await send(item))) { await refreshNow(); toast.success(t("Foto guardada", "Photo saved")); }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/resale/photos/${id}`, { method: "DELETE" });
    setPick(null);
    if (res.ok) { await refreshNow(); toast.success(t("Foto borrada", "Photo deleted")); } else toast.error(t("No se pudo borrar", "Could not delete"));
  }

  return (
    <div>
    <div className="flex gap-2 overflow-x-auto">
      {photos.map((p) => (
        <button key={p.id} type="button" disabled={readOnly} onClick={() => setPick(pick === p.id ? null : p.id)} className={`h-28 w-28 shrink-0 overflow-hidden rounded-2xl bg-slate-100 ${pick === p.id ? "ring-4 ring-red-400" : ""}`} aria-pressed={pick === p.id}>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto privada servida por la API con sesión */}
          <img src={`/api/resale/photos/${p.id}?size=thumb`} alt="" className="h-full w-full object-cover" />
        </button>
      ))}
      {local.map((x) => (
        <div key={x.key} className={`relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl bg-slate-100 ${x.status === "error" ? "ring-4 ring-red-400" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) */}
          <img src={x.url} alt="" className={`h-full w-full object-cover ${x.status === "subiendo" ? "opacity-60" : "opacity-40"}`} />
          {x.status === "subiendo"
            ? <span className="absolute inset-x-0 bottom-0 bg-white/85 py-1 text-center text-xs font-bold text-slate-700">{t("Subiendo…", "Uploading…")}</span>
            : (
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-1 text-center">
                <button type="button" onClick={() => retry(x.key)} className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-2 py-1 text-xs font-black text-white"><RotateCcw className="h-3.5 w-3.5" aria-hidden />{t("Reintentar", "Retry")}</button>
                <button type="button" onClick={() => setLocal((l) => l.filter((y) => y.key !== x.key))} className="rounded-xl bg-white/90 px-2 py-0.5 text-[11px] font-bold text-slate-700">{t("Quitar", "Remove")}</button>
              </span>
            )}
        </div>
      ))}
      {free > 0 && (
        <button type="button" disabled={Boolean(progress)} onClick={() => ref.current?.click()} className="grid h-28 w-28 shrink-0 place-items-center rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50 px-1 text-center text-sm font-bold text-blue-800">
          {progress ? (
            <span>{t(`Subiendo ${progress.done + (progress.done < progress.total ? 1 : 0)} de ${progress.total}…`, `Uploading ${progress.done + (progress.done < progress.total ? 1 : 0)} of ${progress.total}…`)}</span>
          ) : (
            <span className="flex flex-col items-center gap-1"><Camera className="h-8 w-8" aria-hidden />{t("Agregar fotos", "Add photos")}</span>
          )}
        </button>
      )}
      <input ref={ref} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
    </div>
    {pick && (
      <div className="mt-2 flex gap-2">
        <button type="button" className="flex-1 rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-700" onClick={() => setPick(null)}>{t("Cancelar", "Cancel")}</button>
        <button type="button" className="flex-1 rounded-xl bg-red-600 px-3 py-2 text-sm font-black text-white" onClick={() => remove(pick)}>{t("Borrar esta foto", "Delete this photo")}</button>
      </div>
    )}
    </div>
  );
}
