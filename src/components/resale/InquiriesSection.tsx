"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ExternalLink, Phone, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { createResaleInquiry, readResaleReplyForCopy, markResaleOfferAttended, setResaleInquiryStatus, suggestResaleReplies } from "@/actions/resale";
import { ContactNameChoice } from "./ContactNameChoice";
import { OfferPriceChoice, priceNumber } from "./OfferPriceChoice";
import type { ContactChoice } from "@/lib/resale/replies";
import { formatPhone } from "@/lib/phone";
import { HoldForm } from "./HoldForm";
import { CopyButton } from "./CopyButton";
import { getErrorMessage } from "@/lib/user-error";
import { CHANNEL_LABEL, fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import { BLOCK_REASON_LABELS, type BlockReason } from "@/lib/resale/validator-labels";
import { btnPrimary, btnSecondary, btnSoft, card, input } from "./ui";
import { ResaleConflictNotice, useResaleConflict } from "./ResaleConflictNotice";
import { useResaleHasUnsavedChanges, useResaleReview } from "./UnsavedChanges";
import { useFreshRefresh } from "./useFreshRefresh";

type Inquiry = { id: string; version: number; contactName: string | null; phone: string | null; channel: string; status: string; leadId: string | null; lastOffer: { id: string; amount: string; agreedPrice: string | null; status: string } | null; outdatedReply?: boolean; latestReplies?: { id: string; body: string; kind?: string; ok: boolean; reasons: string[] }[] | null };
type Reply = { id: string; body: string; kind: string; ok: boolean; reasons: string[] };

const OPEN = ["INTERESADO", "OFERTO", "APARTADO"];
const STATUS_LABEL: Record<string, { es: string; en: string }> = {
  VENDIDO: { es: "Compró", en: "Bought" },
  NO_COMPRO: { es: "No compró", en: "Didn't buy" },
};

/**
 * Interesados y respuestas sugeridas (Fase 1): la usuaria anota lo que el cliente preguntó y Reymen prepara
 * textos con precios aprobados. Son plantillas (no IA). Solo los textos que pasan el validador se pueden copiar.
 * Nada se envía solo. Los que ya compraron o no compraron quedan en un historial plegado.
 */
export function InquiriesSection({ lang, productId, version, inquiries, crmEnabled, soldOut, canHold, listPrice, floorPrice, reservationHours, hasMarketplace, productTitle, costTotal = null, lost = false }: { lost?: boolean; lang: Lang; productId: string; version: number; inquiries: Inquiry[]; crmEnabled: boolean; soldOut: boolean; canHold: boolean; listPrice: string | null; floorPrice: string | null; reservationHours: number; hasMarketplace: boolean; productTitle: string; costTotal?: string | null }) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  const nameRef = useRef<HTMLInputElement>(null);
  const [conflict, setConflict] = useState<(Omit<ContactChoice, "decision"> & { enteredName: string }) | null>(null);
  const [phone, setPhone] = useState("");
  const revision = useResaleConflict();
  const [addVersion, setAddVersion] = useState(version);
  const [busy, setBusy] = useState(false);
  const open = inquiries.filter((q) => OPEN.includes(q.status));
  const closed = inquiries.filter((q) => !OPEN.includes(q.status));
  const hold = { listPrice, floorPrice, reservationHours, hasMarketplace, productTitle, costTotal };
  async function add(contactChoice?: ContactChoice) {
    const name = nameRef.current?.value ?? "";
    if (!name.trim() && !phone.trim()) { toast.error(t("Escribe al menos el nombre de quien preguntó", "Type at least who asked")); return; }
    setBusy(true);
    try {
      const r = await createResaleInquiry({ productId, version: addVersion, contactName: name, contactPhone: phone, contactChoice, channel: "FACEBOOK_MARKETPLACE" });
      // Ronda 13: el formulario queda limpio (nombre y teléfono) para no ligar a la siguiente persona por error.
      if (r.revisionConflict) { revision.show(r.revisionConflict); return; }
      if (r.conflict) { setConflict({ ...r.conflict, enteredName: name }); return; }
      if (nameRef.current) nameRef.current.value = "";
      setPhone("");
      setConflict(null);
      await refreshNow();
      // Misma persona (mismo teléfono o contacto) = la misma tarjeta: se avisa y no se crea otra.
      if (r.reused) toast.message(t("Ya estaba registrada: usamos su misma tarjeta.", "Already registered: we used the same card."));
      else toast.success(t("Interesado agregado", "Lead added"));
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); }
  }
  return (
    <div className={card}>
      <p className="text-xl font-black">{t("Interesados", "Leads")}</p>
      <ResaleConflictNotice lang={lang} notice={revision.notice} review={() => {
        if (nameRef.current) nameRef.current.value = "";
        setPhone(""); setConflict(null); revision.review();
      }} busy={busy} />
      {soldOut ? (
        <p className="text-sm text-slate-500">{lost ? t("La pieza se dañó o se perdió. Los interesados quedan como historial; si alguien pregunta, dile que ya no está disponible.", "The item was damaged or lost. Leads stay as history; if someone asks, tell them it's no longer available.") : t("Ya no tienes piezas de este producto. Los interesados quedan como historial; si alguien más pregunta, dile que ya se vendió.", "No items left. Leads stay as history; if someone else asks, tell them it sold.")}</p>
      ) : (
      <>
      <p className="text-sm text-slate-500">{t("¿Alguien preguntó por este producto? Anota quién fue y Reymen te prepara la respuesta para copiar.", "Someone asked about this item? Log who it was and Reymen prepares a reply to copy.")}</p>
      <label className="mt-3 block text-sm font-bold" htmlFor="inq-name">{t("Nombre de quien preguntó", "Who asked")}</label>
      <input id="inq-name" autoComplete="off" className={`${input} mt-1 text-base`} placeholder={t("Ej. Ana López", "e.g. Ana López")} ref={nameRef} onFocus={() => { if (!phone && !nameRef.current?.value) setAddVersion(version); }} onChange={(e) => { if (e.target.value.length <= 1 && !phone) setAddVersion(version); if (conflict) setConflict(null); }} disabled={busy} maxLength={120} />
      <label className="mt-2 block text-sm font-bold" htmlFor="inq-phone">{t("Teléfono (opcional)", "Phone (optional)")}</label>
      <input id="inq-phone" autoComplete="off" className={`${input} mt-1 text-base`} inputMode="tel" placeholder={t("Ej. 81 1234 5678", "e.g. 81 1234 5678")} value={phone} onChange={(e) => { if (!phone && !nameRef.current?.value) setAddVersion(version); setPhone(e.target.value); if (conflict) setConflict(null); }} disabled={busy} maxLength={30} />
      <p className="mt-1 text-xs text-slate-500">
        {t("Con el teléfono no se repite el contacto si vuelve a preguntar.", "With the phone, the contact isn't duplicated if they ask again.")}
        {crmEnabled ? ` ${t("También se guarda en tus contactos (sin tus costos ni lo menos que aceptas).", "It's also saved in your contacts (without your costs or lowest price).")}` : ""}
      </p>
      {conflict && <ContactNameChoice contact={conflict} enteredName={conflict.enteredName} lang={lang} busy={busy} onChoose={add} onCancel={() => setConflict(null)} />}
      <button className={`${btnSecondary} mt-2 w-full`} disabled={busy || Boolean(conflict)} onClick={() => void add()}><UserPlus className="h-5 w-5" aria-hidden />{t("Agregar interesado", "Add lead")}</button>
      </>
      )}
      <div className="mt-3 space-y-3">{open.map((q) => <InquiryCard key={q.id} lang={lang} productId={productId} version={version} q={q} crmEnabled={crmEnabled} soldOut={soldOut} canHold={canHold} hold={hold} />)}</div>
      {closed.length > 0 && (
        <details className="mt-3 rounded-2xl bg-slate-50 p-3">
          <summary className="cursor-pointer text-sm font-black">{t(`Historial (${closed.length})`, `History (${closed.length})`)}</summary>
          <ul className="mt-2 divide-y divide-slate-200 text-sm">
            {closed.map((q) => soldOut && q.status === "NO_COMPRO" && q.lastOffer ? (
              <li key={q.id} className="py-2">
                <InquiryCard lang={lang} productId={productId} version={version} q={q} crmEnabled={crmEnabled} soldOut canHold={false} hold={hold} />
              </li>
            ) : (
              <li key={q.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="font-bold">{q.contactName ?? t("Sin nombre", "No name")}</span>
                  {q.phone ? <span className="text-slate-500"> · {q.phone}</span> : null}
                  {q.lastOffer ? <span className="text-slate-500"> · {t("ofreció", "offered")} {fmtMoney(q.lastOffer.amount, lang)}</span> : null}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className={q.status === "VENDIDO" ? "font-bold text-emerald-700" : "text-slate-500"}>{STATUS_LABEL[q.status]?.[lang] ?? q.status}</span>
                  {crmEnabled && q.leadId && <Link href={`/portal/leads/${q.leadId}`} className="text-xs font-bold text-blue-600">{t("Ver contacto", "View contact")}</Link>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// Ronda 8: cada respuesta dice qué hace. Aceptar va primero (si la oferta alcanza); luego contraofertar y rechazar.
const REPLY_KIND: Record<string, { es: string; en: string; tone: string; hint: { es: string; en: string } }> = {
  ACEPTAR: { es: "Aceptar", en: "Accept", tone: "text-emerald-700", hint: { es: "Le dices que sí a su oferta.", en: "You say yes to their offer." } },
  CONTRAOFERTA: { es: "Contraofertar", en: "Counteroffer", tone: "text-blue-700", hint: { es: "Le propones otro precio.", en: "You propose another price." } },
  RECHAZAR: { es: "Rechazar", en: "Decline", tone: "text-slate-600", hint: { es: "Le dices que no, amable, con tu precio publicado.", en: "You politely say no, with your listing price." } },
};
const KIND_ORDER = ["ACEPTAR", "CONTRAOFERTA", "RECHAZAR", "RESPUESTA"];
// El monto que propone la respuesta (p. ej. «$965»), para decirlo en palabras simples.
const amountIn = (body: string) => body.match(/\$[\d,]+(?:\.\d+)?/g)?.pop() ?? null;
const sortReplies = (rs: Reply[]) => [...rs].sort((x, y) => KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind));

function InquiryCard({ lang, productId, version, q, crmEnabled, soldOut, canHold, hold }: { lang: Lang; productId: string; version: number; q: Inquiry; crmEnabled: boolean; soldOut: boolean; canHold: boolean; hold: { listPrice: string | null; floorPrice: string | null; reservationHours: number; hasMarketplace: boolean; productTitle: string; costTotal: string | null } }) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  const [seen, setSeen] = useState({ version, inquiryVersion: q.version });
  const [offer, setOffer] = useState("");
  const offerNum = priceNumber(offer);
  const offerValid = Number.isFinite(offerNum) && offerNum > 0;
  const [useListPrice, setUseListPrice] = useState(false);
  const listNum = priceNumber(hold.listPrice);
  const floorNum = priceNumber(hold.floorPrice);
  const agreedPrice = useListPrice && offerNum > listNum ? hold.listPrice ?? offer : offer;
  const previewProfit = offerValid && offerNum >= floorNum && hold.costTotal !== null
    ? priceNumber(agreedPrice) - Number(hold.costTotal)
    : null;
  const pendingEdits = useResaleHasUnsavedChanges();
  const { reviewing } = useResaleReview();
  const [invalidReply, setInvalidReply] = useState<string | null>(null);
  const [noReply, setNoReply] = useState<{ version: number; inquiryVersion: number } | null>(null);
  const canEnterOffer = !soldOut && q.status !== "APARTADO";
  const hasDraftOffer = canEnterOffer && Boolean(offer.trim());
  const hasSavedOffer = Boolean(q.lastOffer);
  const canAskOffer = hasDraftOffer ? offerValid : hasSavedOffer;
  const noCurrentReply = noReply?.version === version && noReply.inquiryVersion === q.version;
  const responseInvalid = Boolean(q.latestReplies?.some((r) => r.id === invalidReply));
  const responsesStale = pendingEdits || responseInvalid || q.outdatedReply || hasDraftOffer;
  const replies = responsesStale ? null : q.latestReplies?.map((r) => ({ ...r, kind: r.kind ?? "RESPUESTA" })) ?? null;
  const [busy, setBusy] = useState(false);
  const [confirmLost, setConfirmLost] = useState<number | null>(null);
  const revision = useResaleConflict(() => { setOffer(""); setUseListPrice(false); setConfirmLost(null); });
  const pendingOffer = q.lastOffer?.status === "ESCALADA" ? q.lastOffer : null;
  const [holding, setHolding] = useState<{ initialPrice?: string } | null>(null);
  const replyBusy = busy || reviewing || Boolean(revision.notice) || pendingEdits;
  // La respuesta sugerida se trae a la vista al generarse (antes quedaba abajo, sin verse).
  const repliesRef = useRef<HTMLDivElement>(null);
  const [scrollTick, setScrollTick] = useState(0);
  useEffect(() => {
    if (scrollTick > 0) repliesRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [scrollTick]);
  async function ask(intent: "DISPONIBLE" | "PRECIO" | "OFERTA" | "APARTAR", reservationId?: string, expected = seen) {
    const reuseSavedOffer = intent === "OFERTA" && !hasDraftOffer;
    const revisionRead = reuseSavedOffer ? { version, inquiryVersion: q.version } : expected;
    setBusy(true);
    try {
      const r = await suggestResaleReplies({
        productId, inquiryId: q.id, intent, reservationId,
        customerOffer: intent === "OFERTA" && !reuseSavedOffer ? offer : null,
        useListPrice: !reuseSavedOffer && useListPrice, reuseSavedOffer,
        ...(intent === "OFERTA" ? revisionRead : {}),
      });
      if ("conflict" in r) {
        const current = r.conflict;
        const canKeep = !reuseSavedOffer && current.kind === "inquiry" && ["INTERESADO", "OFERTO"].includes(current.status);
        revision.show(current, canKeep ? (fresh) => void ask(intent, reservationId, { ...expected, inquiryVersion: fresh.version }) : undefined);
        return;
      }
      revision.clear();
      setInvalidReply(null);
      setNoReply(r.replies.length ? null : { version, inquiryVersion: q.version });
      if (intent === "OFERTA") { setOffer(""); setUseListPrice(false); }
      await refreshNow();
      setScrollTick((n) => n + 1);
      if (r.taskId) toast.message(t("Te dejé una tarea: esta respuesta la decides tú.", "A task was created: you decide this reply."));
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); }
  }
  async function attended(offerId: string) {
    setBusy(true);
    try { const r = await markResaleOfferAttended(offerId, productId, q.id, q.version); if ("conflict" in r) { revision.show(r.conflict); return; } await refreshNow(); toast.success(t("Listo, quitamos la alerta", "Done, alert cleared")); }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); }
  }
  async function lost() {
    setBusy(true);
    try { if (confirmLost === null) return; const r = await setResaleInquiryStatus(q.id, productId, "NO_COMPRO", confirmLost); if ("conflict" in r) { revision.show(r.conflict); return; } await refreshNow(); toast.success(t("Pasó al historial", "Moved to history")); }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); setConfirmLost(null); }
  }
  return (
    <div className="rounded-2xl bg-slate-50 p-3" data-testid="resale-inquiry">
      <div className="flex items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-blue-100 font-black text-blue-800">{(q.contactName ?? "?").slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0">
          <p className="font-black">{q.contactName ?? t("Sin nombre", "No name")}</p>
          {q.phone && <a href={`tel:${q.phone}`} className="inline-flex items-center gap-1 text-xs font-bold text-slate-600"><Phone className="h-3 w-3" aria-hidden />{formatPhone(q.phone)}</a>}
          <p className="text-xs text-slate-500">{CHANNEL_LABEL[q.channel][lang]}{q.lastOffer ? ` · ${t("ofreció", "offered")} ${fmtMoney(q.lastOffer.amount, lang)}` : ""}{q.status === "APARTADO" ? ` · ${t("apartado", "held")}` : q.status === "NO_COMPRO" ? ` · ${STATUS_LABEL.NO_COMPRO[lang]}` : ""}</p>
          {crmEnabled && q.leadId && <Link href={`/portal/leads/${q.leadId}`} className="inline-flex items-center gap-1 text-xs font-bold text-blue-600"><ExternalLink className="h-3 w-3" aria-hidden />{t("Ver contacto", "View contact")}</Link>}
        </div>
      </div>
      <ResaleConflictNotice lang={lang} notice={revision.notice} review={revision.review} busy={busy || revision.reviewing} />
      {pendingOffer && q.status !== "NO_COMPRO" && (
        <div className="mt-2 rounded-xl bg-amber-50 p-2 text-sm text-amber-800">
          <p className="font-bold">
            {Number(pendingOffer.amount) < floorNum
              ? t(`Ofreció ${fmtMoney(pendingOffer.amount, lang)}: está debajo de lo que aceptas.`, `They offered ${fmtMoney(pendingOffer.amount, lang)}, below what you accept.`)
              : t(`Queda pendiente responder su oferta de ${fmtMoney(pendingOffer.amount, lang)}.`, `Their offer of ${fmtMoney(pendingOffer.amount, lang)} is awaiting a reply.`)}
          </p>
          <button className="mt-1 inline-flex items-center gap-1 font-black text-amber-900 underline" disabled={busy} onClick={() => attended(pendingOffer.id)}><CheckCircle2 className="h-4 w-4" aria-hidden />{t("Ya le contesté", "I already replied")}</button>
        </div>
      )}
      {q.status !== "NO_COMPRO" && <>
      <p className="mt-2 text-sm font-bold">{t("¿Qué preguntó?", "What did they ask?")}</p>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <button className={`${btnSoft} min-h-[44px] text-sm`} disabled={replyBusy} onClick={() => ask("DISPONIBLE")}>{t("¿Sigue disponible?", "Still available?")}</button>
        {!soldOut && <button className={`${btnSoft} min-h-[44px] text-sm`} disabled={replyBusy} onClick={() => ask("PRECIO")}>{t("¿Cuánto cuesta?", "How much?")}</button>}
      </div>
      </>}
      {(canEnterOffer || hasSavedOffer) && (
        <div className="mt-2 flex gap-2">
          {canEnterOffer && <input className={`${input} text-base`} inputMode="decimal" placeholder={t("Me ofreció $…", "They offered $…")} disabled={replyBusy} value={offer} onChange={(e) => {
            if (!hasDraftOffer) setSeen({ version, inquiryVersion: q.version });
            setOffer(e.target.value); setUseListPrice(false); setNoReply(null);
          }} />}
          <button className="min-h-[44px] shrink-0 rounded-2xl bg-blue-50 px-3 text-sm font-black text-blue-800 disabled:opacity-50" disabled={replyBusy || !canAskOffer} onClick={() => ask("OFERTA")}>{t("¿Qué le digo?", "What do I say?")}</button>
        </div>
      )}
      {hasDraftOffer && offerValid && offerNum > listNum && <OfferPriceChoice lang={lang} offer={offer} listPrice={hold.listPrice} agreedPrice={agreedPrice} onChange={(value) => setUseListPrice(priceNumber(value) === listNum)} disabled={replyBusy} />}
      {hasDraftOffer && offerNum > listNum && previewProfit !== null && <OfferProfit profit={previewProfit} lang={lang} />}
      {hasDraftOffer && !offerValid && <p className="mt-1 text-sm font-bold text-red-700">{t("Escribe solo el número de lo que ofreció (ej. 2500).", "Type only the number they offered (e.g. 2500).")}</p>}
      {noCurrentReply ? (
        <p className="mt-2 text-sm text-slate-600">{t("Por ahora no hay una respuesta lista para copiar. Puedes contestar tú.", "There’s no reply to copy right now. You can write your own.")}</p>
      ) : responsesStale && !replyBusy && (!hasDraftOffer || offerValid) && (
        <p className="mt-2 text-sm font-bold text-amber-800" data-testid="reply-stale">{canAskOffer
          ? t("Presiona ¿Qué le digo? para actualizar", "Press What do I say? to update")
          : q.status === "APARTADO" ? t("Toca «Respuesta del apartado» para actualizar.", "Tap “Hold confirmation reply” to update.")
          : t("Elige qué te preguntó para actualizar la respuesta.", "Choose what they asked to update the reply.")}</p>
      )}
      {!noCurrentReply && replies && (
        <div ref={repliesRef} className="mt-3 scroll-mt-4 space-y-2">
          <p className="text-base font-black">{t("Copia esta respuesta", "Copy this reply")}</p>
          <p className="text-xs text-slate-500">{t("Es una plantilla con tu precio aprobado. Cópiala y pégala tú en el chat.", "It's a template with your approved price. Copy it and paste it in the chat yourself.")}</p>
          {replies.length === 0 && <p className="text-sm text-slate-500">{t("Sin respuesta de plantilla para esto. Contesta tú.", "No template reply for this. Answer yourself.")}</p>}
          {/* Ronda 10: una sola respuesta principal; las demás quedan plegadas en «Otras opciones» con su explicación. */}
          {sortReplies(replies).map((r, i) => {
            const responsePrice = amountIn(r.body);
            const acceptProfit = r.kind === "ACEPTAR" && hold.costTotal !== null && responsePrice
              ? priceNumber(responsePrice) - Number(hold.costTotal)
              : null;
            const card = (
            <div key={r.id} className={`rounded-xl border p-2 text-sm ${r.ok ? "border-emerald-200 bg-white" : "border-red-200 bg-red-50"}`} data-testid={`reply-${r.kind.toLowerCase()}`}>
              {REPLY_KIND[r.kind] && (
                <p className={`mb-1 text-xs font-black uppercase tracking-wide ${REPLY_KIND[r.kind].tone}`}>
                  {REPLY_KIND[r.kind][lang]}{i === 0 && replies.length > 1 ? ` · ${t("te conviene", "recommended")}` : ""}
                  <span className="block text-[11px] font-bold normal-case tracking-normal text-slate-500">{REPLY_KIND[r.kind].hint[lang]}</span>
                </p>
              )}
              {acceptProfit !== null && <OfferProfit profit={acceptProfit} lang={lang} />}
              <p>{r.body}</p>
              {r.ok ? (
                <CopyButton text={r.body} disabled={replyBusy} getText={async () => {
                  try {
                    const current = await readResaleReplyForCopy(r.id);
                    if ("conflict" in current) {
                      revision.show(current.conflict);
                      throw new Error(t("Cambió la respuesta. Revisa los datos nuevos.", "The reply changed. Review the latest details."));
                    }
                    return current.text;
                  } catch (error) {
                    setInvalidReply(r.id);
                    throw error;
                  }
                }} lang={lang} label={t("Copiar respuesta", "Copy reply")} className={`${btnPrimary} mt-2 min-h-[44px] text-sm`} />
              ) : (
                <p className="mt-1 font-bold text-red-700">{t("Bloqueada", "Blocked")}: {r.reasons.map((x) => BLOCK_REASON_LABELS[x as BlockReason]?.[lang] ?? x).join(" ")}</p>
              )}
              {r.ok && r.kind === "CONTRAOFERTA" && responsePrice && canHold && q.status !== "APARTADO" && !holding && (
                <button className={`${btnSoft} mt-2 min-h-[44px] text-sm`} disabled={replyBusy} onClick={() => setHolding({ initialPrice: String(priceNumber(responsePrice)) })}>
                  {t(`Apartar en ${responsePrice}`, `Hold at ${responsePrice}`)}
                </button>
              )}
            </div>
            );
            if (i === 0) return card;
            return (
              <details key={r.id} className="rounded-xl bg-slate-50 p-2 text-sm" data-testid="other-replies">
                <summary className="cursor-pointer font-bold text-slate-600">{r.kind === "CONTRAOFERTA" && amountIn(r.body) ? t(`Otra opción: pedir ${amountIn(r.body)}`, `Other option: ask ${amountIn(r.body)}`) : r.kind === "RECHAZAR" ? t("Otra opción: decirle que no", "Other option: say no") : t(`Otra opción: ${REPLY_KIND[r.kind]?.es.toLowerCase() ?? "respuesta"}`, `Other option: ${REPLY_KIND[r.kind]?.en.toLowerCase() ?? "reply"}`)}</summary>
                <p className="mt-1 text-xs text-slate-500">{r.kind === "CONTRAOFERTA" && sortReplies(replies)[0]?.kind === "ACEPTAR"
                  ? t(`Si quieres intentar sacarle un poco más, pídele ${amountIn(r.body) ?? "un poco más"} para acercarte a tu precio. Su oferta ya te deja ganancia: si regateas, puede irse.`, `To try for a bit more, ask ${amountIn(r.body) ?? "a bit more"} to get closer to your price. Their offer already makes you a profit: if you haggle, they may leave.`)
                  : r.kind === "RECHAZAR" ? t("Le dices que no y le recuerdas tu precio publicado. Úsala si no quieres bajarle.", "You say no and remind them of your listing price. Use it if you don't want to go lower.")
                  : t("Úsala si la recomendada no te convence.", "Use it if the recommended one doesn't suit you.")}</p>
                <div className="mt-1">{card}</div>
              </details>
            );
          })}
        </div>
      )}
      {q.status === "APARTADO" && <button className={`${btnSoft} mt-2`} disabled={replyBusy} onClick={() => ask("APARTAR")}>{t("Respuesta del apartado", "Hold confirmation reply")}</button>}
      {soldOut ? (
        <p className="mt-2 rounded-xl bg-slate-100 p-2 text-sm text-slate-600">{t("Ya no está disponible. Si te vuelve a escribir, díselo.", "No longer available. If they write again, tell them.")}</p>
      ) : (
      <>
      {holding && hold.listPrice && (
        <div className="mt-2">
          <HoldForm
            lang={lang}
            productId={productId} version={version}
            productTitle={hold.productTitle}
            listPrice={hold.listPrice}
            floorPrice={hold.floorPrice}
            costTotal={hold.costTotal}
            reservationHours={hold.reservationHours}
            hasMarketplace={hold.hasMarketplace}
            person={{ inquiryId: q.id, version: q.version, name: q.contactName, phone: q.phone, lastOffer: q.lastOffer }}
            initialPrice={holding.initialPrice}
            onDone={({ reservationId }) => { setHolding(null); void ask("APARTAR", reservationId); }}
            onCancel={() => setHolding(null)}
          />
        </div>
      )}
      {!holding && <div className="mt-2 grid grid-cols-2 gap-2">
        {q.status !== "APARTADO" && canHold && <button className={`${btnSecondary} min-h-[44px] text-sm`} disabled={replyBusy} onClick={() => setHolding({})}>{t("Apartar para esta persona", "Hold for them")}</button>}
        {/* Ronda 8: vender ligado a esta persona (abre «Ya se vendió» con ella elegida y su oferta). */}
        {q.status !== "APARTADO" && canHold && <button className={`${btnSecondary} min-h-[44px] text-sm`} disabled={busy} onClick={() => window.dispatchEvent(new CustomEvent("resale:sell-to", { detail: { inquiryId: q.id } }))}>{t("Ya me lo compró", "They bought it")}</button>}
        {confirmLost === null
          ? <button className={`${btnSoft} min-h-[44px] text-sm`} disabled={busy} onClick={() => setConfirmLost(q.version)}>{t("No compró", "Didn't buy")}</button>
          : <button className="min-h-[44px] rounded-2xl bg-red-50 px-3 text-sm font-black text-red-700" disabled={busy} onClick={lost}>{t("Sí, no compró (Perdido en el CRM)", "Yes, didn't buy (Lost in CRM)")}</button>}
      </div>}
      </>
      )}
    </div>
  );
}

function OfferProfit({ profit, lang }: { profit: number; lang: Lang }) {
  const t = tr(lang);
  return (
    <p className={`mb-1 text-sm font-black ${profit < 0 ? "text-red-700" : "text-emerald-700"}`} data-testid="accept-profit">
      {profit < 0 ? t("Si aceptas, pierdes", "If you accept, you lose") : t("Si aceptas, ganas", "If you accept, you make")} {fmtMoney(Math.abs(profit), lang)}
      <span className="block text-[11px] font-bold text-slate-500">{t("Solo tú lo ves.", "Only you see this.")}</span>
    </p>
  );
}
