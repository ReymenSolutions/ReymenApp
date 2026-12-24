"use client";

import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, Link2 } from "lucide-react";
import { toast } from "sonner";
import { approveResalePrice, readResalePriceFromLink, researchResalePrice } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CONDITION_LABEL, FLAG_LABEL, SOURCE_LABEL, fmtDateTime, fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import { cn } from "@/lib/utils";
import { ScarcityForm, emptyScarcity, scarcityComplete, toScarcityPayload, type ScarcityValue } from "./ScarcityForm";
import { btnPrimary, btnSecondary, btnSoft, card, input } from "./ui";
import { ResaleConflictNotice, useResaleConflict } from "./ResaleConflictNotice";
import { useUnsavedForm, useResaleReview } from "./UnsavedChanges";
import { useFreshRefresh } from "./useFreshRefresh";

type Calc = { newPriceReference: string | null; marketCeiling: string | null; profitableFloor: string | null; suggestedListPrice: string | null; suggestedFloorPrice: string | null; steps: string[]; confidence: string; flags: string[]; costTotal: string | null };
type Approved = { listPrice: string; floorPrice: string; steps: string[]; isManual: boolean; profitAtList: string | null; profitAtFloor: string | null; approvedAt: string; overrideReason: string | null };
type Ev = { id: string; source: string; sourceName: string; url: string | null; price: string; sold: boolean; observedAt: string; condition: string };

const SOURCES = ["TIENDA_OFICIAL", "RETAIL", "MARKETPLACE_VENDIDO", "MARKETPLACE_PUBLICADO", "USUARIO"] as const;
const QUICK_REASONS = [
  { es: "Conozco el mercado", en: "I know the market" },
  { es: "Precio de tienda confirmado", en: "Store price confirmed" },
  { es: "Quiero venderla rápido", en: "I want to sell it fast" },
  { es: "Pieza difícil de conseguir", en: "Hard-to-find item" },
];
const num = (v: string | null | undefined) => (v ? Number(String(v).replace(/[$,\s]/g, "")) : NaN);

/**
 * Precio explicado (spec §6 y prototipo): «Nuevo cuesta aprox. $X · publícalo en $Y · ganas $Z · no bajes de $P».
 * Si no hay precio verificado lo dice. Los cálculos los hace el servidor; aquí solo se muestran.
 */
type PriceProps = { lang: Lang; productId: string; version: number; soldOut?: boolean; lost?: boolean; condition: string; hasCost: boolean; minProfitSet: boolean; approved: Approved | null; calc: Calc; evidence: Ev[]; history: { id: string; list: string | null; floor: string | null; at: string; reason: string | null; profitAtList: string | null; profitAtFloor: string | null; minProfit?: string | null; previousMinProfit?: string | null }[] };

export function PriceSection(props: PriceProps) {
  const [editing, setEditing] = useState(false);
  const [reopenOnReview, setReopenOnReview] = useState<number | null>(null);
  const [snapshot, setSnapshot] = useState(props);
  if (!editing && snapshot !== props) setSnapshot(props);
  return <PriceSectionContent key={snapshot.version} {...snapshot} onDirty={setEditing} onReview={setReopenOnReview} openOnMount={reopenOnReview === snapshot.version && !snapshot.soldOut} />;
}

function PriceSectionContent(props: PriceProps & { onDirty: (dirty: boolean) => void; onReview: (version: number) => void; openOnMount: boolean }) {
  const { lang, calc, approved } = props;
  const { reviewing } = useResaleReview();
  const t = tr(lang);
  const [mode, setMode] = useState<"view" | "evidence" | "approve">(props.openOnMount ? "approve" : approved ? "view" : props.evidence.length ? "approve" : "evidence");
  const cost = num(calc.costTotal);
  // Verde solo si la fuente es confiable Y el precio deja la ganancia pedida; si no, amarillo con la explicación.
  const verified = calc.confidence === "ALTA" && !calc.flags.includes("MARGEN_INSUFICIENTE");
  const hasSuggestion = Boolean(calc.suggestedListPrice);

  return (
    <div className={card}>
      {!approved && mode === "view" && <p className="text-slate-500">{t("Guardando…", "Saving…")}</p>}
      {approved && mode === "view" && (
        <>
          <p className="text-slate-500">{t("Precio aprobado", "Approved price")}{approved.isManual ? ` · ${t("manual", "manual")}` : ""}</p>
          <p className="text-5xl font-black tracking-tight">{fmtMoney(approved.listPrice, lang)}</p>
          {approved.profitAtList && (Number(approved.profitAtList) < 0
            ? <p className="mt-1 font-bold text-red-700">{t("Si se vende en eso, perderías", "If sold at that, you'd lose")} {fmtMoney(Math.abs(Number(approved.profitAtList)), lang)}.</p>
            : <p className="mt-1">{t("Si se vende en eso, ganas", "If sold at that, you make")} <b className="text-emerald-700">{fmtMoney(approved.profitAtList, lang)}</b>.</p>)}
          <p>{t("Mínimo que aceptas", "Lowest you accept")} <b>{fmtMoney(approved.floorPrice, lang)}</b>{approved.profitAtFloor ? (Number(approved.profitAtFloor) < 0 ? ` (${t("perderías", "you'd lose")} ${fmtMoney(Math.abs(Number(approved.profitAtFloor)), lang)})` : ` (${t("ganas", "profit")} ${fmtMoney(approved.profitAtFloor, lang)})`) : ""}.<span className="block text-xs font-normal text-slate-500">{t("Es el precio más bajo al que tú decides vender. Solo tú lo ves.", "This is the lowest price you’re willing to sell for. Only you see it.")}</span></p>
          <p className="mt-1 text-xs text-slate-500" data-testid="profit-includes">{t("La ganancia ya descuenta tu costo y tus gastos extra. Si pagas envío o comisión aparte, súmalos en «Corregir datos» → «Gastos extra por pieza»; si no, no están incluidos.", "Profit already subtracts your cost and extra costs. If you pay shipping or a fee separately, add it in “Edit details” → “Extra costs per item”; otherwise it isn't included.")}</p>
          {calc.profitableFloor !== null && Number(approved.floorPrice) !== Number(calc.profitableFloor) && (
            <p className="text-sm font-bold text-amber-800">{t("Mínimo puesto a mano", "Manually set floor")} · {t("Automático", "Automatic")} {fmtMoney(calc.profitableFloor, lang)}</p>
          )}
          {approved.steps.length > 0 && <p className="text-sm text-slate-600">{t("Si te regatean, puedes ofrecer", "If they haggle, you can offer")}: {approved.steps.map((s) => fmtMoney(s, lang)).join(", ")}</p>}
          {approved.overrideReason && <p className="mt-1 text-xs text-slate-500">{t("Motivo", "Reason")}: {approved.overrideReason}</p>}
          {props.soldOut ? (
            <p className="mt-3 rounded-xl bg-slate-50 p-2 text-sm text-slate-600">{props.lost ? t("Pieza dañada o perdida: este precio queda como historial. Si fue un error, deshazlo arriba.", "Damaged or lost item: this price stays as history. If it was a mistake, undo it above.") : t("Producto vendido: este precio queda como historial. Si te llegan más piezas, súmalas en «Corregir datos» y podrás cambiarlo.", "Sold product: this price stays as history. If you get more items, add them in “Edit details” to change it.")}</p>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button className={btnSecondary} disabled={reviewing} onClick={() => setMode("approve")}>{t("Cambiar precio", "Change price")}</button>
              <button className={btnSoft} disabled={reviewing} onClick={() => setMode("evidence")}>{t("Revisar precio", "Re-check price")}</button>
            </div>
          )}
          {props.history.length > 0 && (
            <details className="mt-3 text-sm"><summary className="cursor-pointer font-bold text-slate-600">{t("Historial de precio y ganancia", "Price and profit history")}</summary>
              <ul className="mt-1 divide-y text-slate-600" data-testid="price-history">
                {props.history.map((h) => (
                  <li key={h.id} className="py-2">
                    <p>{fmtDateTime(h.at, lang)}{h.reason ? ` · ${h.reason}` : ""}</p>
                    {h.list !== null && <p>{t("Publicado", "Listed")} {fmtMoney(h.list, lang)} · {t("Mínimo que aceptas", "Lowest you accept")} {fmtMoney(h.floor, lang)}</p>}
                    {h.profitAtList !== null && <p>{t("Ganancia al precio publicado", "Profit at listing price")} {fmtMoney(h.profitAtList, lang)} · {t("al mínimo", "at the lowest price")} {fmtMoney(h.profitAtFloor, lang)}</p>}
                    {h.previousMinProfit !== h.minProfit && <p>{t("Ganancia mínima", "Minimum profit")} {h.previousMinProfit ? fmtMoney(h.previousMinProfit, lang) : t("general", "general")} → {h.minProfit ? fmtMoney(h.minProfit, lang) : t("general", "general")}</p>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {mode === "evidence" && <EvidenceForm {...props} onDone={() => setMode("approve")} onCancel={approved ? () => setMode("view") : undefined} />}

      {mode === "approve" && (
        <>
          {approved && (
            <p className="mb-3 rounded-xl bg-emerald-50 p-2 text-sm" data-testid="current-approved-price">
              {t("Tu precio aprobado sigue siendo", "Your approved price is still")} <b>{fmtMoney(approved.listPrice, lang)}</b> ({t("no bajes de", "don't go below")} {fmtMoney(approved.floorPrice, lang)}). {t("No cambia hasta que apruebes otro; si cancelas, se queda igual.", "It won't change until you approve another one; cancel keeps it.")}
            </p>
          )}
          {!props.hasCost && <Warn>{FLAG_LABEL.SIN_COSTO[lang]}</Warn>}
          {hasSuggestion ? (
            <div className="text-center">
              <p className="text-slate-500">{approved ? t("Sugerencia del sistema", "System suggestion") : t("Te conviene publicarlo en", "You should list it at")}</p>
              <p className="text-5xl font-black tracking-tight">{fmtMoney(calc.suggestedListPrice, lang)}</p>
              <div className={cn("mt-3 rounded-2xl border p-3 text-left", verified ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50")}>
                <p className="flex items-center gap-1.5 font-black">{verified ? <><CircleCheck className="h-5 w-5 text-emerald-600" aria-hidden />{t("Precio revisado", "Price checked")}</> : <><CircleAlert className="h-5 w-5 text-amber-600" aria-hidden />{t("Precio por confirmar", "Price to confirm")}</>}</p>
                {calc.newPriceReference && <p>{t("En tienda (nuevo) cuesta aprox.", "In stores (new) it costs about")} {fmtMoney(calc.newPriceReference, lang)}.</p>}
                {Number.isFinite(cost) && <p>{t("Si se vende en", "If sold at")} {fmtMoney(calc.suggestedListPrice, lang)}, {t("ganas", "you make")} <b>{fmtMoney(num(calc.suggestedListPrice) - cost, lang)}</b>.</p>}
                {calc.suggestedFloorPrice && <p>{t("Mínimo que aceptas", "Lowest you accept")} <b>{fmtMoney(calc.suggestedFloorPrice, lang)}</b>.<span className="block text-xs font-normal text-slate-500">{t("Es el precio más bajo al que tú decides vender. Solo tú lo ves.", "This is the lowest price you’re willing to sell for. Only you see it.")}</span></p>}
                {!verified && <p className="mt-1 text-sm">{t("Las fuentes no alcanzan para darlo por seguro. Confírmalo tú.", "Sources aren't enough to be sure. Please confirm.")}</p>}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3">
              <p className="font-black">{t("No encontré un precio seguro.", "I couldn't find a safe price.")}</p>
              <p className="text-sm">{t("¿En cuánto la quieres vender? Puedes poner tu precio o agregar precios de referencia.", "What price do you want? Set your own or add reference prices.")}</p>
              {calc.newPriceReference && <p className="mt-1 text-sm">{t("En tienda (nuevo) cuesta aprox.", "In stores (new) it costs about")} {fmtMoney(calc.newPriceReference, lang)}.</p>}
            </div>
          )}
          {calc.flags.filter((f) => f !== "SIN_COSTO").map((f) => <p key={f} className="mt-2 text-sm text-amber-800">• {FLAG_LABEL[f]?.[lang] ?? f}</p>)}
          {calc.profitableFloor && calc.flags.includes("MARGEN_INSUFICIENTE") && <p className="mt-1 text-sm text-amber-800">{t("Para tu ganancia mínima necesitarías", "For your minimum profit you'd need")} {fmtMoney(calc.profitableFloor, lang)}.</p>}
          {/* key: al llegar un cálculo nuevo (tras revisar fuentes) el formulario se reinicia con la sugerencia. */}
          <ApproveForm key={`${calc.suggestedListPrice}-${calc.suggestedFloorPrice}-${calc.confidence}`} {...props} onApproved={() => setMode("view")} onCancel={approved ? () => setMode("view") : () => setMode("evidence")} />
        </>
      )}
    </div>
  );
}

function Warn({ children }: { children: React.ReactNode }) {
  return <p className="mb-2 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-800">{children}</p>;
}

function EvidenceForm({ lang, productId, condition, evidence, onDone, onCancel }: { lang: Lang; productId: string; condition: string; evidence: Ev[]; onDone: () => void; onCancel?: () => void }) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  const [rows, setRows] = useState([{ sourceType: "TIENDA_OFICIAL" as (typeof SOURCES)[number], sourceName: "", sourceUrl: "", observedPrice: "", isSoldPrice: false, sameCondition: true }]);
  const [busy, setBusy] = useState(false);
  const [readMsg, setReadMsg] = useState<Record<number, { ok: boolean; text: string }>>({});
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  /** Lee el precio de la página pegada y lo pone en el campo para que la usuaria lo confirme. */
  async function readLink(i: number, url: string) {
    setBusy(true);
    setReadMsg((m) => ({ ...m, [i]: { ok: true, text: t("Leyendo la página…", "Reading the page…") } }));
    let msg: { ok: boolean; text: string };
    try {
      const r = await readResalePriceFromLink(url);
      if (r.ok) {
        set(i, { observedPrice: String(r.result.price) });
        msg = { ok: true, text: t(`Encontré ${fmtMoney(r.result.price, lang)} en ${r.result.host}. Revisa que sea el mismo producto y color.`, `Found ${fmtMoney(r.result.price, lang)} on ${r.result.host}. Check it's the same product and color.`) };
      } else {
        msg = { ok: false, text: r.error === "SIN_PRECIO" ? t("Abrí la página pero no encontré el precio. Escríbelo tú abajo.", "I opened the page but couldn't find the price. Type it below.") : t("No pude abrir esa página. Escribe el precio abajo.", "I couldn't open that page. Type the price below.") };
      }
    } catch (e) { msg = { ok: false, text: getErrorMessage(e, t("No se pudo leer el enlace. Escribe el precio abajo.", "Couldn't read the link. Type the price below.")) }; }
    setReadMsg((m) => ({ ...m, [i]: msg }));
    setBusy(false);
  }
  async function submit() {
    setBusy(true);
    try {
      const clean = rows.filter((r) => r.observedPrice.trim());
      if (!clean.length) throw new Error(t("Escribe al menos un precio", "Enter at least one price"));
      const r = await researchResalePrice(productId, clean.map((x) => ({
        sourceType: x.isSoldPrice && x.sourceType.startsWith("MARKETPLACE") ? "MARKETPLACE_VENDIDO" : x.sourceType,
        sourceName: x.sourceName.trim() || SOURCE_LABEL[x.sourceType][lang],
        sourceUrl: x.sourceUrl || null,
        observedPrice: x.observedPrice,
        // Precio de nueva → estado nuevo; comparables de Marketplace → mismo estado que el producto si así lo marcó.
        condition: (x.sourceType === "TIENDA_OFICIAL" || x.sourceType === "RETAIL" || x.sourceType === "USUARIO") ? "NUEVO_CON_ETIQUETA" : x.sameCondition ? (condition as "NUEVO_CON_ETIQUETA") : "DESCONOCIDO",
        isSoldPrice: x.isSoldPrice,
        differences: x.sameCondition ? [] : ["OTRO_ESTADO"],
      })));
      await refreshNow();
      toast.success(r.confidence === "ALTA" ? t("Precio revisado", "Price checked") : t("Listo. Revisa la sugerencia.", "Done. Review the suggestion."));
      onDone();
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar", "Could not save"))); }
    finally { setBusy(false); }
  }
  return (
    <>
      <p className="text-2xl font-black leading-tight">{t("¿En cuánto se vende?", "What does it sell for?")}</p>
      <p className="mb-3 text-sm text-slate-500">{t("Pega el enlace de la tienda y toca «Leer»: Reymen toma el precio de la página. Si no puede, escríbelo tú. Si sabes en cuánto se ha vendido en Marketplace, agrégalo como otra fuente.", "Paste the store link and tap “Read”: Reymen takes the price from the page. If it can't, type it. If you know what it sold for on Marketplace, add it as another source.")}</p>
      {evidence.length > 0 && <p className="mb-2 text-xs text-slate-500">{t("Última revisión", "Last check")}: {evidence.map((e) => `${e.source} ${fmtMoney(e.price, lang)}`).join(" · ")}</p>}
      {rows.map((r, i) => (
        <div key={i} className="mb-3 rounded-2xl bg-slate-50 p-3">
          <div className="flex flex-wrap gap-1.5">
            {SOURCES.map((s) => <button key={s} type="button" onClick={() => set(i, { sourceType: s })} className={cn("rounded-full border px-2.5 py-1 text-xs font-bold", r.sourceType === s ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 bg-white")}>{SOURCE_LABEL[s][lang]}</button>)}
          </div>
          {r.sourceType !== "USUARIO" && (
            <div className="mt-2 flex gap-2">
              <input className={`${input} text-base`} placeholder={t("Pega el enlace o escribe la tienda", "Paste the link or type the store")} value={r.sourceUrl || r.sourceName} onChange={(e) => (e.target.value.startsWith("http") ? set(i, { sourceUrl: e.target.value, sourceName: "" }) : set(i, { sourceName: e.target.value, sourceUrl: "" }))} />
              <button type="button" disabled={busy || !r.sourceUrl} onClick={() => readLink(i, r.sourceUrl)} className="shrink-0 rounded-2xl bg-blue-50 px-3 text-sm font-black text-blue-800 ring-1 ring-blue-200 disabled:opacity-40" title={r.sourceUrl ? undefined : t("Primero pega un enlace", "Paste a link first")}><Link2 className="mx-auto h-4 w-4" aria-hidden />{t("Leer", "Read")}</button>
            </div>
          )}
          {r.sourceType !== "USUARIO" && readMsg[i] && <p className={cn("mt-1 text-sm font-bold", readMsg[i].ok ? "text-emerald-700" : "text-red-700")} role="status">{readMsg[i].text}</p>}
          <input className={`${input} mt-2`} inputMode="decimal" placeholder={t("Precio $", "Price $")} value={r.observedPrice} onChange={(e) => set(i, { observedPrice: e.target.value })} />
          {r.sourceType.startsWith("MARKETPLACE") && (
            <div className="mt-2 space-y-1 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={r.isSoldPrice} onChange={(e) => set(i, { isSoldPrice: e.target.checked })} />{t("Se vendió en ese precio", "It sold at that price")}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={r.sameCondition} onChange={(e) => set(i, { sameCondition: e.target.checked })} />{t(`Mismo estado (${CONDITION_LABEL[condition][lang]})`, `Same condition (${CONDITION_LABEL[condition][lang]})`)}</label>
            </div>
          )}
        </div>
      ))}
      {rows.length < 6 && <button className={btnSoft} onClick={() => setRows((r) => [...r, { sourceType: "MARKETPLACE_VENDIDO", sourceName: "", sourceUrl: "", observedPrice: "", isSoldPrice: true, sameCondition: true }])}>+ {t("Otra fuente", "Another source")}</button>}
      <button className={`${btnPrimary} mt-2`} disabled={busy} onClick={submit}>{busy ? t("Calculando…", "Calculating…") : t("Calcular precio", "Calculate price")}</button>
      {onCancel && <button className={`${btnSoft} mt-2`} onClick={onCancel}>{t("Cancelar", "Cancel")}</button>}
    </>
  );
}

function ApproveForm({ lang, productId, version, calc, approved, onCancel, onApproved, onDirty, onReview, openOnMount }: {
  lang: Lang; productId: string; version: number; calc: Calc; approved: Approved | null;
  onCancel: () => void; onApproved: () => void; onDirty: (dirty: boolean) => void;
  onReview: (version: number) => void; openOnMount: boolean;
}) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  // Con un precio ya aprobado, «Cambiar precio» parte de ese (no de la sugerencia, que puede ser otra).
  const [seenVersion] = useState(version);
  const conflict = useResaleConflict((current, renderedVersion) => {
    if (current.kind === "product" && !current.deleted) onReview(renderedVersion);
    onDirty(false);
    onCancel();
  });
  const [list, setList] = useState(approved?.listPrice ?? calc.suggestedListPrice ?? "");
  // Sin piso sugerido, se propone lo mínimo que deja tu ganancia (o tu costo si no pediste ganancia mínima).
  const [floor, setFloor] = useState(approved?.floorPrice ?? calc.suggestedFloorPrice ?? calc.profitableFloor ?? "");
  // Ronda 6: el precio intermedio que ella no tocó se recalcula solo; uno viejo fuera de rango ya no bloquea.
  // Ronda 13: el intermedio que ella no escribió nunca se arrastra: se recalcula del precio y el piso nuevos.
  const [step, setStep] = useState("");
  const [stepTouched, setStepTouched] = useState(false);
  // Ronda 8: el piso automático es costo + gastos + ganancia mínima; bajarlo exige confirmarlo.
  const [lowFloorOk, setLowFloorOk] = useState(false);
  const [reason, setReason] = useState("");
  const [scarcity, setScarcity] = useState<ScarcityValue>(emptyScarcity);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState(openOnMount || !calc.suggestedListPrice || !calc.suggestedFloorPrice);
  const L = num(list);
  const F = num(floor);
  const S = num(step);
  const stepInRange = !step.trim() || (Number.isFinite(S) && S > F && S < L);
  // Si ella no lo escribió, se manda vacío: el servidor lo calcula como el punto medio entre su precio y su piso.
  const stepToSend = stepTouched ? step : "";
  const autoStep = Number.isFinite(L) && Number.isFinite(F) && L - F >= 20 ? Math.floor((L + F) / 2) : null;
  const stepProblem = stepTouched && !stepInRange;
  const autoFloor = num(calc.profitableFloor);
  const costTotal = num(calc.costTotal);
  const belowAuto = Number.isFinite(autoFloor) && Number.isFinite(F) && F > 0 && F < autoFloor;
  const aboveNew = calc.newPriceReference && L > num(calc.newPriceReference);
  const needsReason = Boolean((calc.marketCeiling && L > num(calc.marketCeiling)) || (calc.profitableFloor && F < num(calc.profitableFloor)) || aboveNew);
  const manual = calc.confidence === "INSUFICIENTE" || calc.confidence === "BAJA" || !calc.marketCeiling;
  const needsConfirm = manual || calc.flags.includes("EVIDENCIA_VENCIDA") || calc.confidence === "MEDIA";

  const [initial] = useState({ list, floor });
  const dirty = list !== initial.list || floor !== initial.floor || stepTouched || Boolean(reason) || Boolean(scarcity.reason);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const leave = useUnsavedForm(dirty, () => submit(), () => {
    setList(initial.list); setFloor(initial.floor); setStep(""); setStepTouched(false); setReason(""); setScarcity(emptyScarcity);
  });

  async function submit(values?: { list: string; floor: string; step: string }, expected = seenVersion) {
    const v = values ?? { list, floor, step: stepToSend };
    if (!v.list || !v.floor || stepProblem || (belowAuto && !lowFloorOk) || (needsConfirm && !confirmed) || Boolean(aboveNew && !scarcityComplete(scarcity))) {
      toast.error(t("Revisa el precio, el mínimo que aceptas y las confirmaciones antes de guardar.", "Review the price, floor and confirmations before saving."));
      return false;
    }
    setBusy(true);
    try {
      const r = await approveResalePrice(productId, { version: expected, listPrice: v.list, floorPrice: v.floor, steps: v.step.trim() ? [v.step] : [], overrideReason: reason || null, scarcity: aboveNew ? toScarcityPayload(scarcity) : null, confirmedManual: confirmed, belowMinProfitConfirmed: lowFloorOk });
      if ("conflict" in r) {
        conflict.show(r.conflict, r.conflict.kind === "product" && !r.conflict.deleted && r.conflict.quantity > 0 ? (fresh) => void submit(v, fresh.version) : undefined);
        return false;
      }
      conflict.clear();
      onDirty(false);
      await refreshNow();
      toast.success(t("Listo, precio guardado", "Price saved"));
      onApproved();
      return true;
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo aprobar", "Could not approve"))); return false; }
    finally { setBusy(false); }
  }

  return (
    <div className="mt-3">
      <ResaleConflictNotice lang={lang} notice={conflict.notice} review={conflict.review} busy={busy || conflict.reviewing} field="price" />
      <fieldset className="min-w-0" disabled={busy || conflict.reviewing || Boolean(conflict.notice)}>
      {!custom ? (
        <div className="grid grid-cols-2 gap-2">
          <button className={btnPrimary} onClick={() => { setCustom(false); void submit({ list: calc.suggestedListPrice ?? "", floor: calc.suggestedFloorPrice ?? "", step: calc.steps[0] ?? "" }); }} disabled={busy || (needsConfirm && !confirmed)}>{t("Usar este precio", "Use this price")}</button>
          <button className={btnSecondary} onClick={() => setCustom(true)}>{t("Cambiar precio", "Change price")}</button>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-sm font-bold">{t("Precio para publicar", "Listing price")}<input className={input} inputMode="decimal" value={list} onChange={(e) => setList(e.target.value)} /></label>
          <label className="block text-sm font-bold">{t("Mínimo que aceptas (solo tú lo ves)", "Lowest you’ll accept (only you see it)")}<input className={input} inputMode="decimal" value={floor} onChange={(e) => { setFloor(e.target.value); setLowFloorOk(false); }} /></label>
          {Number.isFinite(autoFloor) && (
            <div className="rounded-xl bg-blue-50 p-2 text-sm" data-testid="auto-floor">
              <p>{t("Mínimo automático", "Automatic floor")}: <b>{fmtMoney(autoFloor, lang)}</b> <span className="text-xs text-slate-600">({t(`costo y gastos ${fmtMoney(costTotal, lang)} + ganancia mínima ${fmtMoney(autoFloor - costTotal, lang)}`, `cost and extras ${fmtMoney(costTotal, lang)} + min profit ${fmtMoney(autoFloor - costTotal, lang)}`)})</span></p>
              {F !== autoFloor && <button type="button" className="mt-1 text-sm font-black text-blue-700 underline" onClick={() => { setFloor(String(autoFloor)); setLowFloorOk(false); }}>{t(`Usar ${fmtMoney(autoFloor, lang)}`, `Use ${fmtMoney(autoFloor, lang)}`)}</button>}
            </div>
          )}
          {belowAuto && (
            <label className="flex items-start gap-2 rounded-xl border-2 border-red-200 bg-red-50 p-2 text-sm font-bold text-red-700">
              <input type="checkbox" className="mt-1 h-5 w-5" checked={lowFloorOk} onChange={(e) => setLowFloorOk(e.target.checked)} />
              {t(`Sí, lo bajo de ${fmtMoney(autoFloor, lang)}: si lo vendo en ${fmtMoney(F, lang)} ganaría ${fmtMoney(F - costTotal, lang)}, menos que mi mínimo.`, `Yes, I lower it from ${fmtMoney(autoFloor, lang)}: selling at ${fmtMoney(F, lang)} I'd make ${fmtMoney(F - costTotal, lang)}, below my minimum.`)}
            </label>
          )}
          <label className="block text-sm font-bold">{t("Precio intermedio para regateo (opcional)", "Middle price for haggling (optional)")}<input className={input} inputMode="decimal" placeholder={autoStep ? t(`Se calcula solo: ${fmtMoney(autoStep, lang)}`, `Calculated: ${fmtMoney(autoStep, lang)}`) : t("Se calcula solo", "Calculated for you")} value={stepTouched ? step : ""} onChange={(e) => { setStepTouched(true); setStep(e.target.value); }} /></label>
          {!stepTouched && <p className="-mt-1 text-xs text-slate-500" data-testid="auto-step">{autoStep ? t(`Si lo dejas vacío: ${fmtMoney(autoStep, lang)} (la mitad entre tu precio y lo menos que aceptas).`, `If empty: ${fmtMoney(autoStep, lang)} (halfway between your price and your lowest).`) : t("Tu precio y lo menos que aceptas están muy cerca: no hace falta precio intermedio.", "Your price and your lowest are very close: no middle price needed.")}</p>}
          {Number.isFinite(L) && Number.isFinite(num(calc.costTotal)) && (
            <p className="text-sm">
              <span className={L - num(calc.costTotal) < 0 ? "font-bold text-red-700" : ""}>{L - num(calc.costTotal) < 0 ? t("Si se vende en ese precio, perderías", "At that price you'd lose") : t("Si se vende en ese precio, ganarías", "At that price you'd make")} <b>{fmtMoney(Math.abs(L - num(calc.costTotal)), lang)}</b></span>
              {Number.isFinite(F) && <> · <span className={F - num(calc.costTotal) < 0 ? "font-bold text-red-700" : ""}>{F - num(calc.costTotal) < 0 ? t("en lo menos que aceptas perderías", "at your lowest you'd lose") : t("en lo menos que aceptas ganarías", "at your lowest you'd make")} <b>{fmtMoney(Math.abs(F - num(calc.costTotal)), lang)}</b></span></>}
            </p>
          )}
          {aboveNew && calc.newPriceReference && <ScarcityForm lang={lang} newPrice={calc.newPriceReference} value={scarcity} onChange={setScarcity} />}
          {needsReason && (
            <div>
              <p className="text-sm font-bold">{t("¿Por qué este precio? (opcional)", "Why this price? (optional)")}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {QUICK_REASONS.map((r) => <button key={r.es} type="button" onClick={() => setReason(reason === r.es ? "" : r.es)} className={cn("rounded-full border px-3 py-1.5 text-sm font-bold", reason === r.es ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 bg-white")}>{r[lang]}</button>)}
              </div>
            </div>
          )}
          <button className={btnPrimary} onClick={() => submit()} disabled={busy || !list || !floor || stepProblem || (belowAuto && !lowFloorOk) || (needsConfirm && !confirmed) || Boolean(aboveNew && !scarcityComplete(scarcity))}>{busy ? t("Guardando…", "Saving…") : t("Aprobar precio", "Approve price")}</button>
          {(() => {
            // Por qué el botón está apagado, en palabras simples.
            const why = !(L > 0) ? t("Escribe el precio para publicar (solo números, ej. 2999).", "Enter the listing price (numbers only, e.g. 2999).")
              : !(F > 0) ? t("Escribe lo menos que aceptas (solo números).", "Enter the lowest you accept (numbers only).")
              : F > L ? t("Lo menos que aceptas no puede ser mayor al precio publicado.", "The lowest you accept can't be above the listing price.")
              : belowAuto && !lowFloorOk ? t("Elegiste un mínimo menor al calculado. Marca la casilla roja para confirmarlo o usa el mínimo automático.", "You chose a lower minimum than calculated. Check the red box to confirm or use the automatic minimum.")
              : stepProblem ? t(`El precio intermedio debe quedar entre lo menos que aceptas (${fmtMoney(F, lang)}) y el precio publicado (${fmtMoney(L, lang)}). Cámbialo o bórralo.`, `The middle price must be between your lowest (${fmtMoney(F, lang)}) and the listing price (${fmtMoney(L, lang)}). Change or clear it.`)
              : aboveNew && !scarcityComplete(scarcity) ? t("Completa arriba por qué vale más que en tienda.", "Complete above why it's worth more than in stores.")
              : needsConfirm && !confirmed ? t("Marca la casilla de abajo para confirmar.", "Tick the box below to confirm.")
              : null;
            return why ? <p className="text-sm font-bold text-slate-600">{why}</p> : null;
          })()}
        </div>
      )}
      {needsConfirm && <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-5 w-5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{manual ? t("Entiendo que este precio no está verificado y lo decido yo.", "I understand this price isn't verified and I decide it.") : t("Revisé la sugerencia y la confirmo.", "I reviewed and confirm the suggestion.")}</label>}
      </fieldset>
      <button className={`${btnSoft} mt-2`} onClick={() => leave(onCancel)}>{t("Atrás", "Back")}</button>
    </div>
  );
}
