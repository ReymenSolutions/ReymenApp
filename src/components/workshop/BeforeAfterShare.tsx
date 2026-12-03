"use client";

import { useEffect, useState } from "react";

type Photo = { id: string; phase: "RECEPCION" | "PROCESO" | "ENTREGA" };
const MAX = 8;

/** Elige fotos de la orden, agrega descripciones y genera el PDF «Antes y después» para el cliente. */
export function BeforeAfterShare({ orderId, folio, photos, es }: { orderId: string; folio: string; photos: Photo[]; es: boolean }) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [lang, setLang] = useState<"es" | "en">(es ? "es" : "en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<{ url: string; blob: Blob; name: string } | null>(null);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);

  const ids = photos.map((p) => p.id).filter((id) => id in picked);
  const label = (p: Photo) => p.phase === "RECEPCION" ? (es ? "Antes" : "Before") : p.phase === "ENTREGA" ? (es ? "Después" : "After") : (es ? "Proceso" : "In progress");
  function toggle(id: string) {
    setFile(null);
    setPicked((cur) => {
      const next = { ...cur };
      if (id in next) delete next[id]; else if (Object.keys(next).length < MAX) next[id] = "";
      return next;
    });
  }
  async function generate() {
    setBusy(true); setError(""); setFile(null);
    try {
      const res = await fetch(`/api/workshop/orders/${orderId}/before-after`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lang, photos: ids.map((id) => ({ id, caption: picked[id].trim() })) }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const name = `${folio}-${lang === "es" ? "antes-despues" : "before-after"}.pdf`.replace(/[^\w.-]+/g, "-");
      setFile({ url: URL.createObjectURL(blob), blob, name });
    } catch (e) {
      setError(String((e as Error).message) === "429"
        ? (es ? "Generaste muchos documentos en poco tiempo. Intenta más tarde." : "Too many documents in a short time. Try again later.")
        : (es ? "No se pudo generar el documento. Revisa las fotos e intenta de nuevo." : "Could not create the document. Check the photos and try again."));
    } finally { setBusy(false); }
  }
  async function share() {
    if (!file) return;
    const pdf = new File([file.blob], file.name, { type: "application/pdf" });
    const text = es ? `Antes y después del servicio · ${folio}` : `Service before and after · ${folio}`;
    if (navigator.canShare?.({ files: [pdf] })) {
      try { await navigator.share({ files: [pdf], title: file.name, text }); return; } catch { return; }
    }
    // En computadora: se descarga el PDF y se abre WhatsApp para adjuntarlo.
    const a = document.createElement("a"); a.href = file.url; a.download = file.name; a.click();
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  if (!photos.length) return null;
  return (
    <details className="my-2 rounded border border-slate-200 p-3">
      <summary className="cursor-pointer text-sm font-semibold">{es ? "Compartir antes y después" : "Share before and after"}</summary>
      <p className="mt-2 text-xs text-slate-600">{es ? `Elige hasta ${MAX} fotos y escribe una descripción breve. El documento se crea al momento; las fotos originales siguen privadas.` : `Pick up to ${MAX} photos and add a short description. The document is created on the spot; original photos stay private.`}</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {photos.map((p) => {
          const on = p.id in picked;
          return (
            <li key={p.id} className={`rounded border p-2 ${on ? "border-red-600" : "border-slate-200"}`}>
              <label className="flex cursor-pointer items-start gap-2">
                <input type="checkbox" checked={on} onChange={() => toggle(p.id)} disabled={!on && ids.length >= MAX} className="mt-1" />
                {/* eslint-disable-next-line @next/next/no-img-element -- foto privada servida por la API con sesión */}
                <img src={`/api/workshop/photos/${p.id}?size=thumb`} alt="" loading="lazy" className="h-24 w-32 rounded object-cover" />
                <span className="text-xs font-semibold">{label(p)}</span>
              </label>
              {on && <input value={picked[p.id]} maxLength={160} onChange={(e) => { setFile(null); setPicked((c) => ({ ...c, [p.id]: e.target.value })); }}
                placeholder={es ? "Descripción (opcional)" : "Description (optional)"} aria-label={es ? "Descripción de la foto" : "Photo description"}
                className="mt-2 w-full rounded border border-slate-300 px-2 py-1 text-sm" />}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-xs">{es ? "Idioma del documento" : "Document language"}{" "}
          <select value={lang} onChange={(e) => { setFile(null); setLang(e.target.value as "es" | "en"); }} className="rounded border border-slate-300 px-1 py-1 text-sm">
            <option value="es">Español</option><option value="en">English</option>
          </select>
        </label>
        <button type="button" onClick={generate} disabled={!ids.length || busy} className="rounded-md bg-[#245A9F] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? (es ? "Generando…" : "Generating…") : (es ? `Generar PDF (${ids.length})` : `Create PDF (${ids.length})`)}
        </button>
        {file && <>
          <a href={file.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-blue-800 underline">{es ? "Revisar" : "Review"}</a>
          <a href={file.url} download={file.name} className="text-sm font-semibold text-blue-800 underline">{es ? "Descargar" : "Download"}</a>
          <button type="button" onClick={share} className="rounded-md bg-[#25D366] px-3 py-2 text-sm font-semibold text-white">{es ? "Compartir por WhatsApp" : "Share on WhatsApp"}</button>
        </>}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
    </details>
  );
}
