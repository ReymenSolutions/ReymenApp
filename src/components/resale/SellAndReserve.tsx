"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { cancelResaleSale, recordResaleSale, releaseResaleReservation, simulateResaleHoldExpiry } from "@/actions/resale";
import { HoldForm, type HoldPerson } from "./HoldForm";
import { offeredPrice, OfferPriceChoice, priceNumber } from "./OfferPriceChoice";
import { formatPhone } from "@/lib/phone";
import { getErrorMessage } from "@/lib/user-error";
import { CHANNEL_LABEL, PAYMENT_LABEL, fmtDateTime, fmtMoney, newIdempotencyKey, tr, type Lang } from "@/lib/resale/labels";
import { cn } from "@/lib/utils";
import { btnPrimary, btnSecondary, btnSoft, btnSuccess, card, input } from "./ui";
import { ResaleConflictNotice, useResaleConflict } from "./ResaleConflictNotice";
import { useFreshRefresh } from "./useFreshRefresh";

const CHANNELS = ["MERCADO_FISICO", "FACEBOOK_MARKETPLACE", "WHATSAPP", "INSTAGRAM", "FACEBOOK_PAGE"] as const;
const PAYMENTS = ["EFECTIVO", "TRANSFERENCIA", "TARJETA", "OTRO"] as const;

type Reservation = { id: string; contactName: string | null; contactPhone: string | null; quantity: number; expiresAt: string; agreedPrice: string | null; deposit?: string | null; channel?: string | null };

/**
 * «Ya se vendió» en pocos toques. Reglas (revisión 11-dic):
 * - Sin precio aprobado no se vende ni se aparta (el servidor también lo bloquea).
 * - Debajo del piso o con pérdida exige confirmación explícita; la pérdida se dice en rojo: «Perdiste $750».
 * - Si el producto está publicado en Marketplace, no se preselecciona «Mercado físico + Efectivo».
 */
export function SellAndReserve(props: { lang: Lang; productId: string; version: number; title: string; available: number; status: string; listPrice: string | null; floorPrice: string | null; costTotal: string | null; reservationHours: number; reservations: Reservation[]; hasMarketplace: boolean; people: HoldPerson[]; testTools?: boolean }) {
  const { lang } = props;
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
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
  const [sellVersion, setSellVersion] = useState(props.version);
  const [fromReservation, setFromReservation] = useState<Reservation | null>(null);
  // Ronda 8: ¿quién lo compró? Una persona que ya preguntó (se liga la venta y se precarga su oferta) u «otra».
  const [buyer, setBuyer] = useState<HoldPerson | "otra" | null>(null);
  // Ronda 10: si se eligió sola (única oferta que alcanza tu piso), se dice por qué y se puede cambiar.
  const [autoPicked, setAutoPicked] = useState(false);
  const channelOf = (c: string | null | undefined) => (CHANNELS as readonly string[]).includes(c ?? "") ? (c as (typeof CHANNELS)[number]) : null;
  const [agreedPrice, setAgreedPrice] = useState(props.listPrice ?? "");
  const [qty, setQty] = useState(1);
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>(defaultChannel);
  const [payment, setPayment] = useState<(typeof PAYMENTS)[number] | null>(props.hasMarketplace ? null : "EFECTIVO");
  // Nada marcado: ella confirma si ya tiene el dinero (nunca se da por pagada sola).
  const [paid, setPaid] = useState<boolean | null>(null);
  const [confirmLow, setConfirmLow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [undoAsk, setUndoAsk] = useState(false);
  const [key, setKey] = useState(() => newIdempotencyKey("sale"));
  const [result, setResult] = useState<{ id: string; version: number; folio: string; total: string; profit: string; marketplaceTaskId: string | null } | null>(null);
  const conflict = useResaleConflict(() => { setMode("idle"); setResult(null); setUndoAsk(false); });

  const unit = priceNumber(agreedPrice);
  const cost = props.costTotal ? Number(props.costTotal) : null;
  const units = fromReservation?.quantity ?? qty;
  const profit = cost !== null && Number.isFinite(unit) ? (unit - cost) * units : null;
  const heldDeposit = Number(fromReservation?.deposit ?? 0);
  const salePriceValid = Number.isFinite(unit) && unit > 0;
  const loss = profit !== null && profit < 0;
  const below = Boolean(props.floorPrice && unit > 0 && unit < Number(props.floorPrice));
  const needsConfirm = loss || below;
  // Hay que decir quién lo compró si ya hay interesadas (si no, la compradora quedaría como «no compró»).
  const needsBuyer = !fromReservation && props.people.length > 0 && buyer === null;
  const onHand = props.available + props.reservations.reduce((total, hold) => total + hold.quantity, 0);
  const willClose = units >= onHand ? props.people.filter((x) => !(buyer && buyer !== "otra" && x.inquiryId === buyer.inquiryId)) : [];
  const canSell = Boolean(props.listPrice) && props.available > 0;

  const acceptable = (person: HoldPerson) => {
    const offer = priceNumber(person.lastOffer?.agreedPrice ?? person.lastOffer?.amount);
    return offer > 0 && (!props.floorPrice || offer >= Number(props.floorPrice));
  };
  function pickBuyer(x: HoldPerson | "otra", auto = false) {
    setBuyer(x);
    setAutoPicked(auto);
    setConfirmLow(false);
    // El canal es el de donde llegó esa persona (p. ej. Marketplace), no «Mercado físico» por defecto.
    setChannel((x !== "otra" && channelOf(x.channel)) || defaultChannel);
    setAgreedPrice(offeredPrice(x === "otra" ? null : x.lastOffer, props.listPrice ?? "", props.floorPrice));
  }
  // «Ya me lo compró» desde la tarjeta de la interesada abre la venta con ella elegida.
  useEffect(() => {
    function onSellTo(e: Event) {
      const id = (e as CustomEvent<{ inquiryId: string }>).detail?.inquiryId;
      const x = props.people.find((p) => p.inquiryId === id);
      if (!x) return;
      openSell(null);
      pickBuyer(x);
    }
    window.addEventListener("resale:sell-to", onSellTo);
    return () => window.removeEventListener("resale:sell-to", onSellTo);
  });

  function openSell(r: Reservation | null) {
    conflict.clear();
    setSellVersion(props.version);
    setFromReservation(r);
    setBuyer(null);
    setAgreedPrice(r?.agreedPrice ?? props.listPrice ?? "");
    // Ronda 9: si solo una persona tiene una oferta que alcanza tu piso, se elige sola (con su oferta). Si no, hay
    // que tocar quién lo compró antes de ver el precio: nunca se guarda una venta sin ligar por descuido.
    const withOffer = r ? [] : props.people.filter(acceptable);
    setQty(1);
    setConfirmLow(false);
    setPaid(null);
    setKey(newIdempotencyKey("sale"));
    setMode("sell");
    setAutoPicked(false);
    setChannel(channelOf(r?.channel) ?? defaultChannel);
    if (withOffer.length === 1) pickBuyer(withOffer[0], true);
  }

  async function sell() {
    if (!payment || !salePriceValid) return;
    setBusy(true);
    try {
      const r = await recordResaleSale({ productId: props.productId, version: sellVersion, inquiryVersion: buyer && buyer !== "otra" ? buyer.version : undefined, quantity: units, unitPrice: agreedPrice, channel, paymentMethod: payment, paymentStatus: paid ? "PAGADO" : "PENDIENTE", reservationId: fromReservation?.id ?? null, inquiryId: !fromReservation && buyer && buyer !== "otra" ? buyer.inquiryId : null, belowFloorConfirmed: confirmLow, lossConfirmed: confirmLow, idempotencyKey: key });
      if ("conflict" in r) { conflict.show(r.conflict); return; }
      await refreshNow();
      setResult(r);
      setMode("done");
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar la venta", "Could not save the sale"))); }
    finally { setBusy(false); }
  }

  async function undo() {
    if (!result) return;
    setBusy(true);
    try { const r = await cancelResaleSale(result.id, "Deshecha al momento de registrarla", result.version); if ("conflict" in r) { conflict.show(r.conflict); return; } await refreshNow(); setMode("idle"); setResult(null); setUndoAsk(false); toast.success(t("Venta deshecha: la pieza regresó a tu inventario", "Sale undone: item back in stock")); }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo deshacer", "Could not undo"))); }
    finally { setBusy(false); }
  }

  const notice = <ResaleConflictNotice lang={lang} notice={conflict.notice} review={conflict.review} busy={busy || conflict.reviewing} />;
  if (mode === "done" && result) {
    const lost = Number(result.profit) < 0;
    return (
      <div ref={boxRef} className={`${card} scroll-mt-4 text-center`}>
        {notice}
        {lost ? <CircleAlert className="mx-auto h-14 w-14 text-red-600" aria-hidden /> : <CircleCheck className="mx-auto h-14 w-14 text-emerald-600" aria-hidden />}
        <p className="mt-1 text-2xl font-black">{t("Venta guardada", "Sale saved")} · {result.folio}</p>
        <p>{t("Vendiste", "You sold")} {props.title} {t("en", "for")} <b>{fmtMoney(result.total, lang)}</b></p>
        {lost
          ? <p className="text-xl font-black text-red-700">{t("Perdiste", "You lost")} {fmtMoney(Math.abs(Number(result.profit)), lang)}</p>
          : <p className="text-xl font-black text-emerald-700">{t("Ganaste", "You made")} {fmtMoney(result.profit, lang)}</p>}
        {(result.marketplaceTaskId || props.available <= 0) && (
          <div className="mt-3 rounded-2xl bg-amber-50 p-3 text-left text-sm text-amber-900">
            <p className="font-black">{props.hasMarketplace || result.marketplaceTaskId ? t("Ahora márcalo vendido en Facebook Marketplace", "Now mark it sold on Facebook Marketplace") : t("Si lo publicaste en Facebook Marketplace, márcalo vendido allá", "If you listed it on Facebook Marketplace, mark it sold there")}</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5">
              <li>{t("Abre Facebook y entra a Marketplace.", "Open Facebook and go to Marketplace.")}</li>
              <li>{t("Toca «Tu cuenta» (o «Vender») → «Tus publicaciones».", "Tap “Your account” (or “Sell”) → “Your listings”.")}</li>
              <li>{t("Busca este artículo y toca «Marcar como vendido».", "Find this item and tap “Mark as sold”.")}</li>
              {props.hasMarketplace
                ? <li>{t("Regresa aquí: abajo, en la sección Marketplace, toca «Ya la marqué vendida».", "Come back: below, in the Marketplace section, tap “Marked sold”.")}</li>
                : <li>{t("Listo. (Si quieres que Reymen te lo recuerde la próxima vez, pega el enlace de tu publicación en la sección Marketplace antes de vender.)", "Done. (To get a reminder next time, paste your listing link in the Marketplace section before selling.)")}</li>}
            </ol>
            {result.marketplaceTaskId && <p className="mt-1 text-xs">{t("Te dejé una tarea para que no se te olvide.", "A task was created so you don't forget.")}</p>}
          </div>
        )}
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
              {r.contactPhone && <p className="text-sm">{t("Teléfono", "Phone")}: <a className="font-bold underline" href={`tel:${r.contactPhone}`}>{formatPhone(r.contactPhone)}</a></p>}
              <p className="text-sm">{r.agreedPrice ? `${t("Precio acordado", "Agreed price")}: ${fmtMoney(r.agreedPrice, lang)} · ` : ""}{r.deposit && Number(r.deposit) > 0 ? `${t("Anticipo", "Deposit")}: ${fmtMoney(r.deposit, lang)}` : t("Sin anticipo", "No deposit")}</p>
              {r.agreedPrice && props.listPrice && Number(r.agreedPrice) !== Number(props.listPrice) && <p className="text-xs text-slate-600" data-testid="agreed-vs-list">{t(`Tu precio publicado ahora es ${fmtMoney(props.listPrice, lang)}; con esta persona se respeta lo acordado (${fmtMoney(r.agreedPrice, lang)}).`, `Your listing price is now ${fmtMoney(props.listPrice, lang)}; with this person the agreed price (${fmtMoney(r.agreedPrice, lang)}) stays.`)}</p>}
              {r.deposit && Number(r.deposit) > 0 && r.agreedPrice && <p className="text-xs font-bold text-slate-700">{t(`Falta cobrar: ${fmtMoney(Math.max(0, Number(r.agreedPrice) * r.quantity - Number(r.deposit)), lang)}`, `Left to collect: ${fmtMoney(Math.max(0, Number(r.agreedPrice) * r.quantity - Number(r.deposit)), lang)}`)}</p>}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button className={cn(btnSuccess, "min-h-[44px] text-sm")} onClick={() => openSell(r)}>{t("Ya vino y pagó", "Came and paid")}</button>
                <button className={cn(btnSoft, "min-h-[44px] text-sm")} disabled={busy} onClick={async () => { setBusy(true); try { const outcome = await releaseResaleReservation(r.id, props.productId, props.version); if ("conflict" in outcome) { conflict.show(outcome.conflict); return; } await refreshNow(); toast.success(t("Apartado liberado: vuelve a estar disponible", "Hold released: available again")); } catch (e) { toast.error(getErrorMessage(e, "Error")); } finally { setBusy(false); } }}>{t("No vino: liberar", "Didn't come: release")}</button>
              </div>
              {props.testTools && <button className="mt-2 w-full rounded-xl border border-dashed border-slate-300 p-2 text-xs font-bold text-slate-500" disabled={busy} onClick={async () => { setBusy(true); try { const outcome = await simulateResaleHoldExpiry(r.id, props.productId, props.version); if ("conflict" in outcome) { conflict.show(outcome.conflict); return; } await refreshNow(); toast.success(t("Apartado vencido (simulado)", "Hold expired (simulated)")); } catch (e) { toast.error(getErrorMessage(e, "Error")); } finally { setBusy(false); } }}>{t("Solo prueba: simular que se venció ya", "Test only: simulate expiry now")}</button>}
            </div>
          ))}
        </div>
      )}

      {notice}
      {mode === "idle" && (
        <div className="grid grid-cols-2 gap-2">
          <button className={btnSuccess} disabled={!canSell} onClick={() => openSell(null)}>{t("Ya se vendió", "It sold")}</button>
          <button className={btnSecondary} disabled={!canSell || props.status !== "DISPONIBLE"} onClick={() => setMode("reserve")}>{t("Apartar", "Hold")}</button>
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
          {!fromReservation && props.people.length > 0 && (
            <div data-testid="who-bought">
              <p className="font-black">{t("¿Quién lo compró?", "Who bought it?")}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {props.people.map((x) => (
                  <button key={x.inquiryId} type="button" onClick={() => pickBuyer(x)} className={cn("rounded-full border px-3 py-1.5 text-sm font-bold", buyer !== "otra" && buyer?.inquiryId === x.inquiryId ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-200 bg-white")}>
                    {buyer !== "otra" && buyer?.inquiryId === x.inquiryId ? "✓ " : ""}{x.name ?? t("Sin nombre", "No name")}{x.lastOffer ? ` · ${fmtMoney(x.lastOffer.amount, lang)}` : ""}
                  </button>
                ))}
                <button type="button" onClick={() => pickBuyer("otra")} className={cn("rounded-full border px-3 py-1.5 text-sm font-bold", buyer === "otra" ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-200 bg-white")}>{buyer === "otra" ? "✓ " : ""}{t("Venta sin compradora registrada", "Sale with no buyer on record")}</button>
              </div>
              {autoPicked && buyer && buyer !== "otra" && <p className="mt-1 rounded-xl bg-emerald-50 p-2 text-sm font-bold text-emerald-800" data-testid="auto-picked">{t(`Elegimos a ${buyer.name ?? "esta persona"} porque es la única con una oferta que alcanza lo menos que aceptas. Si fue otra persona, tócala arriba.`, `We picked ${buyer.name ?? "this person"} because they're the only one with an offer at or above your lowest. If it was someone else, tap them above.`)}</p>}
              {buyer && buyer !== "otra" && <OfferPriceChoice lang={lang} offer={buyer.lastOffer?.amount} listPrice={props.listPrice} agreedPrice={agreedPrice} onChange={(value) => { setAgreedPrice(value); setConfirmLow(false); }} disabled={busy} />}
            </div>
          )}
          {needsBuyer ? <p className="rounded-xl bg-slate-50 p-2 text-center text-sm font-bold text-slate-600">{t("Primero toca quién lo compró. Si no sabes, toca «Venta sin compradora registrada».", "First tap who bought it. If you don't know, tap “Sale with no buyer on record”.")}</p> : <>
          <p className="text-xl font-black" tabIndex={-1} data-autofocus>{units > 1 ? t("¿En cuánto cada una?", "How much each?") : t("¿En cuánto se vendió?", "Sold for how much?")}</p>
          <input className={input + " text-center text-2xl font-black"} inputMode="decimal" value={agreedPrice} onChange={(e) => { setAgreedPrice(e.target.value); setConfirmLow(false); }} />
          {heldDeposit > 0 && salePriceValid && <p className="text-center text-sm text-slate-600">{t("Anticipo", "Deposit")} {fmtMoney(heldDeposit, lang)} · {t("Resta por cobrar", "Left to collect")} {fmtMoney(Math.max(0, unit * units - heldDeposit), lang)}</p>}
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
          {willClose.length > 0 && !needsBuyer && (
            <p className="rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-900" data-testid="will-close">
              {t(`Al guardar ya no quedan piezas: ${willClose.map((x) => x.name ?? "sin nombre").join(", ")} quedará(n) como «No compró» (se vendió a otra persona).`, `After saving there are no items left: ${willClose.map((x) => x.name ?? "no name").join(", ")} will be marked “Didn't buy”.`)}
            </p>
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
          </>}
          <button className={loss ? cn(btn2, "bg-red-600 text-white") : btnSuccess} disabled={busy || needsBuyer || !salePriceValid || !payment || paid === null || (needsConfirm && !confirmLow)} onClick={sell}>{busy ? t("Guardando…", "Saving…") : t("Guardar venta", "Save sale")}</button>
          {(() => {
            const why = needsBuyer ? t("Toca quién lo compró (o «Venta sin compradora registrada»).", "Tap who bought it (or “Sale with no buyer on record”).")
              : !salePriceValid ? t("Escribe en cuánto se vendió (solo números, ej. 2999).", "Enter the sale price (numbers only, e.g. 2999).")
              : needsConfirm && !confirmLow ? t("Marca la casilla roja para confirmar el precio.", "Tick the red box to confirm the price.")
              : !payment ? t("Toca cómo te pagó.", "Tap how they paid.")
              : paid === null ? t("Dinos si ya tienes el dinero.", "Tell us if you have the money.")
              : null;
            return why ? <p className="text-center text-sm font-bold text-slate-600">{why}</p> : null;
          })()}
          <button className={btnSoft} onClick={() => setMode("idle")}>{t("Cancelar", "Cancel")}</button>
        </div>
      )}

      {mode === "reserve" && props.listPrice && (
        <HoldForm
          lang={lang}
          productId={props.productId}
          version={props.version}
          productTitle={props.title}
          listPrice={props.listPrice}
          floorPrice={props.floorPrice}
          costTotal={props.costTotal}
          reservationHours={props.reservationHours}
          hasMarketplace={props.hasMarketplace}
          people={props.people}
          onDone={() => { setMode("idle"); }}
          onCancel={() => setMode("idle")}
        />
      )}
    </div>
  );
}

const btn2 = "inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-base font-extrabold transition active:scale-[.99] disabled:opacity-50";

function Chips<T extends string>({ value, options, label, onChange }: { value: T | null; options: readonly T[]; label: (v: T) => string; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)} className={cn("rounded-full border-2 px-3 py-2 text-sm font-bold", value === o ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-800")}>{value === o ? "✓ " : ""}{label(o)}</button>)}
    </div>
  );
}
