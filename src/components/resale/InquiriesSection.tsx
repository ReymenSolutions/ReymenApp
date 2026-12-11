"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ExternalLink, Plus } from "lucide-react";
import { toast } from "sonner";
import { createResaleInquiry, reserveResaleProduct, setResaleInquiryStatus, suggestResaleReplies } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CHANNEL_LABEL, fmtMoney, newIdempotencyKey, tr, type Lang } from "@/lib/resale/labels";
import { BLOCK_REASON_LABELS, type BlockReason } from "@/lib/resale/validator-labels";
import { btnSecondary, btnSoft, card, input } from "./ui";

type Inquiry = { id: string; contactName: string | null; channel: string; status: string; leadId: string | null; lastOffer: { amount: string; status: string } | null };
type Reply = { id: string; body: string; kind: string; ok: boolean; reasons: string[] };

/**
 * Interesados y respuestas sugeridas (Fase 1): la usuaria anota lo que el cliente preguntó y Reymen prepara
 * textos con precios aprobados. Solo los textos que pasan el validador se pueden copiar. Nada se envía solo.
 */
export function InquiriesSection({ lang, productId, inquiries, crmEnabled }: { lang: Lang; productId: string; inquiries: Inquiry[]; crmEnabled: boolean }) {
  const t = tr(lang);
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try { await createResaleInquiry({ productId, contactName: name || null, contactPhone: phone || null, channel: "FACEBOOK_MARKETPLACE" }); setName(""); setPhone(""); router.refresh(); }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); }
  }
  return (
    <div className={card}>
      <p className="text-xl font-black">{t("Interesados", "Leads")}</p>
      <p className="text-sm text-slate-500">{t("¿Alguien preguntó? Anótalo y Reymen te prepara la respuesta.", "Someone asked? Log it and Reymen drafts the reply.")}</p>
      {crmEnabled && <p className="mt-1 text-xs text-slate-500">{t("Se guarda también en tu CRM como contacto (sin costos ni pisos).", "Also saved to your CRM as a contact (no costs or floors).")}</p>}
      <input className={`${input} mt-2 text-base`} inputMode="tel" placeholder={t("Teléfono (opcional)", "Phone (optional)")} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
      <div className="mt-2 flex gap-2">
        <input className={input} placeholder={t("Nombre de quien preguntó", "Who asked")} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        <button className="shrink-0 rounded-2xl bg-blue-600 px-4 font-black text-white disabled:opacity-50" disabled={busy} onClick={add} aria-label={t("Agregar interesado", "Add lead")}><Plus className="h-6 w-6" aria-hidden /></button>
      </div>
      <div className="mt-3 space-y-3">{inquiries.map((q) => <InquiryCard key={q.id} lang={lang} productId={productId} q={q} />)}</div>
    </div>
  );
}

function InquiryCard({ lang, productId, q }: { lang: Lang; productId: string; q: Inquiry }) {
  const t = tr(lang);
  const router = useRouter();
  const [offer, setOffer] = useState("");
  const [replies, setReplies] = useState<Reply[] | null>(null);
  const [escalated, setEscalated] = useState(false);
  const [busy, setBusy] = useState(false);
  async function ask(intent: "DISPONIBLE" | "PRECIO" | "OFERTA" | "APARTAR") {
    setBusy(true);
    try {
      const r = await suggestResaleReplies({ productId, inquiryId: q.id, intent, customerOffer: intent === "OFERTA" ? offer : null });
      setReplies(r.replies);
      setEscalated(r.escalated);
      if (r.escalated) toast.message(t("Te dejé una tarea: esta respuesta la decides tú.", "A task was created: you decide this reply."));
      router.refresh();
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo", "Could not complete"))); }
    finally { setBusy(false); }
  }
  async function hold() {
    setBusy(true);
    try {
      await reserveResaleProduct({ productId, inquiryId: q.id, contactName: q.contactName, idempotencyKey: newIdempotencyKey("res") });
      await ask("APARTAR");
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo apartar", "Could not hold"))); setBusy(false); }
  }
  return (
    <div className="rounded-2xl bg-slate-50 p-3">
      <div className="flex items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-blue-100 font-black text-blue-800">{(q.contactName ?? "?").slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0">
          <p className="font-black">{q.contactName ?? t("Sin nombre", "No name")}</p>
          {q.leadId && <Link href={`/portal/leads/${q.leadId}`} className="inline-flex items-center gap-1 text-xs font-bold text-blue-600"><ExternalLink className="h-3 w-3" aria-hidden />{t("Ver en CRM", "View in CRM")}</Link>}
          <p className="text-xs text-slate-500">{CHANNEL_LABEL[q.channel][lang]}{q.lastOffer ? ` · ${t("ofreció", "offered")} ${fmtMoney(q.lastOffer.amount, lang)}` : ""}{q.status === "APARTADO" ? ` · ${t("apartado", "held")}` : ""}</p>
        </div>
      </div>
      <p className="mt-2 text-sm font-bold">{t("¿Qué preguntó?", "What did they ask?")}</p>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <button className={`${btnSoft} min-h-[44px] text-sm`} disabled={busy} onClick={() => ask("DISPONIBLE")}>{t("¿Sigue disponible?", "Still available?")}</button>
        <button className={`${btnSoft} min-h-[44px] text-sm`} disabled={busy} onClick={() => ask("PRECIO")}>{t("¿Cuánto cuesta?", "How much?")}</button>
      </div>
      <div className="mt-2 flex gap-2">
        <input className={`${input} text-base`} inputMode="decimal" placeholder={t("Ofreció $…", "Offered $…")} value={offer} onChange={(e) => setOffer(e.target.value)} />
        <button className="shrink-0 rounded-2xl bg-blue-50 px-3 text-sm font-black text-blue-800 disabled:opacity-50" disabled={busy || !offer.trim()} onClick={() => ask("OFERTA")}>{t("Responder", "Reply")}</button>
      </div>
      {replies && (
        <div className="mt-3 space-y-2">
          {escalated && <p className="rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-800">{t("Oferta debajo de tu piso o sin precio: decide tú. La sugerencia no la acepta.", "Offer below your floor or no price: you decide. The suggestion doesn't accept it.")}</p>}
          {replies.length === 0 && <p className="text-sm text-slate-500">{t("Sin respuesta automática para esto. Contesta tú.", "No automatic reply for this. Answer yourself.")}</p>}
          {replies.map((r) => (
            <div key={r.id} className={`rounded-xl border p-2 text-sm ${r.ok ? "border-emerald-200 bg-white" : "border-red-200 bg-red-50"}`}>
              <p>{r.body}</p>
              {r.ok ? (
                <button className="mt-1 font-black text-blue-600" onClick={async () => { try { await navigator.clipboard.writeText(r.body); toast.success(t("Copiado", "Copied")); } catch { toast.error("No se pudo copiar"); } }}>{t("Copiar", "Copy")}</button>
              ) : (
                <p className="mt-1 font-bold text-red-700">{t("Bloqueada", "Blocked")}: {r.reasons.map((x) => BLOCK_REASON_LABELS[x as BlockReason]?.[lang] ?? x).join(" ")}</p>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        {q.status !== "APARTADO" && <button className={`${btnSecondary} min-h-[44px] text-sm`} disabled={busy} onClick={hold}>{t("Apartar para esta persona", "Hold for them")}</button>}
        <button className={`${btnSoft} min-h-[44px] text-sm`} disabled={busy} onClick={async () => { await setResaleInquiryStatus(q.id, productId, "NO_COMPRO"); router.refresh(); }}>{t("No compró", "Didn't buy")}</button>
      </div>
    </div>
  );
}
