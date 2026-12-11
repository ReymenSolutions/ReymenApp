"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { tr, type Lang } from "@/lib/resale/labels";
import { uploadResalePhoto } from "./AddProductWizard";

export function PhotoStrip({ productId, photos, lang }: { productId: string; photos: { id: string; isCover: boolean }[]; lang: Lang }) {
  const t = tr(lang);
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try { await uploadResalePhoto(productId, file); router.refresh(); }
    catch (e) { toast.error(e instanceof Error && e.message === "photo_limit" ? t("Máximo 8 fotos", "Max 8 photos") : t("No se pudo subir la foto", "Could not upload photo")); }
    finally { setBusy(false); }
  }
  async function remove(id: string) {
    if (!window.confirm(t("¿Borrar esta foto?", "Delete this photo?"))) return;
    const res = await fetch(`/api/resale/photos/${id}`, { method: "DELETE" });
    if (res.ok) router.refresh(); else toast.error(t("No se pudo borrar", "Could not delete"));
  }
  return (
    <div className="flex gap-2 overflow-x-auto">
      {photos.map((p) => (
        <button key={p.id} type="button" onClick={() => remove(p.id)} className="h-28 w-28 shrink-0 overflow-hidden rounded-2xl bg-slate-100" title={t("Tocar para borrar", "Tap to delete")}>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto privada servida por la API con sesión */}
          <img src={`/api/resale/photos/${p.id}?size=thumb`} alt="" className="h-full w-full object-cover" />
        </button>
      ))}
      {photos.length < 8 && (
        <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="grid h-28 w-28 shrink-0 place-items-center rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50 text-sm font-bold text-[#0b3b8f]">
          {busy ? "…" : <span className="flex flex-col items-center gap-1"><Camera className="h-8 w-8" aria-hidden />{t("Agregar foto", "Add photo")}</span>}
        </button>
      )}
      <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
    </div>
  );
}
