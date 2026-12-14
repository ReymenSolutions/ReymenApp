"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { cancelResaleSale, createResaleInquiry, recordResaleSale, releaseResaleReservation, reserveResaleProduct } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CHANNEL_LABEL, PAYMENT_LABEL, fmtDateTime, fmtMoney, newIdempotencyKey, tr, type Lang } from "@/lib/resale/labels";
import { cn } from "@/lib/utils";
import { btnPrimary, btnSecondary, btnSoft, btnSuccess, card, input } from "./ui";

const CHANNELS = ["MERCADO_FISICO", "FACEBOOK_MARKETPLACE", "WHATSAPP", "INSTAGRAM", "FACEBOOK_PAGE"] as const;
const PAYMENTS = ["EFECTIVO", "TRANSFERENCIA", "TARJETA", "OTRO"] as const;

type Reservation = { id: string; contactName: string | null; contactPhone: string | null; quantity: number; expiresAt: string; agreedPrice: string | null };

/**
 * «Ya se vendió» en pocos toques. Reglas (revisión 11-dic):
 * - Sin precio aprobado no se vende ni se aparta (el servidor también lo bloquea).
 * - Debajo del piso o con pérdida exige confirmación explícita; la pérdida se dice en rojo: «Perdiste $750».
 * - Si el producto está publicado en Marketplace, no se preselecciona «Mercado físico + Efectivo».
 */
export function SellAndReserve(props: { lang: Lang; productId: string; title: string; available: number; status: string; listPrice: string | null; floorPrice: string | null; costTotal: string | null; reservationHours: number; reservations: Reservation[]; hasMarketplace: boolean }) {
  const { lang } = props;
  const t = tr(lang);
  const router = useRouter();
  const defaultChannel: (typeof CHANNELS)[number] = props.hasMarketplace ? "FACEBOOK_MARKETPLACE" : "MERCADO_FISICO";
  const [mode, setMode] = useState<"idle" | "sell" | "reserve" | "done">("idle");
  // Al abrir «Ya se vendió», «Apartar» o el resultado, se lleva la vista al formulario (antes abría abajo, fuera de pantalla).
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mode === "idle") return;
    const el = boxRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  }, [mode]);
  const [fromReservation, setFromReservation] = useState<Reservation | null>(null);
  const [price, setPrice] = useState(props.listPrice ?? "");
  const [qty, setQty] = useState(1);
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>(defaultChannel);
  const [payment, setPayment] = useState<(typeof PAYMENTS)[number] | null>(props.hasMarketplace ? null : "EFECTIVO");
  // Nada marcado: ella confirma si ya tiene el dinero (nunca se da por pagada sola).
  const [paid, setPaid] = useState<boolean | null>(null);
  const [confirmLow, setConfirmLow] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [holdFrom, setHoldFrom] = useState(0);
  const [hours, setHours] = useState(String(props.reservationHours));
  const [busy, setBusy] = useState(false);
  const [undoAsk, setUndoAsk] = useState(false);
  const [key, setKey] = useState(() => newIdempotencyKey("sale"));
  const [result, setResult] = useState<{ id: string; folio: string; total: string; profit: string; marketplaceTaskId: string | null } | null>(null);

  const unit = Number(price);
  const cost = props.costTotal ? Number(props.costTotal) : null;
  const units = fromReservation?.quantity ?? qty;
  const profit = cost !== null && price ? (unit - cost) * units : null;
  const loss = profit !== null && profit < 0;
  const below = Boolean(props.floorPrice && unit < Number(props.floorPrice));
  const needsConfirm = loss || below;
  const canSell = Boolean(props.listPrice) && props.available > 0;

  function openSell(r: Reservation | null) {
    setFromReservation(r);
    setPrice(r?.agreedPrice ?? props.listPrice ?? "");
    setQty(1);
    setConfirmLow(false);
    setPaid(null);
    setKey(newIdempotencyKey("sale"));
    setMode("sell");
  }

  async function sell() {
    if (!payment) return;
    setBusy(true);
    try {
      const r = await recordResaleSale({ productId: props.productId, quantity: units, unitPrice: price, channel, paymentMethod: payment, paymentStatus: paid ? "PAGADO" : "PENDIENTE", reservationId: fromReservation?.id ?? null, belowFloorConfirmed: confirmLow, lossConfirmed: confirmLow, idempotencyKey: key });
      setResult(r);
      setMode("done");
      router.refresh();
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar la venta", "Could not save the sale"))); }
    finally { setBusy(false); }
  }

  async function reserve() {
    setBusy(true);
    try {
      // Con nombre o teléfono se anota como interesado: así el teléfono queda guardado y el contacto llega al CRM.
      const contactName = name.trim() || null;
      const contactPhone = phone.trim() || null;
      const inquiry = contactName || contactPhone ? await createResaleInquiry({ productId: props.productId, contactName, contactPhone, channel: props.hasMarketplace ? "FACEBOOK_MARKETPLACE" : "MERCADO_FISICO" }) : null;
      await reserveResaleProduct({ productId: props.productId, contactName, inquiryId: inquiry?.id ?? null, hours: Number(hours), idempotencyKey: newIdempotencyKey("res") });
      toast.success(t("Apartado guardado", "Hold saved"));
      setMode("idle");
      setName("");
      setPhone("");
      router.refresh();
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo apartar", "Could not hold"))); }
    finally { setBusy(false); }
  }

  async function undo() {
    if (!result) return;
    setBusy(true);
    try { await cancelResaleSale(result.id, "Deshecha al momento de registrarla"); toast.success(t("Venta deshecha: la pieza regresó a tu inventario", "Sale undone: item back in stock")); setMode("idle"); setResult(null); setUndoAsk(false); router.refresh(); }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo deshacer", "Could not undo"))); }
    finally { setBusy(false); }
  }

  if (mode === "done" && result) {
    const lost = Number(result.profit) < 0;
    return (
      <div ref={boxRef} className={`${card} scroll-mt-4 text-center`}>
        {lost ? <CircleAlert className="mx-auto h-14 w-14 text-red-600" aria-hidden /> : <CircleCheck className="mx-auto h-14 w-14 text-emerald-600" aria-hidden />}
        <p className="mt-1 text-2xl font-black">{t("Venta guardada", "Sale saved")} · {result.folio}</p>
        <p>{t("Vendiste", "You sold")} {props.title} {t("en", "for")} <b>{fmtMoney(result.total, lang)}</b></p>
        {lost
          ? <p className="text-xl font-black text-red-700">{t("Perdiste", "You lost")} {fmtMoney(Math.abs(Number(result.profit)), lang)}</p>
          : <p className="text-xl font-black text-emerald-700">{t("Ganaste", "You made")} {fmtMoney(result.profit, lang)}</p>}
        {result.marketplaceTaskId && <p className="mt-3 rounded-2xl bg-amber-50 p-3 text-sm font-bold text-amber-800">{t("Recuerda marcarlo vendido en Marketplace para que no te sigan preguntando. Te dejé una tarea.", "Remember to mark it sold on Marketplace so people stop asking. A task was created.")}</p>}
        <div className="mt-3 space-y-2">
          {result.marketplaceTaskId && <a href="#marketplace" className={btnSecondary}>{t("Ver publicación", "See listing")}</a>}
          <Link href="/portal/reventa" className={btnPrimary}>{t("Volver al inicio", "Back home")}</Link>
          {!undoAsk ? (
            <button className={btnSoft} disabled={busy} onClick={() => setUndoAsk(true)}>{t("Deshacer venta", "Undo sale")}</button>
          ) : (
            <div className="rounded-2xl bg-slate-50 p-3 text-left">
              <p className="text-sm font-bold">{t("¿Seguro? La pieza regresa a tu inventario y la venta queda cancelada.", "Sure? The item goes back to stock and the sale is cancelled.")}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button className={btnSoft} onClick={() => setUndoAsk(false)}>{t("No", "No")}</button>
                <button className={cn(btnSoft, "bg-red-50 text-red-700")} disabled={busy} onClick={undo}>{t("Sí, deshacer", "Yes, undo")}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div ref={boxRef} className={`${card} scroll-mt-4`}>
      {props.reservations.length > 0 && (
        <div className="mb-3 space-y-2">
          {props.reservations.map((r) => (
            <div key={r.id} className="rounded-2xl bg-blue-50 p-3">
              <p className="font-black">{t("Apartado para", "Held for")} {r.contactName ?? t("alguien sin nombre", "someone")}{r.quantity > 1 ? ` · ${r.quantity} ${t("piezas", "items")}` : ""}</p>
              <p className="text-sm">{t("Se libera el", "Released on")} <b>{fmtDateTime(r.expiresAt, lang)}</b></p>
              {r.contactPhone && <p className="text-sm">{t("Teléfono", "Phone")}: <a className="font-bold underline" href={`tel:${r.contactPhone}`}>{r.contactPhone}</a></p>}
              <p className="text-sm">{r.agreedPrice ? `${t("Precio acordado", "Agreed price")}: ${fmtMoney(r.agreedPrice, lang)} · ` : ""}{t("Sin anticipo", "No deposit")}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button className={cn(btnSuccess, "min-h-[44px] text-sm")} onClick={() => openSell(r)}>{t("Ya vino y pagó", "Came and paid")}</button>
                <button className={cn(btnSoft, "min-h-[44px] text-sm")} disabled={busy} onClick={async () => { setBusy(true); try { await releaseResaleReservation(r.id, props.productId); toast.success(t("Apartado liberado: vuelve a estar disponible", "Hold released: available again")); router.refresh(); } catch (e) { toast.error(getErrorMessage(e, "Error")); } finally { setBusy(false); } }}>{t("No vino: liberar", "Didn't come: release")}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {mode === "idle" && (
        <div className="grid grid-cols-2 gap-2">
          <button className={btnSuccess} disabled={!canSell} onClick={() => openSell(null)}>{t("Ya se vendió", "It sold")}</button>
          <button className={btnSecondary} disabled={!canSell || props.status !== "DISPONIBLE"} onClick={() => { setHoldFrom(Date.now()); setMode("reserve"); }}>{t("Apartar", "Hold")}</button>
          {!props.listPrice && <p className="col-span-2 text-sm font-bold text-amber-800">{t("Primero aprueba el precio (arriba) para poder venderlo o apartarlo.", "Approve the price (above) before selling or holding it.")}</p>}
          {props.listPrice && props.available <= 0 && <p className="col-span-2 text-sm text-slate-500">{t("No quedan piezas libres.", "No free items left.")}</p>}
        </div>
      )}

      {mode === "sell" && (
        <div className="space-y-3">
          {fromReservation && (
            <p className="rounded-xl bg-blue-50 p-2 text-center text-base font-black text-blue-800">
              {t(`Venta del apartado de ${fromReservation.contactName ?? "alguien sin nombre"} · ${fromReservation.quantity} ${fromReservation.quantity === 1 ? "pieza" : "piezas"}`, `Sale from ${fromReservation.contactName ?? "someone"}'s hold · ${fromReservation.quantity} ${fromReservation.quantity === 1 ? "item" : "items"}`)}
            </p>
          )}
          {!fromReservation && props.available === 1 && <p className="text-center text-sm font-bold text-slate-600">{t("1 pieza", "1 item")}</p>}
          {!fromReservation && props.available > 1 && (
            <div>
              <p className="font-black">{t("¿Cuántas vendiste?", "How many did you sell?")}</p>
              <div className="mt-1 flex items-center gap-4">
                <button type="button" className="h-11 w-11 rounded-2xl bg-slate-100 text-2xl font-black ring-1 ring-slate-200" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label={t("Menos", "Less")}>−</button>
                <span className="w-10 text-center text-2xl font-black">{qty}</span>
                <button type="button" className="h-11 w-11 rounded-2xl bg-slate-100 text-2xl font-black ring-1 ring-slate-200" onClick={() => setQty((q) => Math.min(props.available, q + 1))} aria-label={t("Más", "More")}>+</button>
                <span className="text-sm text-slate-500">{t(`de ${props.available}`, `of ${props.available}`)}</span>
              </div>
            </div>
          )}
          <p className="text-xl font-black" tabIndex={-1} data-autofocus>{units > 1 ? t("¿En cuánto cada una?", "How much each?") : t("¿En cuánto se vendió?", "Sold for how much?")}</p>
          <input className={input + " text-center text-2xl font-black"} inputMode="decimal" value={price} onChange={(e) => { setPrice(e.target.value); setConfirmLow(false); }} />
          {profit !== null && Number.isFinite(profit) && (loss
            ? <p className="text-center text-lg font-black text-red-700">{t("Pierdes", "You lose")} {fmtMoney(Math.abs(profit), lang)}</p>
            : <p className="text-center text-lg font-black text-emerald-700">{t("Ganas", "You make")} {fmtMoney(profit, lang)}</p>)}
          {props.floorPrice && <p className="text-center text-xs text-slate-500">{t("Tu precio piso (lo menos que aceptas) es", "Your floor price (the lowest you accept) is")} {fmtMoney(props.floorPrice, lang)}</p>}
          {needsConfirm && (
            <label className="flex items-start gap-2 rounded-xl border-2 border-red-200 bg-red-50 p-2 text-sm font-bold text-red-700">
              <input type="checkbox" className="mt-1 h-5 w-5" checked={confirmLow} onChange={(e) => setConfirmLow(e.target.checked)} />
              {loss
                ? t(`Sí lo vendí así y pierdo ${fmtMoney(Math.abs(profit ?? 0), lang)}.`, `Yes, I sold it like this and lose ${fmtMoney(Math.abs(profit ?? 0), lang)}.`)
                : t("Está debajo de tu precio piso. Sí lo vendí así.", "It's below your floor price. I did sell it like this.")}
            </label>
          )}
          <p className="font-black">{t("¿Dónde se vendió?", "Where did it sell?")}</p>
          <Chips value={channel} options={CHANNELS} label={(c) => CHANNEL_LABEL[c][lang]} onChange={setChannel} />
          <p className="-mt-1 text-xs text-slate-500">{t("«Mercado físico» = tianguis, bazar o en persona.", "“In person” = flea market, bazaar or face to face.")}</p>
          <p className="font-black">{t("¿Cómo pagó?", "Payment?")}</p>
          <Chips value={payment} options={PAYMENTS} label={(c) => PAYMENT_LABEL[c][lang]} onChange={setPayment} />
          <p className="font-black">{t("¿Ya tienes el dinero?", "Do you have the money?")}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setPaid(true)} className={cn("min-h-[44px] rounded-2xl border-2 px-3 font-bold", paid === true ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white")}>{t("Sí, ya lo tengo", "Yes, I have it")}</button>
            <button type="button" onClick={() => setPaid(false)} className={cn("min-h-[44px] rounded-2xl border-2 px-3 font-bold", paid === false ? "border-amber-500 bg-amber-50 text-amber-800" : "border-slate-200 bg-white")}>{t("Todavía no", "Not yet")}</button>
          </div>
          {paid === false && <p className="text-xs text-slate-500">{t("Quedará «por cobrar». Una captura de transferencia no cuenta como pago hasta que tú lo confirmes.", "It will stay 'to collect'. A transfer screenshot isn't payment until you confirm it.")}</p>}
          <button className={loss ? cn(btn2, "bg-red-600 text-white") : btnSuccess} disabled={busy || !(unit > 0) || !payment || paid === null || (needsConfirm && !confirmLow)} onClick={sell}>{busy ? t("Guardando…", "Saving…") : t("Guardar venta", "Save sale")}</button>
          {(!payment || paid === null) && <p className="text-center text-xs font-bold text-slate-500">{!payment ? t("Toca cómo te pagó.", "Tap how they paid.") : t("Dinos si ya tienes el dinero.", "Tell us if you have the money.")}</p>}
          <button className={btnSoft} onClick={() => setMode("idle")}>{t("Cancelar", "Cancel")}</button>
        </div>
      )}

      {mode === "reserve" && (
        <div className="space-y-3">
          <p className="text-xl font-black" tabIndex={-1} data-autofocus>{t("¿A nombre de quién lo apartas?", "Who are you holding it for?")}</p>
          <input className={input} autoComplete="off" placeholder={t("Nombre", "Name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          <input className={input} inputMode="tel" autoComplete="off" placeholder={t("Teléfono (opcional)", "Phone (optional)")} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
          <label className="block text-sm font-bold">{t("¿Cuántas horas se lo guardas?", "How many hours do you hold it?")}<input className={input} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} /></label>
          {Number(hours) >= 1 && Number(hours) <= 168 && <p className="text-sm">{t("Se libera solo el", "It's released automatically on")} <b>{fmtDateTime(new Date(holdFrom + Number(hours) * 3_600_000).toISOString(), lang)}</b>. {t("Sin anticipo.", "No deposit.")}</p>}
          <button className={btnPrimary} disabled={busy} onClick={reserve}>{busy ? t("Guardando…", "Saving…") : t("Apartar", "Hold")}</button>
          <button className={btnSoft} onClick={() => setMode("idle")}>{t("Cancelar", "Cancel")}</button>
        </div>
      )}
    </div>
  );
}

const btn2 = "inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-base font-extrabold transition active:scale-[.99] disabled:opacity-50";

function Chips<T extends string>({ value, options, label, onChange }: { value: T | null; options: readonly T[]; label: (v: T) => string; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => <button key={o} type="button" onClick={() => onChange(o)} className={cn("rounded-full border px-3 py-2 text-sm font-bold", value === o ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 bg-white")}>{label(o)}</button>)}
    </div>
  );
}
