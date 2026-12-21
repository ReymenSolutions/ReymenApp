"use client";

import { ExtraCostsWarning } from "./ExtraCostsWarning";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Camera, CircleAlert, CircleCheck, ExternalLink, Link2, Plus, RefreshCw } from "lucide-react";
import { approveResalePrice, createResaleProduct, findSameTitleResaleProducts, fingerprintResalePhoto, isResaleDraftAvailable, generateResaleDescription, readResalePriceFromLink, researchResalePrice, saveResaleListingDescription, updateResaleProduct } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CONDITION_LABEL, FLAG_LABEL, STATUS_LABEL, fmtMoney, newIdempotencyKey, tr, type Lang } from "@/lib/resale/labels";
import { cn } from "@/lib/utils";
import { bigInput, btnPrimary, btnSecondary, btnSoft, card, input } from "./ui";
import { clearDraft, parseDraft, readDraftRaw, subscribeDraft, writeDraft, type WizardDraft } from "./draft";
import { compressImage, photoErrorMessage } from "./compress-image";
import { ResaleConflictNotice, useResaleConflict } from "./ResaleConflictNotice";
import { CopyButton } from "./CopyButton";
import { ScarcityForm, emptyScarcity, scarcityComplete, toScarcityPayload, type ScarcityValue } from "./ScarcityForm";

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
  if (!res.ok) throw new Error(res.status === 413 ? "photo_too_large" : res.status === 422 ? "photo_limit" : res.status === 400 ? "photo_unsupported" : res.status === 401 || res.status === 403 ? "photo_forbidden" : "photo_failed");
}

async function creationPhotoHashes(files: File[]) {
  const hashes = [];
  for (const file of files) {
    if (globalThis.crypto?.subtle) {
      const original = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      hashes.push(Array.from(new Uint8Array(original), (byte) => byte.toString(16).padStart(2, "0")).join(""));
    }
    const small = await compressImage(file);
    if (small.size <= 900 * 1024) {
      const form = new FormData();
      form.append("file", small);
      const normalized = await fingerprintResalePhoto(form);
      if (normalized) hashes.push(normalized);
    }
  }
  return [...new Set(hashes)];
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
type DupCandidate = { id: string; sku: string; title: string; status: string; quantityOnHand: number; photoId: string | null; listPrice: string | null; floorPrice: string | null };

function DupCard({ d, lang }: { d: DupCandidate; lang: Lang }) {
  const t = tr(lang);
  return (
    <a href={`/portal/reventa/producto/${d.id}`} className="flex items-center gap-3 rounded-2xl bg-white p-2 ring-1 ring-amber-200">
      <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-blue-100 to-amber-50">
        {/* eslint-disable-next-line @next/next/no-img-element -- foto privada servida por la API con sesión */}
        {d.photoId ? <img src={`/api/resale/photos/${d.photoId}?size=thumb`} alt="" className="h-full w-full object-cover" /> : null}
      </span>
      <span className="min-w-0 text-sm">
        <b className="block break-words">{d.title}</b>
        <span className="block">{STATUS_LABEL[d.status]?.[lang] ?? d.status} · {d.quantityOnHand === 1 ? t("1 pieza", "1 item") : t(`${d.quantityOnHand} piezas`, `${d.quantityOnHand} items`)}</span>
        <span className="block">{d.listPrice ? `${t("Precio", "Price")} ${fmtMoney(d.listPrice, lang)}` : t("Sin precio", "No price")}{d.floorPrice ? ` · ${t("mínimo", "lowest you accept")} ${fmtMoney(d.floorPrice, lang)}` : ""}</span>
        <span className="block text-xs text-slate-500">{t("Clave", "Code")} {d.sku}</span>
      </span>
    </a>
  );
}


export function AddProductWizard({ lang, defaultMinProfit }: { lang: Lang; defaultMinProfit: string | null }) {
  const t = tr(lang);
  const router = useRouter();
  const wizardRef = useRef<HTMLDivElement>(null);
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
  // Cierre: la descripción se escribe una vez aquí y la usan el detalle, la plantilla de Marketplace y la copia.
  const [description, setDescription] = useState("");
  const [condition, setCondition] = useState<(typeof CONDITIONS)[number] | null>(null);
  const [cost, setCost] = useState("");
  const [extraCosts, setExtraCosts] = useState("");
  const [qty, setQty] = useState(1);
  const [minProfit, setMinProfit] = useState("");
  // Ganancia mínima con la que se guardó el producto: si la cambia en «Poner mi precio», se actualiza al guardar.
  const [savedMinProfit, setSavedMinProfit] = useState("");
  const [productId, setProductId] = useState<string | null>(null);
  const [productVersion, setProductVersion] = useState<number | null>(null);
  const revision = useResaleConflict(() => { if (productId) openSavedProduct(productId); });

  function openSavedProduct(id: string) {
    clearDraft();
    router.push(`/portal/reventa/producto/${id}`);
  }
  // Fotos que no se pudieron subir: se quedan aquí para reintentar sin volver a crear el producto.
  const [failedPhotos, setFailedPhotos] = useState<File[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // Precio
  const [link, setLink] = useState("");
  const [found, setFound] = useState<{ price: number; host: string; title: string | null } | null>(null);
  const [newPrice, setNewPrice] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [calc, setCalc] = useState<Calc | null>(null);
  const [myList, setMyList] = useState("");
  const [myFloor, setMyFloor] = useState("");
  // Ronda 9: aviso de posible duplicado (mismo nombre que otro producto).
  const [dupes, setDupes] = useState<DupCandidate[] | null>(null);
  const [checkingTitle, setCheckingTitle] = useState(false);
  // Ronda 11: confirmación explícita de «es otro» (en el nombre o al guardar) y llave del alta contra doble toque.
  const [dupConfirmed, setDupConfirmed] = useState(false);
  const [saveDupes, setSaveDupes] = useState<{ list: DupCandidate[]; profit: string; exact: boolean; confirmedExactIds: string[] } | null>(null);
  const duplicateDialog = useRef<HTMLDialogElement>(null);
  const saveInFlight = useRef(false);
  const checkedPhotos = useRef<{ files: File[]; hashes: string[] } | null>(null);
  useEffect(() => {
    if (saveDupes) duplicateDialog.current?.showModal();
  }, [saveDupes]);
  const [createKey, setCreateKey] = useState(() => newIdempotencyKey("alta"));
  // Alta sin terminar (cierre): se guarda en este teléfono para que recargar o perder la señal no la borre.
  const savedDraft = useSyncExternalStore(subscribeDraft, readDraftRaw, () => null);
  const [draftHandled, setDraftHandled] = useState(false);
  const [validDraftId, setValidDraftId] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<"removed" | "error" | null>(null);
  const [resumedNoPhoto, setResumedNoPhoto] = useState(false);
  const [lowFloorOk, setLowFloorOk] = useState(false);
  const [reason, setReason] = useState("");
  const [scarcity, setScarcity] = useState<ScarcityValue>(emptyScarcity);
  const [approved, setApproved] = useState<{ list: string; floor: string } | null>(null);
  // Publicar
  const [desc, setDesc] = useState<Exclude<Awaited<ReturnType<typeof generateResaleDescription>>, { conflict: unknown }> | null>(null);
  const [variantN, setVariantN] = useState(0);
  const [descState, setDescState] = useState<"generando" | "lista" | "error">("generando");
  const [descError, setDescError] = useState<string | null>(null);
  const [manualDesc, setManualDesc] = useState("");
  const [savedDescription, setSavedDescription] = useState<string | null>(null);

  const progress = Math.max(0, ORDER.indexOf(step === "otroPrecio" ? "precio" : step));
  // Borrador del alta: se escribe en cada cambio y se borra al terminar (precio guardado) o al empezar de nuevo.
  useEffect(() => {
    if (step === "foto" && !title && !productId) return;
    if (approved) { clearDraft(); return; }
    writeDraft({ at: Date.now(), step, title, brand, variant, description, condition, cost, extraCosts, qty, minProfit, savedMinProfit, productId, productVersion, link, newPrice, myList, myFloor, createKey, dupConfirmed });
  }, [step, title, brand, variant, description, condition, cost, extraCosts, qty, minProfit, savedMinProfit, productId, productVersion, link, newPrice, myList, myFloor, createKey, dupConfirmed, approved]);
  const draft = !draftHandled && step === "foto" && !title && !productId ? parseDraft(savedDraft) : null;
  const draftId = draft?.productId;
  useEffect(() => {
    if (!draftId) return;
    let current = true;
    void isResaleDraftAvailable(draftId).then((available) => {
      if (!current) return;
      if (available) setValidDraftId(draftId);
      else if (parseDraft(readDraftRaw())?.productId === draftId) {
        clearDraft();
        setDraftNotice("removed");
      }
    }).catch(() => { if (current) setDraftNotice("error"); });
    return () => { current = false; };
  }, [draftId]);

  async function resumeDraft(d: WizardDraft) {
    if (d.productId) {
      setBusy(true);
      try {
        const fresh = await isResaleDraftAvailable(d.productId);
        if (!fresh) {
          if (parseDraft(readDraftRaw())?.productId === d.productId) clearDraft();
          setDraftNotice("removed");
          return;
        }
        if (fresh.version !== d.productVersion) {
          openSavedProduct(d.productId);
          return;
        }
        setProductVersion(fresh.version);
      } catch {
        setDraftNotice("error");
        return;
      } finally { setBusy(false); }
    }
    setTitle(d.title); setBrand(d.brand); setVariant(d.variant); setDescription(d.description); setCondition(d.condition as (typeof CONDITIONS)[number] | null);
    setCost(d.cost); setExtraCosts(d.extraCosts ?? ""); setQty(d.qty); setMinProfit(d.minProfit); setSavedMinProfit(d.savedMinProfit); setProductId(d.productId); setLink(d.link); setNewPrice(d.newPrice);
    setMyList(d.myList); setMyFloor(d.myFloor); setCreateKey(d.createKey); setDupConfirmed(d.dupConfirmed); setShowExtra(Boolean(d.brand || d.variant));
    // Pasos que dependen de un cálculo en memoria regresan al precio en tienda; sin producto guardado, al nombre.
    const safe: Step = d.productId ? (["nueva", "precio", "otroPrecio"].includes(d.step) ? "nueva" : d.step === "publicar" ? "nueva" : (d.step as Step)) : (["foto", "nombre", "estado", "costo", "cantidad", "ganancia"].includes(d.step) ? (d.step as Step) : "nombre");
    setDraftHandled(true);
    setResumedNoPhoto(!d.productId);
    setStep(safe === "foto" ? "nombre" : safe);
  }

  const go = (s: Step) => { setStep(s); wizardRef.current?.scrollIntoView({ block: "start" }); };
  const back = () => {
    const prev: Partial<Record<Step, Step>> = { nombre: "foto", estado: "nombre", costo: "estado", cantidad: "costo", ganancia: "cantidad", precio: "nueva", otroPrecio: calc ? "precio" : "nueva" };
    if (prev[step]) go(prev[step]!);
  };
  const costNum = num(cost);
  const extras = extraCosts.trim() ? num(extraCosts) : 0;
  const extraProblem = !Number.isFinite(extras) || extras < 0;
  const costTotal = costNum + extras;
  // Ronda 6: un botón apagado siempre dice por qué (antes un costo negativo lo dejaba apagado sin explicación).
  const costProblem = !cost.trim()
    ? t("Escribe cuánto te costó (solo números, ej. 1500).", "Enter what it cost you (numbers only, e.g. 1500).")
    : !Number.isFinite(costNum)
      ? t("Escribe solo números, sin letras (ej. 1500).", "Numbers only, no letters (e.g. 1500).")
      : costNum < 0
        ? t("El costo no puede ser negativo: escribe cuánto pagaste por la pieza (ej. 1500).", "Cost can't be negative: enter what you paid (e.g. 1500).")
        : costNum === 0
          ? t("El costo debe ser mayor a $0: escribe cuánto pagaste por la pieza.", "Cost must be above $0: enter what you paid.")
          : null;
  const minProfitNum = num(minProfit);
  // Ronda 8: piso automático = costo + ganancia mínima (la de esta pieza o la general). Se ve en vivo.
  const effectiveMinProfit = minProfit.trim() ? minProfitNum : Number.isFinite(num(defaultMinProfit)) ? num(defaultMinProfit) : 0;
  const autoFloor = costNum > 0 && Number.isFinite(effectiveMinProfit) && effectiveMinProfit >= 0 ? costTotal + effectiveMinProfit : NaN;
  const autoFloorText = Number.isFinite(autoFloor) ? String(autoFloor) : cost;
  const minProfitProblem = minProfit.trim() && !(Number.isFinite(minProfitNum) && minProfitNum >= 0)
    ? t("La ganancia mínima debe ser un número de 0 en adelante (ej. 150), sin signo de menos.", "Minimum profit must be 0 or more (e.g. 150), no minus sign.")
    : null;
  const aboveNew = Boolean(calc?.newPriceReference && num(myList) > num(calc.newPriceReference));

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

  /** Sube las fotos; devuelve las que fallaron (y el motivo) para ofrecer «Reintentar» sin perder el alta. */
  async function uploadAll(id: string, files: File[]) {
    const failed: File[] = [];
    let lastError: unknown = null;
    for (const f of files) {
      try { await uploadResalePhoto(id, f); } catch (e) { failed.push(f); lastError = e; }
    }
    setFailedPhotos(failed);
    setPhotoError(failed.length ? photoErrorMessage(lastError, lang) : null);
    return failed.length === 0;
  }

  async function continueFromName() {
    setCheckingTitle(true);
    try {
      const same = await findSameTitleResaleProducts(title);
      if (same.length) { setDupes(same); return; }
    } catch { /* el aviso es ayuda: si falla, se sigue */ }
    finally { setCheckingTitle(false); }
    go("estado");
  }

  async function saveProduct(profit: string, confirmDuplicate = dupConfirmed, confirmedExactIds: string[] = []) {
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    setBusy(true);
    try {
      let id = productId;
      if (!id) {
        if (checkedPhotos.current?.files !== photos) {
          checkedPhotos.current = { files: photos, hashes: await creationPhotoHashes(photos) };
        }
        const r = await createResaleProduct({
          title, brand: brand || null, variant: variant || null, condition: condition ?? "DESCONOCIDO",
          categoryKind: brand.trim() ? "MODA_MARCA" : "ESTABLE", unitCost: cost || null, extraCosts: extraCosts.trim() || null, minProfitMxn: profit.trim() || null, quantity: qty, identificationConfirmed: true,
          description: description.trim() || null,
          confirmDuplicate, createKey, confirmedExactIds, photoHashes: checkedPhotos.current.hashes,
        });
        if (!r.id) { setSaveDupes({ list: r.duplicates, profit, exact: r.exact, confirmedExactIds }); return; }
        id = r.id;
        setProductVersion(r.version);
        setSavedMinProfit(profit.trim());
        setProductId(id);
      }
      // Si una foto falla, NO se avanza como si nada: se queda aquí con «Reintentar» o «Seguir sin foto».
      if (await uploadAll(id, failedPhotos.length ? failedPhotos : photos)) go("nueva");
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar", "Could not save"))); }
    finally { saveInFlight.current = false; setBusy(false); }
  }

  async function retryPhotos() {
    if (!productId) return;
    setBusy(true);
    try {
      if (await uploadAll(productId, failedPhotos)) { toast.success(t("Foto guardada", "Photo saved")); go("nueva"); }
    } finally { setBusy(false); }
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
      setMyFloor(r.suggestedFloorPrice ?? r.profitableFloor ?? autoFloorText);
      setLowFloorOk(false);
      go("precio");
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo calcular", "Could not calculate"))); }
    finally { setBusy(false); }
  }

  async function approve(list: string, floor: string, expected = productVersion) {
    if (!productId || expected === null) return;
    setBusy(true);
    try {
      let version = expected;
      // Ronda 10: si cambió la ganancia mínima en «Poner mi precio», primero se guarda en el producto.
      if (minProfit.trim() !== savedMinProfit) {
        const updated = await updateResaleProduct(productId, { minProfitMxn: minProfit.trim() || null }, version);
        if ("conflict" in updated) { revision.show(updated.conflict); return; }
        version = updated.product.version;
        setProductVersion(version);
        setSavedMinProfit(minProfit.trim());
      }
      // Tocar «Usar este precio» o «Guardar precio» es la confirmación explícita de la usuaria.
      const r = await approveResalePrice(productId, { version, listPrice: list, floorPrice: floor, steps: [], overrideReason: reason || null, scarcity: aboveNew ? toScarcityPayload(scarcity) : null, confirmedManual: true, belowMinProfitConfirmed: lowFloorOk });
      if ("conflict" in r) {
        revision.show(r.conflict, r.conflict.kind === "product" && !r.conflict.deleted ? (fresh) => void approve(list, floor, fresh.version) : undefined);
        return;
      }
      revision.clear();
      setProductVersion(r.version);
      setApproved({ list, floor });
      go("publicar");
      void generate(0, true, r.version);
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar el precio", "Could not save the price"))); }
    finally { setBusy(false); }
  }

  async function generate(v: number, initial = false, expected = productVersion) {
    if (!productId) return;
    setDescState("generando");
    try {
      const r = await generateResaleDescription(productId, v, initial, expected ?? undefined);
      if ("conflict" in r) { revision.show(r.conflict); setDescState("error"); return; }
      if (initial) setProductVersion(r.version);
      setDesc(r);
      if (initial || r.saved) setSavedDescription(r.description);
      setManualDesc(r.description);
      setVariantN(v + 1);
      setDescState("lista");
    } catch (e) {
      // Nunca se queda «Generando…»: se ofrece escribirla a mano con un texto base.
      setDescState("error");
      setDescError(getErrorMessage(e, t("No se pudo generar la descripción.", "Couldn't generate the description.")));
      if (!manualDesc) setManualDesc(description);
    }
  }

  async function saveDesc(text: string, expected = productVersion) {
    if (!productId || expected === null) return;
    setBusy(true);
    try {
      const r = await saveResaleListingDescription(productId, text, expected);
      if ("conflict" in r) {
        revision.show(r.conflict, r.conflict.kind === "product" && !r.conflict.deleted ? (fresh) => void saveDesc(text, fresh.version) : undefined);
        return;
      }
      revision.clear();
      setProductVersion(r.version);
      setSavedDescription(r.description);
      setDesc({ title, text: r.text, description: r.description, source: "PLANTILLA", saved: true, version: r.version });
      setDescState("lista");
      setManualDesc(r.description);
      toast.success(t("Descripción guardada", "Description saved"));
    }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar", "Could not save"))); }
    finally { setBusy(false); }
  }


  async function leaveWithoutPrice() {
    if (!productId || productVersion === null) return;
    setBusy(true);
    try {
      if (minProfit.trim() !== savedMinProfit) {
        const r = await updateResaleProduct(productId, { minProfitMxn: minProfit.trim() || null }, productVersion);
        if ("conflict" in r) { revision.show(r.conflict); return; }
      }
      openSavedProduct(productId);
    } catch (e) {
      toast.error(getErrorMessage(e, t("No se pudo guardar", "Could not save")));
    } finally { setBusy(false); }
  }


  const leavePriceButton = <button className={`${btnSoft} mt-2`} disabled={busy} onClick={leaveWithoutPrice}>{t("Dejar sin precio por ahora", "Leave without a price for now")}</button>;
  const canGoBack = !["foto", "nueva", "publicar"].includes(step);

  return (
    <div ref={wizardRef} className="space-y-3.5 scroll-mt-4">
      <ResaleConflictNotice lang={lang} notice={revision.notice} review={revision.review} busy={busy || revision.reviewing} />
      <div className="flex items-center gap-2">
        {canGoBack && <button type="button" onClick={back} aria-label={t("Atrás", "Back")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-slate-700 ring-1 ring-slate-200"><ArrowLeft className="h-4 w-4" aria-hidden /></button>}
        <div className="flex flex-1 gap-1.5">{ORDER.map((s, i) => <i key={s} className={cn("h-2 flex-1 rounded-full", i <= progress ? "bg-blue-600" : "bg-slate-200")} />)}</div>
      </div>
      <p className="text-xs font-bold text-slate-500">{t(`Paso ${progress + 1} de ${ORDER.length}`, `Step ${progress + 1} of ${ORDER.length}`)}</p>
      {/* Sin «capture»: el celular deja elegir entre tomar foto o escoger de la galería. */}
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />

      {step === "foto" && draftNotice && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{draftNotice === "removed"
        ? t("El producto del borrador ya no está en tu inventario. Se limpió el borrador.", "The draft item is no longer in your inventory. The draft was cleared.")
        : t("No pudimos verificar el borrador. Vuelve a intentar.", "We could not verify the draft. Try again.")}</p>}
      {step === "foto" && draft && (!draftId || validDraftId === draftId) && (
        <div className={`${card} border-2 border-blue-200`} data-testid="draft-resume">
          <p className="font-black">{t("Tienes un alta sin terminar", "You have an unfinished item")}</p>
          <p className="text-sm text-slate-600">{draft.title ? `«${draft.title}»` : ""}{draft.productId ? t(" · ya está guardado en tu inventario", " · already saved in your stock") : ""}</p>
          {!draft.productId && <p className="text-xs text-slate-500">{t("Si habías elegido foto, vuelve a elegirla después en la ficha del producto.", "If you had picked a photo, add it again later on the item page.")}</p>}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button className={btnPrimary} disabled={busy} onClick={() => void resumeDraft(draft)}>{t("Continuar", "Continue")}</button>
            <button className={btnSoft} onClick={() => { clearDraft(); setDraftHandled(true); }}>{t("Empezar de nuevo", "Start over")}</button>
          </div>
        </div>
      )}

      {step === "foto" && (
        <>
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="grid h-64 w-full place-items-center rounded-3xl border-2 border-dashed border-blue-300 bg-gradient-to-br from-blue-100 to-orange-50 p-6 text-center">
            <span className="flex flex-col items-center"><Camera className="h-16 w-16 text-blue-600" aria-hidden strokeWidth={1.8} /><span className="mt-2 block text-xl font-black">{t("Toma o elige una foto", "Take or choose a photo")}</span><span className="mt-1 block text-sm text-slate-600">{busy ? t("Preparando fotos…", "Preparing photos…") : t("Cámara o galería. Puedes elegir varias y tocar «Agregar».", "Camera or gallery. You can pick several and tap “Add”.")}</span></span>
          </button>
          <p className="text-center text-xs text-slate-500">{t("La foto es para tu inventario y tu publicación. Reymen no reconoce el producto en la foto: en el siguiente paso tú escribes qué es.", "The photo is for your stock and your listing. Reymen doesn't recognize the item in the photo: you type what it is next.")}</p>
          <button className={btnSoft} onClick={() => go("nombre")}>{t("Sin foto por ahora", "No photo for now")}</button>
        </>
      )}

      {step === "nombre" && (
        <div className={card}>
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:)
            <img src={preview} alt="" className="mb-3 h-40 w-full rounded-2xl object-cover" onError={() => setPreview(null)} />
          )}
          {resumedNoPhoto && photos.length === 0 && (
            <div className="mb-3 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-900" data-testid="resume-photo">
              {t("La foto no se guarda en el borrador: elígela otra vez (o sigue sin foto y agrégala después en la ficha).", "Photos aren't kept in the draft: pick it again (or continue and add it later on the item page).")}
              <button type="button" className="mt-1 block font-black text-blue-700 underline" onClick={() => fileRef.current?.click()}>{t("Elegir foto", "Pick photo")}</button>
            </div>
          )}
          {photos.length > 1 && <p className="-mt-2 mb-2 text-xs font-bold text-slate-500">{t(`${photos.length} fotos`, `${photos.length} photos`)}</p>}
          <Question hint={t("Escríbelo como lo buscaría un cliente.", "Write it as a buyer would search for it.")}>{t("¿Qué es?", "What is it?")}</Question>
          <input className={input} placeholder={t("Ej. Bolsa Coach Nolita 19", "e.g. Coach Nolita 19 bag")} value={title} onChange={(e) => { setTitle(e.target.value); setDupes(null); setDupConfirmed(false); }} maxLength={140} autoFocus />
          {!showExtra ? (
            <button type="button" className="mt-3 text-sm font-bold text-blue-600" onClick={() => setShowExtra(true)}>+ {t("Agregar marca o color (opcional)", "Add brand or color (optional)")}</button>
          ) : (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input className={input} placeholder={t("Marca", "Brand")} value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} />
              <input className={input} placeholder={t("Color / talla", "Color / size")} value={variant} onChange={(e) => setVariant(e.target.value)} maxLength={120} />
            </div>
          )}
          <label className="mt-3 block text-sm font-bold">{t("Descripción para tus clientes (opcional)", "Description for buyers (optional)")}
            <textarea className={`${input} mt-1 text-base`} rows={3} placeholder={t("Ej. Bolsa café con correa cruzada, nueva con etiqueta. Entrega en punto medio.", "e.g. Brown bag with crossbody strap, new with tags.")} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
            <span className="mt-0.5 block text-xs font-normal text-slate-500">{t("La escribes una vez: se usa en la ficha y en el texto para Marketplace. No pongas tu costo ni lo menos que aceptas.", "Write it once: it's used on the item page and in the Marketplace text. Don't include your cost or your lowest price.")}</span>
          </label>
          {dupes && dupes.length > 0 ? (
            <div className="mt-4 space-y-2 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3" data-testid="duplicate-warning">
              <p className="font-black text-amber-900">{t("Ya tienes un producto con este nombre", "You already have an item with this name")}</p>
              <div className="max-h-[24dvh] space-y-2 overflow-y-auto p-1">{dupes.map((d) => <DupCard key={d.id} d={d} lang={lang} />)}</div>
              <a href={`/portal/reventa/producto/${dupes[0].id}`} className={btnPrimary}>{t("Ver el que ya tengo", "See the one I have")}</a>
              <button className={btnSecondary} onClick={() => { setDupes(null); setDupConfirmed(true); go("estado"); }}>{t("Es otra pieza, crearla", "It's another piece, create it")}</button>
              <button className={btnSoft} onClick={() => setDupes(null)}>{t("Cancelar", "Cancel")}</button>
            </div>
          ) : (
            <button className={`${btnPrimary} mt-4`} disabled={title.trim().length < 2 || checkingTitle} onClick={continueFromName}>{checkingTitle ? t("Revisando…", "Checking…") : t("Continuar", "Continue")}</button>
          )}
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
          <label className="mt-3 block text-sm font-bold">{t("Gastos extra por pieza (opcional)", "Extra costs per item (optional)")}
            <input className={`${input} mt-1`} inputMode="decimal" placeholder="0" value={extraCosts} onChange={(e) => setExtraCosts(e.target.value)} />
            <ExtraCostsWarning cost={num(cost)} extras={extras} lang={lang} />
          </label>
          {extraProblem && <p className="text-sm font-bold text-red-700">{t("Escribe un gasto de $0 o más.", "Enter an expense of $0 or more.")}</p>}
          <button className={`${btnPrimary} mt-4`} disabled={Boolean(costProblem) || extraProblem} onClick={() => go("cantidad")}>{t("Continuar", "Continue")}</button>
          {costProblem && <p className={cn("mt-2 text-center text-sm font-bold", cost.trim() ? "text-red-700" : "text-slate-600")}>{costProblem}</p>}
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

      {step === "ganancia" && productId && photoError && (
        <div className={card}>
          <p className="flex items-center gap-1.5 text-sm font-bold text-emerald-700"><CircleCheck className="h-4 w-4" aria-hidden />{t("Producto guardado", "Product saved")}</p>
          <p className="mt-2 text-xl font-black text-red-700">{failedPhotos.length === 1 ? t("La foto no se guardó", "The photo wasn't saved") : t(`${failedPhotos.length} fotos no se guardaron`, `${failedPhotos.length} photos weren't saved`)}</p>
          <p className="text-sm text-slate-600">{photoError}</p>
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:)
            <img src={preview} alt="" className="mt-3 h-32 w-32 rounded-2xl object-cover opacity-70" />
          )}
          <button className={`${btnPrimary} mt-3`} disabled={busy} onClick={retryPhotos}>{busy ? t("Subiendo…", "Uploading…") : t("Reintentar subir foto", "Retry photo upload")}</button>
          <button className={`${btnSoft} mt-2`} disabled={busy} onClick={() => { setFailedPhotos([]); setPhotoError(null); go("nueva"); }}>{t("Seguir sin foto (la agrego después)", "Continue without photo (add it later)")}</button>
        </div>
      )}

      {step === "ganancia" && saveDupes && (
        <dialog ref={duplicateDialog} onCancel={(event) => { event.preventDefault(); setSaveDupes(null); }}
          className={`${card} m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm space-y-2 border-2 border-amber-300 backdrop:bg-black/40`}
          aria-labelledby="save-duplicate-title" data-testid="save-duplicate">
          <p id="save-duplicate-title" className="text-lg font-black text-amber-900">{saveDupes.exact ? t("Coinciden la foto, el nombre y el costo", "The photo, name and cost match") : t("Ya tienes un producto parecido", "You already have a similar item")}</p>
          <p className="text-sm text-amber-900">{t("Todavía no guardé nada. ¿Es la misma pieza o es otra?", "Nothing saved yet. Is it the same piece or another one?")}</p>
          <div className="max-h-[24dvh] space-y-2 overflow-y-auto p-1">{saveDupes.list.map((d) => <DupCard key={d.id} d={d} lang={lang} />)}</div>
          {saveDupes.list[0] && <a href={`/portal/reventa/producto/${saveDupes.list[0].id}`} className={btnPrimary}>{t("Ver existente", "View existing")}</a>}
          <button className={btnSecondary} disabled={busy} onClick={() => {
            const ids = saveDupes.exact ? [...saveDupes.confirmedExactIds, ...saveDupes.list.map((d) => d.id)] : saveDupes.confirmedExactIds;
            setSaveDupes(null);
            void saveProduct(saveDupes.profit, true, ids);
          }}>{t("Es otra pieza", "It's a different item")}</button>
          {/* Cancelar no crea nada y no borra lo que llevas: puedes cambiar el nombre con «Atrás» o salir. */}
          <button className={btnSoft} disabled={busy} onClick={() => { setSaveDupes(null); toast.message(t("No se guardó nada. Tus datos siguen aquí: cambia el nombre con «Atrás» si era otra cosa.", "Nothing saved. Your data is still here: change the name with “Back” if it was something else.")); }}>{t("Cancelar", "Cancel")}</button>
        </dialog>
      )}

      {step === "ganancia" && !saveDupes && !(productId && photoError) && (
        <div className={card}>
          <Question hint={t("Es lo menos que quieres ganarle. Con eso Reymen calcula lo menos que debes aceptar. Si no tienes un mínimo, salta este paso: nunca te dejará vender por debajo de lo que te costó.", "The least you want to make on it. Reymen uses it to calculate the lowest you should accept. No minimum? Skip: it will never let you sell below your cost.")}>{t("¿Cuánto quieres ganar como mínimo con esta pieza?", "Minimum profit for this item?")}</Question>
          <input className={bigInput} inputMode="decimal" placeholder={defaultMinProfit ? fmtMoney(defaultMinProfit, lang) : "$0"} value={minProfit} onChange={(e) => setMinProfit(e.target.value)} />
          <button className={`${btnPrimary} mt-4`} disabled={busy || !minProfit.trim() || Boolean(minProfitProblem)} onClick={() => saveProduct(minProfit)}>{busy ? t("Guardando…", "Saving…") : t("Guardar y seguir", "Save and continue")}</button>
          {minProfitProblem && <p className="mt-2 text-center text-sm font-bold text-red-700">{minProfitProblem}</p>}
          <button className={`${btnSoft} mt-2`} disabled={busy} onClick={() => { setMinProfit(""); void saveProduct(""); }}>{t("Omitir", "Skip")}</button>
          <p className="mt-1 text-center text-xs text-slate-500">{defaultMinProfit ? t(`Al omitir se usa tu ganancia general (${fmtMoney(defaultMinProfit, lang)}).`, `Skipping uses your general minimum (${fmtMoney(defaultMinProfit, lang)}).`) : t("Al omitir, Reymen solo cuida que no vendas por debajo de tu costo.", "If you skip, Reymen only makes sure you don't sell below cost.")}</p>
        </div>
      )}

      {step === "nueva" && (
        <div className={card}>
          <p className="mb-3 flex items-center gap-1.5 text-sm font-bold text-emerald-700"><CircleCheck className="h-4 w-4" aria-hidden />{t("Producto guardado", "Product saved")}</p>
          <Question hint={t("Pega el enlace de la tienda (Coach, Liverpool, Amazon…) y Reymen lee el precio. O escríbelo si ya lo sabes.", "Paste the store link (Coach, Liverpool, Amazon…) and Reymen reads the price. Or type it if you know it.")}>{t("¿Cuánto cuesta nuevo en tienda?", "How much does it cost new?")}</Question>
          <div className="flex gap-2">
            <input className={`${input} text-base`} inputMode="url" placeholder="https://…" value={link} onChange={(e) => { setLink(e.target.value); setFound(null); setLinkError(null); }} />
            <button type="button" className="shrink-0 rounded-2xl bg-blue-50 px-3 text-sm font-black text-blue-800 ring-1 ring-blue-200 disabled:opacity-50" disabled={busy || !link.trim()} onClick={readLink}><Link2 className="mx-auto h-4 w-4" aria-hidden />{t("Leer", "Read")}</button>
          </div>
          {found && <p className="mt-2 rounded-xl bg-emerald-50 p-2 text-sm"><b>{t(`Encontré ${fmtMoney(found.price, lang)}`, `Found ${fmtMoney(found.price, lang)}`)}</b> {t("en", "on")} {found.host}{found.title ? ` · ${found.title}` : ""}. {t("Revisa que sea el mismo producto.", "Check it's the same product.")}</p>}
          {linkError && <p className="mt-2 flex gap-1.5 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-800"><CircleAlert className="h-4 w-4 shrink-0" aria-hidden />{linkError}</p>}
          <p className="mt-4 text-sm font-bold">{t("Precio en tienda (nuevo)", "Store price (new)")}</p>
          <input className={bigInput} inputMode="decimal" placeholder="$0" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} />
          {Number.isFinite(num(newPrice)) && num(newPrice) > 0 && costNum > 0 && num(newPrice) < costNum * 0.5 && <p className="mt-2 text-sm font-bold text-amber-800">{FLAG_LABEL.PRECIO_SOSPECHOSO[lang]}</p>}
          <button className={`${btnPrimary} mt-4`} disabled={busy || !(num(newPrice) > 0)} onClick={calculate}>{busy ? t("Calculando…", "Calculating…") : t("Ver precio sugerido", "See suggested price")}</button>
          {newPrice.trim() && !(num(newPrice) > 0) && <p className="mt-2 text-center text-sm font-bold text-red-700">{t("Escribe solo el número del precio en tienda, mayor a $0 (ej. 3200).", "Enter only the store price number, above $0 (e.g. 3200).")}</p>}
          <button className={`${btnSoft} mt-2`} disabled={busy} onClick={() => { setCalc(null); setMyFloor((f) => f || autoFloorText); go("otroPrecio"); }}>{t("Omitir: pongo mi precio", "Skip: I'll set my price")}</button>
          <p className="mt-1 text-center text-xs text-slate-500">{t("Úsalo si no sabes cuánto cuesta nueva o si la vas a vender al mismo precio de tienda o más.", "Use it if you don't know the new price or will sell at store price or higher.")}</p>
          {leavePriceButton}
        </div>
      )}

      {step === "precio" && calc && (
        <div className={card}>
          {calc.suggestedListPrice ? (
            <div className="text-center">
              <p className="text-slate-500">{t("Te conviene publicarlo en", "You should list it at")}</p>
              <p className="text-5xl font-black tracking-tight">{fmtMoney(calc.suggestedListPrice, lang)}</p>
              <div className={cn("mt-3 rounded-2xl border p-3 text-left", calc.flags.includes("MARGEN_INSUFICIENTE") ? "border-amber-300 bg-amber-50" : "border-emerald-300 bg-emerald-50")}>
                {calc.newPriceReference && <p>{t("En tienda (nuevo) cuesta aprox.", "In stores (new) it costs about")} {fmtMoney(calc.newPriceReference, lang)}.</p>}
                <p>{t("Si se vende en eso, ganas", "If sold at that, you make")} <b>{fmtMoney(num(calc.suggestedListPrice) - costTotal, lang)}</b>.</p>
                {calc.suggestedFloorPrice && <p>{t("Mínimo que aceptas", "Lowest you accept")} <b>{fmtMoney(calc.suggestedFloorPrice, lang)}</b>.<span className="block text-xs font-normal text-slate-500">{t("Es el precio más bajo al que tú decides vender. Solo tú lo ves.", "This is the lowest price you’re willing to sell for. Only you see it.")}</span></p>}
                {calc.flags.includes("MARGEN_INSUFICIENTE") && <p className="mt-1 text-sm font-bold text-amber-800">{FLAG_LABEL.MARGEN_INSUFICIENTE[lang]}</p>}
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
              {calc.flags.filter((f) => ["SIN_MARGEN_POSIBLE", "PRECIO_SOSPECHOSO", "ESTADO_REQUIERE_REVISION", "FUENTES_DISPARES"].includes(f)).map((f) => <p key={f} className="mt-2 text-sm font-bold text-amber-800">{FLAG_LABEL[f]?.[lang]}</p>)}
              <div className="mt-4 space-y-2">
                <button className={btnPrimary} onClick={() => go("otroPrecio")}>{t("Poner mi precio", "Set my price")}</button>
                <button className={btnSoft} onClick={() => go("nueva")}>{t("Corregir el precio en tienda", "Fix the store price")}</button>
              </div>
            </>
          )}
          {leavePriceButton}
        </div>
      )}

      {step === "otroPrecio" && (
        <div className={card}>
          <Question hint={t("Es el precio que verá el cliente.", "This is the price buyers will see.")}>{t("¿En cuánto la quieres publicar?", "What price do you want to list it at?")}</Question>
          <input className={bigInput} inputMode="decimal" placeholder="$0" value={myList} onChange={(e) => setMyList(e.target.value)} autoFocus />
          {num(myList) > 0 && costNum > 0 && <p className={cn("mt-2 text-center font-bold", num(myList) - costTotal < 0 ? "text-red-700" : "text-emerald-700")}>{num(myList) - costTotal < 0 ? `${t("Perderías", "You'd lose")} ${fmtMoney(Math.abs(num(myList) - costTotal), lang)}` : `${t("Ganarías", "You'd make")} ${fmtMoney(num(myList) - costTotal, lang)}`}</p>}
          <p className="mt-4 text-sm font-bold">{t("Lo menos que aceptas (solo tú lo ves)", "The lowest you'll accept (private)")}</p>
          <input className={`${input} text-center text-xl font-black`} inputMode="decimal" placeholder={fmtMoney(autoFloorText, lang)} value={myFloor} onChange={(e) => { setMyFloor(e.target.value); setLowFloorOk(false); }} />
          <label className="mt-3 block text-sm font-bold">{t("Ganancia mínima de esta pieza", "Minimum profit for this item")}
            <input className={`${input} mt-1 text-center`} inputMode="decimal" placeholder={defaultMinProfit ? fmtMoney(defaultMinProfit, lang) : "$0"} value={minProfit} onChange={(e) => {
              // Si el piso era el automático, se mueve con la ganancia mínima.
              const v = e.target.value;
              const mp = v.trim() ? num(v) : Number.isFinite(num(defaultMinProfit)) ? num(defaultMinProfit) : 0;
              if (Number.isFinite(autoFloor) && num(myFloor) === autoFloor && Number.isFinite(mp) && mp >= 0) setMyFloor(String(costTotal + mp));
              setMinProfit(v);
              setLowFloorOk(false);
            }} />
          </label>
          {minProfitProblem && <p className="mt-1 text-center text-sm font-bold text-red-700">{minProfitProblem}</p>}
          {num(myFloor) > 0 && costNum > 0 && <p className={cn("mt-1 text-center text-sm font-bold", num(myFloor) - costTotal < 0 ? "text-red-700" : "text-emerald-700")} data-testid="wizard-floor-profit">{num(myFloor) - costTotal < 0 ? t(`En lo menos que aceptas perderías ${fmtMoney(Math.abs(num(myFloor) - costTotal), lang)}`, `At your lowest you'd lose ${fmtMoney(Math.abs(num(myFloor) - costTotal), lang)}`) : t(`En lo menos que aceptas ganas ${fmtMoney(num(myFloor) - costTotal, lang)}`, `At your lowest you make ${fmtMoney(num(myFloor) - costTotal, lang)}`)}</p>}
          {Number.isFinite(autoFloor) && (
            <div className="mt-2 rounded-xl bg-blue-50 p-2 text-sm" data-testid="wizard-auto-floor">
              <p>{t("Se calcula solo", "Calculated for you")}: <b>{fmtMoney(autoFloor, lang)}</b> = {t("costo y gastos", "cost and expenses")} {fmtMoney(costTotal, lang)} + {t("ganancia mínima", "min profit")} {fmtMoney(effectiveMinProfit, lang)}</p>
              {num(myFloor) > 0 && num(myFloor) !== autoFloor && <button type="button" className="mt-1 font-black text-blue-700 underline" onClick={() => { setMyFloor(String(autoFloor)); setLowFloorOk(false); }}>{t(`Usar ${fmtMoney(autoFloor, lang)}`, `Use ${fmtMoney(autoFloor, lang)}`)}</button>}
            </div>
          )}
          {Number.isFinite(autoFloor) && num(myFloor) > 0 && num(myFloor) < autoFloor && (
            <label className="mt-2 flex items-start gap-2 rounded-xl border-2 border-red-200 bg-red-50 p-2 text-sm font-bold text-red-700">
              <input type="checkbox" className="mt-1 h-5 w-5" checked={lowFloorOk} onChange={(e) => setLowFloorOk(e.target.checked)} />
              {t(`Sí, lo bajo: si la vendo en ${fmtMoney(myFloor, lang)} gano ${fmtMoney(num(myFloor) - costTotal, lang)}, menos que mi mínimo (${fmtMoney(effectiveMinProfit, lang)}).`, `Yes, I lower it: selling at ${fmtMoney(myFloor, lang)} I make ${fmtMoney(num(myFloor) - costTotal, lang)}, below my minimum (${fmtMoney(effectiveMinProfit, lang)}).`)}
            </label>
          )}
          {aboveNew && calc?.newPriceReference && <ScarcityForm lang={lang} newPrice={calc.newPriceReference} value={scarcity} onChange={setScarcity} />}
          <p className="mt-4 text-sm font-bold">{t("¿Por qué este precio? (opcional)", "Why this price? (optional)")}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {REASONS.map((r) => <button key={r.es} type="button" onClick={() => setReason(reason === r.es ? "" : r.es)} className={cn("rounded-full border px-3 py-1.5 text-sm font-bold", reason === r.es ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 bg-white")}>{r[lang]}</button>)}
          </div>
          <button className={`${btnPrimary} mt-4`} disabled={busy || !(num(myList) > 0) || !(num(myFloor) > 0) || num(myFloor) > num(myList) || (Number.isFinite(autoFloor) && num(myFloor) > 0 && num(myFloor) < autoFloor && !lowFloorOk) || Boolean(minProfitProblem) || (aboveNew && !scarcityComplete(scarcity))} onClick={() => approve(myList, myFloor)}>{busy ? t("Guardando…", "Saving…") : t("Guardar precio", "Save price")}</button>
          {num(myFloor) > num(myList) && <p className="mt-2 text-sm font-bold text-red-700">{t("Lo menos que aceptas no puede ser mayor al precio publicado.", "The lowest you'll accept can't be above the listing price.")}</p>}
          {!(num(myList) > 0) && <p className="mt-2 text-sm font-bold text-slate-600">{t("Escribe el precio para publicar (solo números, ej. 2999).", "Enter the listing price (numbers only, e.g. 2999).")}</p>}
          {num(myList) > 0 && !(num(myFloor) > 0) && <p className="mt-2 text-sm font-bold text-slate-600">{t("Escribe lo menos que aceptas (solo números).", "Enter the lowest you accept (numbers only).")}</p>}
          {aboveNew && !scarcityComplete(scarcity) && <p className="mt-2 text-sm font-bold text-slate-600">{t("Completa arriba por qué vale más que en tienda.", "Complete above why it's worth more than in stores.")}</p>}
          {(Number.isFinite(autoFloor) && num(myFloor) > 0 && num(myFloor) < autoFloor && !lowFloorOk) && <p className="mt-2 text-sm font-bold text-slate-600">{t("Lo menos que aceptas quedó debajo de lo automático: marca la casilla roja o toca «Usar».", "Your lowest is below the automatic floor: tick the red box or tap “Use”.")}</p>}
          {leavePriceButton}
        </div>
      )}

      {step === "publicar" && approved && (
        <div className={card}>
          <p className="flex items-center gap-1.5 text-sm font-bold text-emerald-700"><CircleCheck className="h-4 w-4" aria-hidden />{t("Precio guardado", "Price saved")}: {fmtMoney(approved.list, lang)}</p>
          <p className="mt-2 text-2xl font-black leading-tight">{t("¡Listo para publicar!", "Ready to list!")}</p>
          <p className="text-sm text-slate-500">{t("Copia la descripción y pégala en Marketplace.", "Copy the description and paste it into Marketplace.")}</p>
          <div className="mt-3 rounded-2xl border border-blue-200 bg-blue-50 p-3">
            {descState === "generando" && <p className="text-[15px] leading-relaxed">{t("Generando descripción… (unos segundos)", "Generating description… (a few seconds)")}</p>}
            {descState === "lista" && desc && (
              <>
                <p className="font-bold">{desc.title}</p>
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{desc.text}</p>
                {savedDescription === desc.description
                  ? <p className="mt-1 flex items-center gap-1 text-xs font-bold text-emerald-700"><CircleCheck className="h-3.5 w-3.5" aria-hidden />{t("Guardada en el producto", "Saved to the product")}</p>
                  : <button className="mt-1 text-sm font-black text-blue-700 underline" disabled={busy} onClick={() => saveDesc(desc.description, desc.version)}>{savedDescription !== null ? t("Usar esta (reemplaza la guardada)", "Use this (replaces the saved one)") : t("Guardar esta descripción", "Save this description")}</button>}
                <p className="mt-1 text-xs text-slate-500">{desc.source === "IA" ? t("Redactada con IA solo con tus datos y revisada por Reymen.", "Written by AI only from your data and checked by Reymen.") : t("Hecha con una plantilla a partir de tus datos. Revisada por Reymen.", "Made from a template with your data. Checked by Reymen.")}</p>
              </>
            )}
            {descState === "error" && (
              <>
                <p className="text-sm font-bold text-red-700">{descError} {t("Escríbela tú (puedes editar este texto) o toca «Otra» para reintentar.", "Write it yourself (you can edit this text) or tap “Another” to retry.")}</p>
                <textarea className={`${input} mt-2 text-base`} rows={3} value={manualDesc} onChange={(e) => setManualDesc(e.target.value)} maxLength={600} aria-label={t("Descripción", "Description")} />
                <p className="mt-1 text-xs text-slate-500">{t("No pongas tu costo ni lo menos que aceptas.", "Don't include your cost or the lowest you accept.")}</p>
                {savedDescription === manualDesc.trim()
                  ? <p className="mt-1 text-xs font-bold text-emerald-700">{t("Guardada en el producto", "Saved to the product")}</p>
                  : <button className="mt-1 text-sm font-black text-blue-700 underline" disabled={busy || !manualDesc.trim()} onClick={() => saveDesc(manualDesc)}>{t("Guardar este texto", "Save this text")}</button>}
              </>
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <CopyButton className={btnPrimary} lang={lang} disabled={descState === "generando" || descState === "error"} text={desc?.text ?? ""} label={descState === "generando" ? t("Espera…", "Wait…") : t("Copiar", "Copy")} />
            <button className={btnSecondary} disabled={descState === "generando"} onClick={() => generate(variantN)}><RefreshCw className="h-4 w-4" aria-hidden />{t("Otra", "Another")}</button>
          </div>
          <a href="https://www.facebook.com/marketplace/create/item" target="_blank" rel="noopener noreferrer" className={`${btnSoft} mt-2`}><ExternalLink className="h-4 w-4" aria-hidden />{t("Abrir Marketplace", "Open Marketplace")}</a>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {productId && <Link href={`/portal/reventa/producto/${productId}`} className={btnSoft}>{t("Ver producto", "View product")}</Link>}
            <button className={btnSoft} onClick={() => { router.push("/portal/reventa?v=agregar"); window.location.reload(); }}><Plus className="h-4 w-4" aria-hidden />{t("Agregar otro", "Add another")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
