"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Camera, CircleAlert, CircleCheck, Copy, ExternalLink, Link2, RefreshCw, Sparkles } from "lucide-react";
import { approveResalePrice, createResaleProduct, generateResaleDescription, readResalePriceFromLink, researchResalePrice } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CONDITION_LABEL, FLAG_LABEL, fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import { cn } from "@/lib/utils";
import { bigInput, btnPrimary, btnSecondary, btnSoft, card, input } from "./ui";
import { compressImage, photoErrorMessage } from "./compress-image";

const CONDITIONS = ["NUEVO_CON_ETIQUETA", "NUEVO_SIN_ETIQUETA", "USADO_EXCELENTE", "USADO_BUENO", "CON_DEFECTO"] as const;
const REASONS = [
  { es: "Conozco el mercado", en: "I know the market" },
  { es: "Precio de tienda confirmado", en: "Store price confirmed" },
  { es: "Quiero venderla rápido", en: "I want to sell it fast" },
  { es: "Pieza difícil de conseguir", en: "Hard-to-find item" },
];

function Question({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="mb-3">
      <p className="text-2xl font-black leading-tight">{children}</p>
      {hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}
    </div>
  );
}

/** Sube una foto ya reducida en el celular (ver compress-image.ts). */
export async function uploadResalePhoto(productId: string, file: File) {
  const small = await compressImage(file);
  const body = new FormData();
  body.append("file", small);
  const res = await fetch(`/api/resale/products/${productId}/photos`, { method: "POST", body });
  if (!res.ok) throw new Error(res.status === 413 ? "photo_too_large" : res.status === 422 ? "photo_limit" : res.status === 400 ? "photo_unsupported" : "photo_failed");
}

type Calc = Awaited<ReturnType<typeof researchResalePrice>>;
type Step = "foto" | "nombre" | "estado" | "costo" | "cantidad" | "ganancia" | "nueva" | "precio" | "otroPrecio" | "publicar";
const ORDER: Step[] = ["foto", "nombre", "estado", "costo", "cantidad", "ganancia", "nueva", "precio", "publicar"];
const num = (v: string | null | undefined) => (v ? Number(String(v).replace(/[$,\s]/g, "")) : NaN);

/**
 * Alta guiada: una pregunta por pantalla, desde la foto hasta dejar el producto listo para publicar.
 * Foto → qué es → estado → costo → cantidad → ganancia mínima (opcional) → [se guarda] → precio de nueva
 * (link o escrito) → precio sugerido → publicar (descripción). La identificación por foto con IA aún no existe.
 */
export function AddProductWizard({ lang, defaultMinProfit }: { lang: Lang; defaultMinProfit: string | null }) {
  const t = tr(lang);
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("foto");
  const [busy, setBusy] = useState(false);
  // Datos del producto
  const [photos, setPhotos] = useState<File[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [brand, setBrand] = useState("");
  const [variant, setVariant] = useState("");
  const [showExtra, setShowExtra] = useState(false);
  const [condition, setCondition] = useState<(typeof CONDITIONS)[number] | null>(null);
  const [cost, setCost] = useState("");
  const [qty, setQty] = useState(1);
  const [minProfit, setMinProfit] = useState("");
  const [productId, setProductId] = useState<string | null>(null);
  // Precio
  const [link, setLink] = useState("");
  const [found, setFound] = useState<{ price: number; host: string; title: string | null } | null>(null);
  const [newPrice, setNewPrice] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [calc, setCalc] = useState<Calc | null>(null);
  const [myList, setMyList] = useState("");
  const [myFloor, setMyFloor] = useState("");
  const [reason, setReason] = useState("");
  const [scarcity, setScarcity] = useState("");
  const [approved, setApproved] = useState<{ list: string; floor: string } | null>(null);
  // Publicar
  const [desc, setDesc] = useState<{ text: string; source: "IA" | "PLANTILLA" } | null>(null);
  const [variantN, setVariantN] = useState(0);

  const progress = Math.max(0, ORDER.indexOf(step === "otroPrecio" ? "precio" : step));
  const go = (s: Step) => { setStep(s); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const back = () => {
    const prev: Partial<Record<Step, Step>> = { nombre: "foto", estado: "nombre", costo: "estado", cantidad: "costo", ganancia: "cantidad", precio: "nueva", otroPrecio: "precio" };
    if (prev[step]) go(prev[step]!);
  };
  const costNum = num(cost);

  async function pick(list: FileList | null) {
    const files = Array.from(list ?? []).slice(0, 8);
    if (!files.length) return;
    setBusy(true);
    // Se reducen aquí mismo: la vista previa ya es JPEG (las HEIC del iPhone a veces no se dibujan).
    const small = await Promise.all(files.map((f) => compressImage(f)));
    setPhotos(small);
    setPreview(URL.createObjectURL(small[0]));
    setBusy(false);
    go("nombre");
  }

  async function saveProduct(profit: string) {
    setBusy(true);
    try {
      const { id } = await createResaleProduct({
        title, brand: brand || null, variant: variant || null, condition: condition ?? "DESCONOCIDO",
        categoryKind: brand.trim() ? "MODA_MARCA" : "ESTABLE", unitCost: cost || null, minProfitMxn: profit.trim() || null, quantity: qty, identificationConfirmed: true,
      });
      setProductId(id);
      let failed: unknown = null;
      for (const f of photos) {
        try { await uploadResalePhoto(id, f); } catch (e) { failed = e; }
      }
      if (failed) toast.error(`${t("El producto se guardó, pero una foto no.", "Product saved, but a photo failed.")} ${photoErrorMessage(failed, lang)}`);
      go("nueva");
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar", "Could not save"))); }
    finally { setBusy(false); }
  }

  async function readLink() {
    setBusy(true);
    setLinkError(null);
    setFound(null);
    try {
      const r = await readResalePriceFromLink(link);
      if (r.ok) {
        setFound({ price: r.result.price, host: r.result.host, title: r.result.title });
        setNewPrice(String(r.result.price));
      } else {
        setLinkError(r.error === "SIN_PRECIO" ? t("Abrí la página pero no encontré el precio. Escríbelo abajo.", "I opened the page but couldn't find the price. Type it below.") : r.error === "URL_INVALIDA" ? t("Ese enlace no es válido. Debe empezar con https://", "That link isn't valid. It must start with https://") : t("No pude abrir esa página. Escribe el precio abajo.", "I couldn't open that page. Type the price below."));
      }
    } catch (e) { setLinkError(getErrorMessage(e, t("No se pudo leer el enlace", "Couldn't read the link"))); }
    finally { setBusy(false); }
  }

  async function calculate() {
    if (!productId) return;
    setBusy(true);
    try {
      const host = found?.host ?? (() => { try { return new URL(link).hostname; } catch { return null; } })();
      const r = await researchResalePrice(productId, [{
        sourceType: link.trim() ? "TIENDA_OFICIAL" : "USUARIO",
        sourceName: host ?? t("Precio que yo sé", "Price I know"),
        sourceUrl: link.trim() || null,
        observedPrice: newPrice,
        condition: "NUEVO_CON_ETIQUETA",
      }]);
      setCalc(r);
      setMyList(r.suggestedListPrice ?? "");
      setMyFloor(r.suggestedFloorPrice ?? r.profitableFloor ?? cost);
      go("precio");
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo calcular", "Could not calculate"))); }
    finally { setBusy(false); }
  }

  async function approve(list: string, floor: string) {
    if (!productId) return;
    setBusy(true);
    try {
      // Tocar «Usar este precio» o «Guardar precio» es la confirmación explícita de la usuaria.
      await approveResalePrice(productId, { listPrice: list, floorPrice: floor, steps: [], overrideReason: reason || null, scarcityNote: scarcity || null, confirmedManual: true });
      setApproved({ list, floor });
      go("publicar");
      void generate(0);
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar el precio", "Could not save the price"))); }
    finally { setBusy(false); }
  }

  async function generate(v: number) {
    if (!productId) return;
    try {
      const r = await generateResaleDescription(productId, v);
      setDesc(r);
      setVariantN(v + 1);
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo generar", "Could not generate"))); }
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast.success(t("Copiado", "Copied")); } catch { toast.error(t("No se pudo copiar", "Could not copy")); }
  }

  const canGoBack = !["foto", "nueva", "publicar"].includes(step);

  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-2">
        {canGoBack && <button type="button" onClick={back} aria-label={t("Atrás", "Back")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-slate-700 ring-1 ring-slate-200"><ArrowLeft className="h-4 w-4" aria-hidden /></button>}
        <div className="flex flex-1 gap-1.5">{ORDER.map((s, i) => <i key={s} className={cn("h-2 flex-1 rounded-full", i <= progress ? "bg-blue-600" : "bg-slate-200")} />)}</div>
      </div>
      <p className="text-xs font-bold text-slate-500">{t(`Paso ${progress + 1} de ${ORDER.length}`, `Step ${progress + 1} of ${ORDER.length}`)}</p>
      {/* Sin «capture»: el celular deja elegir entre tomar foto o escoger de la galería. */}
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />

      {step === "foto" && (
        <>
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="grid h-64 w-full place-items-center rounded-3xl border-2 border-dashed border-blue-300 bg-gradient-to-br from-blue-100 to-orange-50 p-6 text-center">
            <span className="flex flex-col items-center"><Camera className="h-16 w-16 text-blue-600" aria-hidden strokeWidth={1.8} /><span className="mt-2 block text-xl font-black">{t("Toma o elige una foto", "Take or choose a photo")}</span><span className="mt-1 block text-sm text-slate-600">{busy ? t("Preparando fotos…", "Preparing photos…") : t("Cámara o galería. Puedes elegir varias y tocar «Agregar».", "Camera or gallery. You can pick several and tap “Add”.")}</span></span>
          </button>
          <button className={btnSoft} onClick={() => go("nombre")}>{t("Sin foto por ahora", "No photo for now")}</button>
        </>
      )}

      {step === "nombre" && (
        <div className={card}>
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:)
            <img src={preview} alt="" className="mb-3 h-40 w-full rounded-2xl object-cover" onError={() => setPreview(null)} />
          )}
          {photos.length > 1 && <p className="-mt-2 mb-2 text-xs font-bold text-slate-500">{t(`${photos.length} fotos`, `${photos.length} photos`)}</p>}
          <Question hint={t("Escríbelo como lo buscaría un cliente.", "Write it as a buyer would search for it.")}>{t("¿Qué es?", "What is it?")}</Question>
          <input className={input} placeholder={t("Ej. Bolsa Coach Nolita 19", "e.g. Coach Nolita 19 bag")} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} autoFocus />
          {!showExtra ? (
            <button type="button" className="mt-3 text-sm font-bold text-blue-600" onClick={() => setShowExtra(true)}>+ {t("Agregar marca o color (opcional)", "Add brand or color (optional)")}</button>
          ) : (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input className={input} placeholder={t("Marca", "Brand")} value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} />
              <input className={input} placeholder={t("Color / talla", "Color / size")} value={variant} onChange={(e) => setVariant(e.target.value)} maxLength={120} />
            </div>
          )}
          <button className={`${btnPrimary} mt-4`} disabled={title.trim().length < 2} onClick={() => go("estado")}>{t("Continuar", "Continue")}</button>
        </div>
      )}

      {step === "estado" && (
        <div className={card}>
          <Question>{t("¿En qué estado está?", "What condition is it in?")}</Question>
          <div className="space-y-2">
            {CONDITIONS.map((c) => (
              <button key={c} type="button" onClick={() => { setCondition(c); go("costo"); }} className={cn("w-full rounded-2xl border-2 px-4 py-3.5 text-left text-lg font-bold", condition === c ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 bg-white")}>{CONDITION_LABEL[c][lang]}</button>
            ))}
          </div>
        </div>
      )}

      {step === "costo" && (
        <div className={card}>
          <Question hint={t("Solo tú lo ves. Nunca aparece en publicaciones ni respuestas.", "Only you see it. Never shown in listings or replies.")}>{t("¿Cuánto te costó?", "How much did it cost you?")}</Question>
          <input className={bigInput} inputMode="decimal" placeholder="$0" value={cost} onChange={(e) => setCost(e.target.value)} autoFocus />
          <button className={`${btnPrimary} mt-4`} disabled={!(costNum > 0)} onClick={() => go("cantidad")}>{t("Continuar", "Continue")}</button>
        </div>
      )}

      {step === "cantidad" && (
        <div className={card}>
          <Question>{t("¿Cuántas tienes?", "How many do you have?")}</Question>
          <div className="flex items-center justify-center gap-5 py-2">
            <button className="h-14 w-14 rounded-2xl bg-slate-100 text-3xl font-black ring-1 ring-slate-200" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label={t("Menos", "Less")}>−</button>
            <span className="w-16 text-center text-4xl font-black">{qty}</span>
            <button className="h-14 w-14 rounded-2xl bg-slate-100 text-3xl font-black ring-1 ring-slate-200" onClick={() => setQty((q) => Math.min(999, q + 1))} aria-label={t("Más", "More")}>+</button>
          </div>
          <button className={`${btnPrimary} mt-4`} onClick={() => go("ganancia")}>{t("Continuar", "Continue")}</button>
        </div>
      )}

      {step === "ganancia" && (
        <div className={card}>
          <Question hint={t("Es lo menos que quieres ganarle. Con eso Reymen calcula lo menos que debes aceptar. Si no tienes un mínimo, salta este paso: nunca te dejará vender por debajo de lo que te costó.", "The least you want to make on it. Reymen uses it to calculate the lowest you should accept. No minimum? Skip: it will never let you sell below your cost.")}>{t("¿Cuánto quieres ganar como mínimo con esta pieza?", "Minimum profit for this item?")}</Question>
          <input className={bigInput} inputMode="decimal" placeholder={defaultMinProfit ? fmtMoney(defaultMinProfit, lang) : "$0"} value={minProfit} onChange={(e) => setMinProfit(e.target.value)} />
          <button className={`${btnPrimary} mt-4`} disabled={busy || !minProfit.trim()} onClick={() => saveProduct(minProfit)}>{busy ? t("Guardando…", "Saving…") : t("Guardar y seguir", "Save and continue")}</button>
          <button className={`${btnSoft} mt-2`} disabled={busy} onClick={() => { setMinProfit(""); void saveProduct(""); }}>{t("Omitir", "Skip")}</button>
          <p className="mt-1 text-center text-xs text-slate-500">{defaultMinProfit ? t(`Al omitir se usa tu ganancia general (${fmtMoney(defaultMinProfit, lang)}).`, `Skipping uses your general minimum (${fmtMoney(defaultMinProfit, lang)}).`) : t("Al omitir, Reymen solo cuida que no vendas por debajo de tu costo.", "If you skip, Reymen only makes sure you don't sell below cost.")}</p>
        </div>
      )}

      {step === "nueva" && (
        <div className={card}>
          <p className="mb-3 flex items-center gap-1.5 text-sm font-bold text-emerald-700"><CircleCheck className="h-4 w-4" aria-hidden />{t("Producto guardado", "Product saved")}</p>
          <Question hint={t("Pega el enlace de la tienda (Coach, Liverpool, Amazon…) y Reymen lee el precio. O escríbelo si ya lo sabes.", "Paste the store link (Coach, Liverpool, Amazon…) and Reymen reads the price. Or type it if you know it.")}>{t("¿Cuánto cuesta nueva?", "How much does it cost new?")}</Question>
          <div className="flex gap-2">
            <input className={`${input} text-base`} inputMode="url" placeholder="https://…" value={link} onChange={(e) => { setLink(e.target.value); setFound(null); setLinkError(null); }} />
            <button type="button" className="shrink-0 rounded-2xl bg-blue-50 px-3 text-sm font-black text-blue-800 ring-1 ring-blue-200 disabled:opacity-50" disabled={busy || !link.trim()} onClick={readLink}><Link2 className="mx-auto h-4 w-4" aria-hidden />{t("Leer", "Read")}</button>
          </div>
          {found && <p className="mt-2 rounded-xl bg-emerald-50 p-2 text-sm"><b>{t(`Encontré ${fmtMoney(found.price, lang)}`, `Found ${fmtMoney(found.price, lang)}`)}</b> {t("en", "on")} {found.host}{found.title ? ` · ${found.title}` : ""}. {t("Revisa que sea el mismo producto.", "Check it's the same product.")}</p>}
          {linkError && <p className="mt-2 flex gap-1.5 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-800"><CircleAlert className="h-4 w-4 shrink-0" aria-hidden />{linkError}</p>}
          <p className="mt-4 text-sm font-bold">{t("Precio de nueva", "New price")}</p>
          <input className={bigInput} inputMode="decimal" placeholder="$0" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} />
          {Number.isFinite(num(newPrice)) && num(newPrice) > 0 && costNum > 0 && num(newPrice) < costNum * 0.5 && <p className="mt-2 text-sm font-bold text-amber-800">{FLAG_LABEL.PRECIO_SOSPECHOSO[lang]}</p>}
          <button className={`${btnPrimary} mt-4`} disabled={busy || !(num(newPrice) > 0)} onClick={calculate}>{busy ? t("Calculando…", "Calculating…") : t("Ver precio sugerido", "See suggested price")}</button>
          <button className={`${btnSoft} mt-2`} disabled={busy} onClick={() => { setCalc(null); setMyList(""); setMyFloor(cost); go("otroPrecio"); }}>{t("Omitir: pongo mi precio", "Skip: I'll set my price")}</button>
          <p className="mt-1 text-center text-xs text-slate-500">{t("Úsalo si no sabes cuánto cuesta nueva o si la vas a vender al mismo precio de tienda o más.", "Use it if you don't know the new price or will sell at store price or higher.")}</p>
        </div>
      )}

      {step === "precio" && calc && (
        <div className={card}>
          {calc.suggestedListPrice ? (
            <div className="text-center">
              <p className="text-slate-500">{t("Te conviene publicarla en", "You should list it at")}</p>
              <p className="text-5xl font-black tracking-tight">{fmtMoney(calc.suggestedListPrice, lang)}</p>
              <div className={cn("mt-3 rounded-2xl border p-3 text-left", calc.flags.includes("MARGEN_INSUFICIENTE") ? "border-amber-300 bg-amber-50" : "border-emerald-300 bg-emerald-50")}>
                {calc.newPriceReference && <p>{t("Nueva cuesta aprox.", "New costs about")} {fmtMoney(calc.newPriceReference, lang)}.</p>}
                <p>{t("Si la vendes en eso, ganas", "If sold at that, you make")} <b>{fmtMoney(num(calc.suggestedListPrice) - costNum, lang)}</b>.</p>
                {calc.suggestedFloorPrice && <p>{t("No la bajes de", "Don't go below")} <b>{fmtMoney(calc.suggestedFloorPrice, lang)}</b>.</p>}
                {calc.flags.includes("MARGEN_INSUFICIENTE") && <p className="mt-1 text-sm font-bold text-amber-800">{t(`A ese precio no alcanzas la ganancia que pediste (${fmtMoney(calc.profitableFloor, lang)} sería lo mínimo). Puedes poner otro precio.`, `At that price you don't reach your minimum (${fmtMoney(calc.profitableFloor, lang)} would be the least). You can set another price.`)}</p>}
              </div>
              {calc.flags.filter((f) => f === "MARGEN_DELGADO").map((f) => <p key={f} className="mt-2 text-sm text-amber-800">{FLAG_LABEL[f][lang]}</p>)}
              <div className="mt-4 space-y-2">
                {calc.suggestedFloorPrice && <button className={btnPrimary} disabled={busy} onClick={() => approve(calc.suggestedListPrice!, calc.suggestedFloorPrice!)}>{t("Usar este precio", "Use this price")}</button>}
                <button className={calc.suggestedFloorPrice ? btnSecondary : btnPrimary} onClick={() => go("otroPrecio")}>{t("Quiero otro precio", "I want another price")}</button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-2xl font-black leading-tight">{t("No encontré un precio seguro.", "I couldn't find a safe price.")}</p>
              {calc.flags.filter((f) => ["PRECIO_SOSPECHOSO", "ESTADO_REQUIERE_REVISION", "FUENTES_DISPARES"].includes(f)).map((f) => <p key={f} className="mt-2 text-sm font-bold text-amber-800">{FLAG_LABEL[f]?.[lang]}</p>)}
              <div className="mt-4 space-y-2">
                <button className={btnPrimary} onClick={() => go("otroPrecio")}>{t("Poner mi precio", "Set my price")}</button>
                <button className={btnSoft} onClick={() => go("nueva")}>{t("Corregir el precio de nueva", "Fix the new price")}</button>
              </div>
            </>
          )}
        </div>
      )}

      {step === "otroPrecio" && (
        <div className={card}>
          <Question hint={t("Es el precio que verá el cliente.", "This is the price buyers will see.")}>{t("¿En cuánto la quieres publicar?", "What price do you want to list it at?")}</Question>
          <input className={bigInput} inputMode="decimal" placeholder="$0" value={myList} onChange={(e) => setMyList(e.target.value)} autoFocus />
          {num(myList) > 0 && costNum > 0 && <p className={cn("mt-2 text-center font-bold", num(myList) - costNum < 0 ? "text-red-700" : "text-emerald-700")}>{t("Ganarías", "You'd make")} {fmtMoney(num(myList) - costNum, lang)}</p>}
          <p className="mt-4 text-sm font-bold">{t("Lo menos que aceptas (solo tú lo ves)", "The lowest you'll accept (private)")}</p>
          <input className={`${input} text-center text-xl font-black`} inputMode="decimal" placeholder={fmtMoney(cost, lang)} value={myFloor} onChange={(e) => setMyFloor(e.target.value)} />
          {calc?.newPriceReference && num(myList) > num(calc.newPriceReference) && (
            <div className="mt-2">
              <p className="text-sm font-bold text-red-700">{t(`Es más que el precio de nueva (${fmtMoney(calc.newPriceReference, lang)}). Solo se permite si está agotada o es difícil de conseguir.`, `That's more than the new price (${fmtMoney(calc.newPriceReference, lang)}). Only allowed if it's sold out or hard to find.`)}</p>
              <input className={`${input} mt-1 text-base`} placeholder={t("¿Dónde comprobaste que está agotada?", "Where did you check it's sold out?")} value={scarcity} onChange={(e) => setScarcity(e.target.value)} maxLength={300} />
            </div>
          )}
          <p className="mt-4 text-sm font-bold">{t("¿Por qué este precio? (opcional)", "Why this price? (optional)")}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {REASONS.map((r) => <button key={r.es} type="button" onClick={() => setReason(reason === r[lang] ? "" : r[lang])} className={cn("rounded-full border px-3 py-1.5 text-sm font-bold", reason === r[lang] ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 bg-white")}>{r[lang]}</button>)}
          </div>
          <button className={`${btnPrimary} mt-4`} disabled={busy || !(num(myList) > 0) || !(num(myFloor) > 0) || num(myFloor) > num(myList) || Boolean(calc?.newPriceReference && num(myList) > num(calc.newPriceReference) && !scarcity.trim())} onClick={() => approve(myList, myFloor)}>{busy ? t("Guardando…", "Saving…") : t("Guardar precio", "Save price")}</button>
          {num(myFloor) > num(myList) && <p className="mt-2 text-sm font-bold text-red-700">{t("Lo menos que aceptas no puede ser mayor al precio publicado.", "The lowest you'll accept can't be above the listing price.")}</p>}
        </div>
      )}

      {step === "publicar" && approved && (
        <div className={card}>
          <p className="flex items-center gap-1.5 text-sm font-bold text-emerald-700"><CircleCheck className="h-4 w-4" aria-hidden />{t("Precio guardado", "Price saved")}: {fmtMoney(approved.list, lang)}</p>
          <p className="mt-2 text-2xl font-black leading-tight">{t("¡Lista para publicar!", "Ready to list!")}</p>
          <p className="text-sm text-slate-500">{t("Copia la descripción y pégala en Marketplace.", "Copy the description and paste it into Marketplace.")}</p>
          <div className="mt-3 rounded-2xl border border-blue-200 bg-blue-50 p-3">
            <p className="text-[15px] leading-relaxed">{desc ? desc.text : t("Generando descripción…", "Generating description…")}</p>
            {desc && <p className="mt-1 text-xs text-slate-500">{desc.source === "IA" ? t("Redactada con IA solo con tus datos y revisada por Reymen.", "Written by AI only from your data and checked by Reymen.") : t("Hecha con una plantilla a partir de tus datos. Revisada por Reymen.", "Made from a template with your data. Checked by Reymen.")}</p>}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button className={btnPrimary} disabled={!desc} onClick={() => desc && copy(desc.text)}><Copy className="h-4 w-4" aria-hidden />{t("Copiar", "Copy")}</button>
            <button className={btnSecondary} onClick={() => generate(variantN)}><RefreshCw className="h-4 w-4" aria-hidden />{t("Otra", "Another")}</button>
          </div>
          <a href="https://www.facebook.com/marketplace/create/item" target="_blank" rel="noopener noreferrer" className={`${btnSoft} mt-2`}><ExternalLink className="h-4 w-4" aria-hidden />{t("Abrir Marketplace", "Open Marketplace")}</a>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {productId && <Link href={`/portal/reventa/producto/${productId}`} className={btnSoft}>{t("Ver producto", "View product")}</Link>}
            <button className={btnSoft} onClick={() => { router.push("/portal/reventa?v=agregar"); window.location.reload(); }}><Sparkles className="h-4 w-4" aria-hidden />{t("Agregar otro", "Add another")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
