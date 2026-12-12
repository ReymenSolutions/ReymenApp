"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { tr, type Lang } from "@/lib/resale/labels";
import { uploadResalePhoto } from "./AddProductWizard";
import { photoErrorMessage } from "./compress-image";

const MAX = 8;

/**
 * Fotos del producto. Se pueden elegir varias a la vez (el iPhone muestra «Agregar»); cada una se reduce en el
 * celular antes de subirse. Funciona igual si el producto está disponible, apartado o vendido.
 */
export function PhotoStrip({ productId, photos, lang }: { productId: string; photos: { id: string; isCover: boolean }[]; lang: Lang }) {
  const t = tr(lang);
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const free = MAX - photos.length;

  async function upload(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    if (files.length > free) toast.message(t(`Solo caben ${free} foto(s) más; subo las primeras.`, `Only ${free} more photo(s) fit; uploading the first ones.`));
    const batch = files.slice(0, Math.max(0, free));
    let ok = 0;
    let lastError: unknown = null;
    setProgress({ done: 0, total: batch.length });
    for (const [i, f] of batch.entries()) {
      try { await uploadResalePhoto(productId, f); ok++; }
      catch (e) { lastError = e; }
      setProgress({ done: i + 1, total: batch.length });
    }
    setProgress(null);
    if (ok) toast.success(t(`${ok} foto(s) agregada(s)`, `${ok} photo(s) added`));
    if (lastError) toast.error(photoErrorMessage(lastError, lang));
    router.refresh();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/resale/photos/${id}`, { method: "DELETE" });
    setPick(null);
    if (res.ok) { toast.success(t("Foto borrada", "Photo deleted")); router.refresh(); } else toast.error(t("No se pudo borrar", "Could not delete"));
  }

  return (
    <div>
    <div className="flex gap-2 overflow-x-auto">
      {photos.map((p) => (
        <button key={p.id} type="button" onClick={() => setPick(pick === p.id ? null : p.id)} className={`h-28 w-28 shrink-0 overflow-hidden rounded-2xl bg-slate-100 ${pick === p.id ? "ring-4 ring-red-400" : ""}`} aria-pressed={pick === p.id}>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto privada servida por la API con sesión */}
          <img src={`/api/resale/photos/${p.id}?size=thumb`} alt="" className="h-full w-full object-cover" />
        </button>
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
