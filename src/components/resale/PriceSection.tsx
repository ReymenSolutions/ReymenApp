"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { approveResalePrice, researchResalePrice } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CONDITION_LABEL, FLAG_LABEL, SOURCE_LABEL, fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import { cn } from "@/lib/utils";
import { btnPrimary, btnSecondary, btnSoft, card, input } from "./ui";

type Calc = { newPriceReference: string | null; marketCeiling: string | null; profitableFloor: string | null; suggestedListPrice: string | null; suggestedFloorPrice: string | null; steps: string[]; confidence: string; flags: string[]; costTotal: string | null };
type Approved = { listPrice: string; floorPrice: string; steps: string[]; isManual: boolean; profitAtList: string | null; profitAtFloor: string | null; approvedAt: string; overrideReason: string | null };
type Ev = { id: string; source: string; sourceName: string; url: string | null; price: string; sold: boolean; observedAt: string; condition: string };

const SOURCES = ["TIENDA_OFICIAL", "RETAIL", "MARKETPLACE_VENDIDO", "MARKETPLACE_PUBLICADO", "USUARIO"] as const;
const num = (v: string | null | undefined) => (v ? Number(String(v).replace(/[$,\s]/g, "")) : NaN);

/**
 * Precio explicado (spec §6 y prototipo): «Nueva cuesta aprox. $X · publícala en $Y · ganas $Z · no la bajes de $P».
 * Si no hay precio verificado lo dice. Los cálculos los hace el servidor; aquí solo se muestran.
 */
export function PriceSection(props: { lang: Lang; productId: string; condition: string; hasCost: boolean; minProfitSet: boolean; approved: Approved | null; calc: Calc; evidence: Ev[]; history: { id: string; list: string; floor: string; at: string; reason: string | null }[] }) {
  const { lang, calc, approved } = props;
  const t = tr(lang);
  const [mode, setMode] = useState<"view" | "evidence" | "approve">(approved ? "view" : props.evidence.length ? "approve" : "evidence");
  const cost = num(calc.costTotal);
  const verified = calc.confidence === "ALTA";
  const hasSuggestion = Boolean(calc.suggestedListPrice);

  return (
    <div className={card}>
      {!approved && mode === "view" && <p className="text-slate-500">{t("Guardando…", "Saving…")}</p>}
      {approved && mode === "view" && (
        <>
          <p className="text-slate-500">{t("Precio aprobado", "Approved price")}{approved.isManual ? ` · ${t("manual", "manual")}` : ""}</p>
          <p className="text-5xl font-black tracking-tight">{fmtMoney(approved.listPrice, lang)}</p>
          {approved.profitAtList && <p className="mt-1">{t("Si la vendes en eso, ganas", "If sold at that, you make")} <b className="text-emerald-700">{fmtMoney(approved.profitAtList, lang)}</b>.</p>}
          <p>{t("No la bajes de", "Don't go below")} <b>{fmtMoney(approved.floorPrice, lang)}</b>{approved.profitAtFloor ? ` (${t("ganas", "profit")} ${fmtMoney(approved.profitAtFloor, lang)})` : ""}.</p>
          {approved.steps.length > 0 && <p className="text-sm text-slate-600">{t("Si te regatean, puedes ofrecer", "If they haggle, you can offer")}: {approved.steps.map((s) => fmtMoney(s, lang)).join(", ")}</p>}
          {approved.overrideReason && <p className="mt-1 text-xs text-slate-500">{t("Motivo", "Reason")}: {approved.overrideReason}</p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button className={btnSecondary} onClick={() => setMode("approve")}>{t("Cambiar precio", "Change price")}</button>
            <button className={btnSoft} onClick={() => setMode("evidence")}>{t("Revisar precio", "Re-check price")}</button>
          </div>
          {props.history.length > 0 && (
            <details className="mt-3 text-sm"><summary className="cursor-pointer font-bold text-slate-600">{t("Precios anteriores", "Previous prices")}</summary>
              <ul className="mt-1 space-y-1 text-slate-600">{props.history.map((h) => <li key={h.id}>{new Date(h.at).toLocaleDateString()} · {fmtMoney(h.list, lang)} / {fmtMoney(h.floor, lang)}{h.reason ? ` · ${h.reason}` : ""}</li>)}</ul>
            </details>
          )}
        </>
      )}

      {mode === "evidence" && <EvidenceForm {...props} onDone={() => setMode("approve")} onCancel={approved ? () => setMode("view") : undefined} />}

      {mode === "approve" && (
        <>
          {!props.minProfitSet && <Warn>{FLAG_LABEL.SIN_GANANCIA_MINIMA[lang]}</Warn>}
          {!props.hasCost && <Warn>{FLAG_LABEL.SIN_COSTO[lang]}</Warn>}
          {hasSuggestion ? (
            <div className="text-center">
              <p className="text-slate-500">{t("Te conviene publicarla en", "You should list it at")}</p>
              <p className="text-5xl font-black tracking-tight">{fmtMoney(calc.suggestedListPrice, lang)}</p>
              <div className={cn("mt-3 rounded-2xl border p-3 text-left", verified ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50")}>
                <p className="flex items-center gap-1.5 font-black">{verified ? <><CircleCheck className="h-5 w-5 text-emerald-600" aria-hidden />{t("Precio revisado", "Price checked")}</> : <><CircleAlert className="h-5 w-5 text-amber-600" aria-hidden />{t("Precio por confirmar", "Price to confirm")}</>}</p>
                {calc.newPriceReference && <p>{t("Nueva cuesta aprox.", "New costs about")} {fmtMoney(calc.newPriceReference, lang)}.</p>}
                {Number.isFinite(cost) && <p>{t("Si la vendes en", "If sold at")} {fmtMoney(calc.suggestedListPrice, lang)}, {t("ganas", "you make")} <b>{fmtMoney(num(calc.suggestedListPrice) - cost, lang)}</b>.</p>}
                {calc.suggestedFloorPrice && <p>{t("No la bajes de", "Don't go below")} <b>{fmtMoney(calc.suggestedFloorPrice, lang)}</b>.</p>}
                {!verified && <p className="mt-1 text-sm">{t("Las fuentes no alcanzan para darlo por seguro. Confírmalo tú.", "Sources aren't enough to be sure. Please confirm.")}</p>}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3">
              <p className="font-black">{t("No encontré un precio seguro.", "I couldn't find a safe price.")}</p>
              <p className="text-sm">{t("¿En cuánto la quieres vender? Puedes poner tu precio o agregar precios de referencia.", "What price do you want? Set your own or add reference prices.")}</p>
              {calc.newPriceReference && <p className="mt-1 text-sm">{t("Nueva cuesta aprox.", "New costs about")} {fmtMoney(calc.newPriceReference, lang)}.</p>}
            </div>
          )}
          {calc.flags.filter((f) => f !== "SIN_GANANCIA_MINIMA" && f !== "SIN_COSTO").map((f) => <p key={f} className="mt-2 text-sm text-amber-800">• {FLAG_LABEL[f]?.[lang] ?? f}</p>)}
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
  const router = useRouter();
  const [rows, setRows] = useState([{ sourceType: "TIENDA_OFICIAL" as (typeof SOURCES)[number], sourceName: "", sourceUrl: "", observedPrice: "", isSoldPrice: false, sameCondition: true }]);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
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
      toast.success(r.confidence === "ALTA" ? t("Precio revisado", "Price checked") : t("Listo. Revisa la sugerencia.", "Done. Review the suggestion."));
      router.refresh();
      onDone();
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar", "Could not save"))); }
    finally { setBusy(false); }
  }
  return (
    <>
      <p className="text-2xl font-black leading-tight">{t("¿En cuánto se vende?", "What does it sell for?")}</p>
      <p className="mb-3 text-sm text-slate-500">{t("Busca el precio de nueva (tienda oficial o departamental) y, si puedes, lo que se ha vendido en Marketplace. Reymen no busca solo: tú pegas lo que encontraste.", "Look up the new price (official store or retailer) and, if you can, what sold on Marketplace. Reymen doesn't search on its own: you paste what you found.")}</p>
      {evidence.length > 0 && <p className="mb-2 text-xs text-slate-500">{t("Última revisión", "Last check")}: {evidence.map((e) => `${e.source} ${fmtMoney(e.price, lang)}`).join(" · ")}</p>}
      {rows.map((r, i) => (
        <div key={i} className="mb-3 rounded-2xl bg-slate-50 p-3">
          <div className="flex flex-wrap gap-1.5">
            {SOURCES.map((s) => <button key={s} type="button" onClick={() => set(i, { sourceType: s })} className={cn("rounded-full border px-2.5 py-1 text-xs font-bold", r.sourceType === s ? "border-[#0b5cff] bg-blue-50 text-[#0b3b8f]" : "border-slate-200 bg-white")}>{SOURCE_LABEL[s][lang]}</button>)}
          </div>
          <input className={`${input} mt-2`} inputMode="decimal" placeholder={t("Precio $", "Price $")} value={r.observedPrice} onChange={(e) => set(i, { observedPrice: e.target.value })} />
          {r.sourceType !== "USUARIO" && <input className={`${input} mt-2 text-base`} placeholder={t("Tienda o enlace (opcional)", "Store or link (optional)")} value={r.sourceUrl || r.sourceName} onChange={(e) => (e.target.value.startsWith("http") ? set(i, { sourceUrl: e.target.value, sourceName: "" }) : set(i, { sourceName: e.target.value, sourceUrl: "" }))} />}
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

function ApproveForm({ lang, productId, calc, approved, onCancel, onApproved }: { lang: Lang; productId: string; calc: Calc; approved: Approved | null; onCancel: () => void; onApproved: () => void }) {
  const t = tr(lang);
  const router = useRouter();
  const [list, setList] = useState(calc.suggestedListPrice ?? approved?.listPrice ?? "");
  const [floor, setFloor] = useState(calc.suggestedFloorPrice ?? approved?.floorPrice ?? "");
  const [step, setStep] = useState(calc.steps[0] ?? approved?.steps[0] ?? "");
  const [reason, setReason] = useState("");
  const [scarcity, setScarcity] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState(!calc.suggestedListPrice || !calc.suggestedFloorPrice);
  const L = num(list);
  const F = num(floor);
  const aboveNew = calc.newPriceReference && L > num(calc.newPriceReference);
  const needsReason = Boolean((calc.marketCeiling && L > num(calc.marketCeiling)) || (calc.profitableFloor && F < num(calc.profitableFloor)) || aboveNew);
  const manual = calc.confidence === "INSUFICIENTE" || calc.confidence === "BAJA" || !calc.marketCeiling;
  const needsConfirm = manual || calc.flags.includes("EVIDENCIA_VENCIDA") || calc.confidence === "MEDIA";

  async function submit() {
    setBusy(true);
    try {
      await approveResalePrice(productId, { listPrice: list, floorPrice: floor, steps: step.trim() ? [step] : [], overrideReason: reason || null, scarcityNote: scarcity || null, confirmedManual: confirmed });
      toast.success(t("Listo, precio guardado", "Price saved"));
      router.refresh();
      onApproved();
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo aprobar", "Could not approve"))); }
    finally { setBusy(false); }
  }

  return (
    <div className="mt-3">
      {!custom ? (
        <div className="grid grid-cols-2 gap-2">
          <button className={btnPrimary} onClick={() => { setCustom(false); void submit(); }} disabled={busy || (needsConfirm && !confirmed)}>{t("Usar este precio", "Use this price")}</button>
          <button className={btnSecondary} onClick={() => setCustom(true)}>{t("Cambiar precio", "Change price")}</button>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-sm font-bold">{t("Precio para publicar", "Listing price")}<input className={input} inputMode="decimal" value={list} onChange={(e) => setList(e.target.value)} /></label>
          <label className="block text-sm font-bold">{t("Lo menos que aceptas (piso, solo tú lo ves)", "Lowest you'll accept (floor, private)")}<input className={input} inputMode="decimal" value={floor} onChange={(e) => setFloor(e.target.value)} /></label>
          <label className="block text-sm font-bold">{t("Precio intermedio para regateo (opcional)", "Middle price for haggling (optional)")}<input className={input} inputMode="decimal" value={step} onChange={(e) => setStep(e.target.value)} /></label>
          {Number.isFinite(L) && Number.isFinite(num(calc.costTotal)) && <p className="text-sm">{t("Ganas", "Profit")}: <b>{fmtMoney(L - num(calc.costTotal), lang)}</b> · {t("en el piso", "at floor")} <b>{fmtMoney(F - num(calc.costTotal), lang)}</b></p>}
          {aboveNew && <><p className="text-sm font-bold text-red-700">{t("Es más que el precio de nueva. Solo si está agotado o es difícil de conseguir.", "Higher than new. Only if it's sold out or hard to find.")}</p><input className={input} placeholder={t("¿Por qué es escaso? (dónde lo comprobaste)", "Why is it scarce? (where you checked)")} value={scarcity} onChange={(e) => setScarcity(e.target.value)} /></>}
          {needsReason && <input className={input} placeholder={t("Motivo (rompe una regla de precio)", "Reason (breaks a price rule)")} value={reason} onChange={(e) => setReason(e.target.value)} />}
          <button className={btnPrimary} onClick={submit} disabled={busy || !list || !floor || (needsConfirm && !confirmed)}>{busy ? t("Guardando…", "Saving…") : t("Aprobar precio", "Approve price")}</button>
        </div>
      )}
      {needsConfirm && <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-5 w-5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{manual ? t("Entiendo que este precio no está verificado y lo decido yo.", "I understand this price isn't verified and I decide it.") : t("Revisé la sugerencia y la confirmo.", "I reviewed and confirm the suggestion.")}</label>}
      <button className={`${btnSoft} mt-2`} onClick={onCancel}>{t("Atrás", "Back")}</button>
    </div>
  );
}
