"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { cancelResaleSale, recordResaleSale, releaseResaleReservation, reserveResaleProduct } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { CHANNEL_LABEL, PAYMENT_LABEL, fmtMoney, newIdempotencyKey, tr, type Lang } from "@/lib/resale/labels";
import { cn } from "@/lib/utils";
import { btnPrimary, btnSecondary, btnSoft, btnSuccess, card, input } from "./ui";

const CHANNELS = ["MERCADO_FISICO", "FACEBOOK_MARKETPLACE", "WHATSAPP", "INSTAGRAM", "FACEBOOK_PAGE"] as const;
const PAYMENTS = ["EFECTIVO", "TRANSFERENCIA", "TARJETA", "OTRO"] as const;

type Reservation = { id: string; contactName: string | null; quantity: number; expiresAt: string; agreedPrice: string | null };

/**
 * «Ya se vendió» en pocos toques: precio publicado ya puesto, canal y pago con valores comunes. Reymen descuenta
 * inventario, calcula ganancia y avisa si falta marcar Marketplace. «Deshacer» cancela con motivo.
 */
export function SellAndReserve(props: { lang: Lang; productId: string; title: string; available: number; status: string; listPrice: string | null; floorPrice: string | null; costTotal: string | null; reservationHours: number; reservations: Reservation[]; hasMarketplace: boolean }) {
  const { lang } = props;
  const t = tr(lang);
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "sell" | "reserve" | "done">("idle");
  const [fromReservation, setFromReservation] = useState<Reservation | null>(null);
  const [price, setPrice] = useState(props.listPrice ?? "");
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>("MERCADO_FISICO");
  const [payment, setPayment] = useState<(typeof PAYMENTS)[number]>("EFECTIVO");
  const [paid, setPaid] = useState(true);
  const [belowOk, setBelowOk] = useState(false);
  const [name, setName] = useState("");
  const [hours, setHours] = useState(String(props.reservationHours));
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => newIdempotencyKey("sale"));
  const [result, setResult] = useState<{ id: string; total: string; profit: string; marketplaceTaskId: string | null } | null>(null);

  const below = props.floorPrice && Number(price) < Number(props.floorPrice);
  const profit = props.costTotal && price ? Number(price) - Number(props.costTotal) : null;

  function openSell(r: Reservation | null) {
    setFromReservation(r);
    setPrice(r?.agreedPrice ?? props.listPrice ?? "");
    setKey(newIdempotencyKey("sale"));
    setMode("sell");
  }

  async function sell() {
    setBusy(true);
    try {
      const r = await recordResaleSale({ productId: props.productId, quantity: fromReservation?.quantity ?? 1, unitPrice: price, channel, paymentMethod: payment, paymentStatus: paid ? "PAGADO" : "PENDIENTE", reservationId: fromReservation?.id ?? null, belowFloorConfirmed: belowOk, idempotencyKey: key });
      setResult(r);
      setMode("done");
      router.refresh();
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo guardar la venta", "Could not save the sale"))); }
    finally { setBusy(false); }
  }

  async function reserve() {
    setBusy(true);
    try {
      await reserveResaleProduct({ productId: props.productId, contactName: name || null, hours: Number(hours), idempotencyKey: newIdempotencyKey("res") });
      toast.success(t("Apartado guardado", "Hold saved"));
      setMode("idle");
      setName("");
      router.refresh();
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo apartar", "Could not hold"))); }
    finally { setBusy(false); }
  }

  async function undo() {
    if (!result) return;
    setBusy(true);
    try { await cancelResaleSale(result.id, t("Deshecha al momento", "Undone right away")); toast.success(t("Venta deshecha", "Sale undone")); setMode("idle"); setResult(null); router.refresh(); }
    catch (e) { toast.error(getErrorMessage(e, t("No se pudo deshacer", "Could not undo"))); }
    finally { setBusy(false); }
  }

  if (mode === "done" && result) {
    return (
      <div className={`${card} text-center`}>
        <CircleCheck className="mx-auto h-14 w-14 text-emerald-600" aria-hidden />
        <p className="mt-1 text-2xl font-black">{t("Venta guardada", "Sale saved")}</p>
        <p>{t("Vendiste", "You sold")} {props.title} {t("en", "for")} <b>{fmtMoney(result.total, lang)}</b></p>
        <p className="text-xl font-black text-emerald-700">{t("Ganaste", "You made")} {fmtMoney(result.profit, lang)}</p>
        {result.marketplaceTaskId && <p className="mt-3 rounded-2xl bg-amber-50 p-3 text-sm font-bold text-amber-800">{t("Recuerda marcarla vendida en Marketplace para que no te sigan preguntando. Te dejé una tarea.", "Remember to mark it sold on Marketplace so people stop asking. A task was created.")}</p>}
        <div className="mt-3 space-y-2">
          {result.marketplaceTaskId && <a href="#marketplace" className={btnSecondary}>{t("Ver publicación", "See listing")}</a>}
          <Link href="/portal/reventa" className={btnPrimary}>{t("Volver al inicio", "Back home")}</Link>
          <button className={btnSoft} disabled={busy} onClick={undo}>{t("Deshacer venta", "Undo sale")}</button>
        </div>
      </div>
    );
  }

  return (
    <div className={card}>
      {props.reservations.length > 0 && (
        <div className="mb-3 space-y-2">
          {props.reservations.map((r) => (
            <div key={r.id} className="rounded-2xl bg-blue-50 p-3">
              <p className="font-black">{t("Apartado", "Held")}: {r.contactName ?? t("sin nombre", "no name")} · {r.quantity}</p>
              <p className="text-sm">{t("Vence", "Expires")} {new Date(r.expiresAt).toLocaleString(lang === "es" ? "es-MX" : "en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}{r.agreedPrice ? ` · ${fmtMoney(r.agreedPrice, lang)}` : ""}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button className={cn(btnSuccess, "min-h-[44px] text-sm")} onClick={() => openSell(r)}>{t("Ya pasó y pagó", "Picked up & paid")}</button>
                <button className={cn(btnSoft, "min-h-[44px] text-sm")} disabled={busy} onClick={async () => { setBusy(true); try { await releaseResaleReservation(r.id, props.productId); router.refresh(); } catch (e) { toast.error(getErrorMessage(e, "Error")); } finally { setBusy(false); } }}>{t("Liberar", "Release")}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {mode === "idle" && (
        <div className="grid grid-cols-2 gap-2">
          <button className={btnSuccess} disabled={props.available <= 0} onClick={() => openSell(null)}>{t("Ya se vendió", "It sold")}</button>
          <button className={btnSecondary} disabled={props.available <= 0 || !props.listPrice || props.status !== "DISPONIBLE"} onClick={() => setMode("reserve")}>{t("Apartar", "Hold")}</button>
          {props.available <= 0 && <p className="col-span-2 text-sm text-slate-500">{t("No hay piezas libres.", "No free items.")}</p>}
          {!props.listPrice && props.available > 0 && <p className="col-span-2 text-sm text-slate-500">{t("Para apartar u ofrecer, primero aprueba el precio.", "Approve the price before holding or offering.")}</p>}
        </div>
      )}

      {mode === "sell" && (
        <div className="space-y-3">
          <p className="text-xl font-black">{t("¿En cuánto se vendió?", "Sold for how much?")}</p>
          <input className={input + " text-center text-2xl font-black"} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          {profit !== null && Number.isFinite(profit) && <p className={cn("text-center font-bold", profit < 0 ? "text-red-700" : "text-emerald-700")}>{t("Ganas", "You make")} {fmtMoney(profit, lang)}</p>}
          {below && <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-800"><input type="checkbox" className="mt-1 h-5 w-5" checked={belowOk} onChange={(e) => setBelowOk(e.target.checked)} />{t("Está debajo de tu piso. Sí la vendí así.", "It's below your floor. I did sell it at this price.")}</label>}
          <p className="font-black">{t("¿Dónde?", "Where?")}</p>
          <Chips value={channel} options={CHANNELS} label={(c) => CHANNEL_LABEL[c][lang]} onChange={setChannel} />
          <p className="font-black">{t("¿Cómo pagó?", "Payment?")}</p>
          <Chips value={payment} options={PAYMENTS} label={(c) => PAYMENT_LABEL[c][lang]} onChange={(v) => { setPayment(v); setPaid(v === "EFECTIVO"); }} />
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" className="h-5 w-5" checked={paid} onChange={(e) => setPaid(e.target.checked)} />{t("Ya tengo el dinero", "I have the money")}</label>
          {!paid && <p className="text-xs text-slate-500">{t("Quedará «por cobrar». Una captura de transferencia no cuenta como pago hasta que tú lo confirmes.", "It will stay 'to collect'. A transfer screenshot isn't payment until you confirm it.")}</p>}
          <button className={btnSuccess} disabled={busy || !price || Boolean(below && !belowOk)} onClick={sell}>{busy ? t("Guardando…", "Saving…") : t("Guardar venta", "Save sale")}</button>
          <button className={btnSoft} onClick={() => setMode("idle")}>{t("Cancelar", "Cancel")}</button>
        </div>
      )}

      {mode === "reserve" && (
        <div className="space-y-3">
          <p className="text-xl font-black">{t("¿A nombre de quién?", "For whom?")}</p>
          <input className={input} placeholder={t("Nombre (opcional)", "Name (optional)")} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          <label className="block text-sm font-bold">{t("Horas que dura el apartado", "Hours the hold lasts")}<input className={input} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} /></label>
          <button className={btnPrimary} disabled={busy} onClick={reserve}>{busy ? t("Guardando…", "Saving…") : t("Apartar", "Hold")}</button>
          <button className={btnSoft} onClick={() => setMode("idle")}>{t("Cancelar", "Cancel")}</button>
        </div>
      )}
    </div>
  );
}

function Chips<T extends string>({ value, options, label, onChange }: { value: T; options: readonly T[]; label: (v: T) => string; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => <button key={o} type="button" onClick={() => onChange(o)} className={cn("rounded-full border px-3 py-2 text-sm font-bold", value === o ? "border-[#0b5cff] bg-blue-50 text-[#0b3b8f]" : "border-slate-200 bg-white")}>{label(o)}</button>)}
    </div>
  );
}
