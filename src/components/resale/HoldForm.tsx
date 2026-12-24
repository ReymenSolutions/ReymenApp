"use client";

import { useState } from "react";
import { CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { createResaleInquiry, reserveResaleProduct } from "@/actions/resale";
import { ContactNameChoice } from "./ContactNameChoice";
import { offeredPrice, OfferPriceChoice, priceNumber as num, type OfferPrice } from "./OfferPriceChoice";
import { formatPhone } from "@/lib/phone";
import type { ContactChoice } from "@/lib/resale/replies";
import { getErrorMessage } from "@/lib/user-error";
import { cn } from "@/lib/utils";
import { fmtDateTime, fmtMoney, newIdempotencyKey, tr, type Lang } from "@/lib/resale/labels";
import { btnPrimary, btnSoft, input } from "./ui";
import { ResaleConflictNotice, useResaleConflict } from "./ResaleConflictNotice";
import { useFreshRefresh } from "./useFreshRefresh";

export type HoldPerson = { inquiryId: string; version: number; name: string | null; phone: string | null; lastOffer?: OfferPrice | null; channel?: string | null };

/**
 * Confirmación de apartado (ronda 4): nunca se aparta de un toque. Muestra para quién, en cuánto, hasta cuándo y
 * que es sin anticipo. El precio acordado es obligatorio y no puede quedar debajo del piso (el servidor también lo
 * revisa). Con «people» se puede elegir a alguien que ya preguntó y se precargan su nombre y teléfono.
 */
export function HoldForm({ lang, productId, version, productTitle, listPrice, floorPrice, costTotal, reservationHours, hasMarketplace, person, people = [], initialPrice, onDone, onCancel }: {
  lang: Lang;
  productId: string;
  version: number;
  productTitle: string;
  listPrice: string;
  floorPrice: string | null;
  costTotal: string | null;
  reservationHours: number;
  hasMarketplace: boolean;
  /** Persona fija (desde su tarjeta de interesado). */
  person?: HoldPerson | null;
  /** Interesados activos para elegir (desde «Apartar» del producto). */
  people?: HoldPerson[];
  initialPrice?: string;
  onDone: (r: { inquiryId: string | null; reservationId: string }) => void;
  onCancel: () => void;
}) {
  const t = tr(lang);
  const refreshNow = useFreshRefresh();
  const revision = useResaleConflict(onCancel);
  const [seenVersion] = useState(version);
  const floor = floorPrice ? num(floorPrice) : NaN;
  const [chosen, setChosen] = useState<HoldPerson | null>(person ?? null);
  const [name, setName] = useState(person?.name ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [agreedPrice, setAgreedPrice] = useState(() => initialPrice ?? offeredPrice(person?.lastOffer, listPrice, floorPrice));
  const [conflict, setConflict] = useState<Omit<ContactChoice, "decision"> | null>(null);
  const [hours, setHours] = useState(String(reservationHours));
  const [deposit, setDeposit] = useState("");
  const [lowOk, setLowOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => newIdempotencyKey("res"));
  const [openedAt] = useState(() => Date.now());

  const p = num(agreedPrice);
  const offer = chosen?.lastOffer?.amount;
  const profit = costTotal === null ? null : p - num(costTotal);
  const h = Number(hours);
  const priceOk = Number.isFinite(p) && p > 0;
  const belowFloor = priceOk && Number.isFinite(floor) && p < floor;
  const hoursOk = Number.isInteger(h) && h >= 1 && h <= 168;
  const d = deposit.trim() ? num(deposit) : 0;
  const depositOk = Number.isFinite(d) && d >= 0 && (!priceOk || d <= p);
  const who = (chosen?.name ?? name).trim();
  const until = hoursOk ? fmtDateTime(new Date(openedAt + h * 3_600_000).toISOString(), lang) : null;
  // Por qué no se puede confirmar todavía, en palabras simples.
  const problem = !priceOk
    ? t("Escribe el precio acordado (solo números, ej. 2999).", "Enter the agreed price (numbers only, e.g. 2999).")
    : belowFloor && !lowOk
      ? t("Marca la casilla roja si de verdad lo apartas debajo de lo que aceptas.", "Tick the red box if you really hold it below what you accept.")
      : !depositOk
        ? t("El anticipo debe ser un número entre 0 y el precio acordado.", "The deposit must be a number between 0 and the agreed price.")
        : !hoursOk
          ? t("Las horas deben ser de 1 a 168 (una semana).", "Hours must be 1 to 168 (one week).")
          : null;

  function changePrice(value: string) {
    setAgreedPrice(value);
    setLowOk(false);
  }

  function pick(x: HoldPerson | null) {
    setChosen(x);
    setName(x?.name ?? "");
    setPhone(x?.phone ?? "");
    setConflict(null);
    changePrice(offeredPrice(x?.lastOffer, listPrice, floorPrice));
  }

  async function confirm(contactChoice?: ContactChoice) {
    if (problem) return;
    setBusy(true);
    try {
      let inquiryId = chosen?.inquiryId ?? null;
      let inquiryVersion = chosen?.version;
      let contactName = chosen?.name ?? name;
      const contactPhone = (chosen?.phone ?? phone).trim() || null;
      // Sin persona elegida pero con nombre o teléfono: se usa (o reutiliza) su interesado, así no se duplica.
      if (!inquiryId && (contactName || contactPhone)) {
        const result = await createResaleInquiry({ productId, version: seenVersion, contactName, contactPhone, contactChoice, channel: hasMarketplace ? "FACEBOOK_MARKETPLACE" : "MERCADO_FISICO" });
        if (result.revisionConflict) { revision.show(result.revisionConflict); return; }
        if ("conflict" in result && result.conflict) { setConflict(result.conflict); return; }
        inquiryId = result.id ?? null;
        inquiryVersion = result.version;
        contactName = result.contactName ?? "";
        setName(contactName);
        setConflict(null);
      }
      const reservation = await reserveResaleProduct({ productId, version: seenVersion, inquiryId, inquiryVersion, contactName, agreedPrice: String(p), deposit: d > 0 ? String(d) : null, belowFloorConfirmed: belowFloor && lowOk, hours: h, idempotencyKey: key });
      if ("conflict" in reservation) { revision.show(reservation.conflict); return; }
      await refreshNow();
      toast.success(t("Apartado guardado", "Hold saved"));
      onDone({ inquiryId, reservationId: reservation.id });
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo apartar", "Could not hold"))); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-3 rounded-2xl border-2 border-blue-200 bg-blue-50/40 p-3">
      <ResaleConflictNotice lang={lang} notice={revision.notice} review={revision.review} busy={busy || revision.reviewing} field="hold" />
      <p className="text-xl font-black" tabIndex={-1} data-autofocus>{t("Confirmar apartado", "Confirm hold")}</p>
      <p className="text-sm text-slate-600">{t("Producto", "Item")}: <b>{productTitle}</b></p>

      {person ? (
        <p className="text-base"><b>{person.name ?? t("Sin nombre", "No name")}</b>{person.phone ? ` · ${formatPhone(person.phone)}` : ""}</p>
      ) : (
        <>
          {people.length > 0 && (
            <div>
              <p className="text-sm font-bold">{t("¿Es alguien que ya preguntó?", "Someone who already asked?")}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {people.map((x) => (
                  <button key={x.inquiryId} type="button" onClick={() => pick(chosen?.inquiryId === x.inquiryId ? null : x)} className={cn("rounded-full border px-3 py-1.5 text-sm font-bold", chosen?.inquiryId === x.inquiryId ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 bg-white")}>
                    {x.name ?? t("Sin nombre", "No name")}
                  </button>
                ))}
              </div>
            </div>
          )}
          <label className="block text-sm font-bold">{t("Nombre", "Name")}
            <input className={`${input} mt-1 text-base`} autoComplete="off" value={chosen ? chosen.name ?? "" : name} disabled={Boolean(chosen)} onChange={(e) => { setName(e.target.value); setConflict(null); }} maxLength={120} />
          </label>
          <label className="block text-sm font-bold">{t("Teléfono (opcional)", "Phone (optional)")}
            <input className={`${input} mt-1 text-base`} inputMode="tel" autoComplete="off" value={chosen?.phone ? formatPhone(chosen.phone) : phone} disabled={Boolean(chosen)} onChange={(e) => { setPhone(e.target.value); setConflict(null); }} maxLength={30} />
          </label>
        </>
      )}

      <OfferPriceChoice lang={lang} offer={offer} listPrice={listPrice} agreedPrice={agreedPrice} onChange={changePrice} disabled={busy} />
      {offer && num(offer) < floor && (
        <p className="flex gap-1.5 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-800"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{t(`Ofreció ${fmtMoney(offer, lang)}, que está debajo de lo que aceptas.`, `They offered ${fmtMoney(offer, lang)}, below what you accept.`)}</p>
      )}

      <label className="block text-sm font-bold">{t("Precio acordado", "Agreed price")}
        <input className={`${input} mt-1 text-base`} inputMode="decimal" value={agreedPrice} onChange={(e) => changePrice(e.target.value)} />
        <span className="mt-0.5 block text-xs font-normal text-slate-500">{t(`Publicado en ${fmtMoney(listPrice, lang)}.`, `Listed at ${fmtMoney(listPrice, lang)}.`)}{floorPrice ? ` ${t(`Lo menos que aceptas: ${fmtMoney(floorPrice, lang)} (solo tú lo ves).`, `Lowest you accept: ${fmtMoney(floorPrice, lang)} (only you see it).`)}` : ""}</span>
      </label>
      {belowFloor && (
        <label className="flex items-start gap-2 rounded-xl border-2 border-red-300 bg-red-50 p-2 text-sm font-bold text-red-700">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={lowOk} onChange={(e) => setLowOk(e.target.checked)} />
          {t(`Ese precio está debajo de lo menos que aceptas (${fmtMoney(floorPrice, lang)}). Sí lo aparto así.`, `That price is below the lowest you accept (${fmtMoney(floorPrice, lang)}). Hold it anyway.`)}
        </label>
      )}
      <label className="block text-sm font-bold">{t("Anticipo (opcional)", "Deposit (optional)")}
        <input className={`${input} mt-1 text-base`} inputMode="decimal" placeholder="$0" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
        <span className="mt-0.5 block text-xs font-normal text-slate-500">{t("Lo que te dejó para apartarlo. Vacío = sin anticipo.", "What they left to hold it. Empty = no deposit.")}</span>
      </label>
      <label className="block text-sm font-bold">{t("¿Cuántas horas se lo guardas?", "How many hours do you hold it?")}
        <input className={`${input} mt-1 text-base`} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} />
      </label>

      <div className="rounded-xl bg-white p-2 text-sm ring-1 ring-slate-200">
        <p className="font-black">{t("Resumen", "Summary")}</p>
        <p>{t("Para", "For")}: <b>{who || t("alguien sin nombre", "someone without a name")}</b></p>
        <p>{t("Producto", "Item")}: <b>{productTitle}</b></p>
        <p>{t("Precio acordado", "Agreed price")}: <b className={belowFloor ? "text-red-700" : ""}>{priceOk ? fmtMoney(p, lang) : "—"}</b>{belowFloor ? ` ${t("(debajo de lo que aceptas)", "(below what you accept)")}` : ""}</p>
        {priceOk && profit !== null && <p className={profit < 0 ? "font-bold text-red-700" : "font-bold text-emerald-700"}>{profit < 0 ? t("Perderías", "You would lose") : t("Ganarías", "You would make")} {fmtMoney(Math.abs(profit), lang)}</p>}
        <p>{t("Anticipo", "Deposit")}: <b>{d > 0 && depositOk ? fmtMoney(d, lang) : t("sin anticipo", "none")}</b></p>
        <p>{t("Se libera solo el", "Released automatically on")}: <b>{until ?? "—"}</b></p>
      </div>

      {problem && <p className="text-sm font-bold text-red-700">{problem}</p>}
      {conflict && <ContactNameChoice contact={conflict} enteredName={name} lang={lang} busy={busy || Boolean(problem)} onChoose={confirm} onCancel={() => setConflict(null)} />}
      <button className={btnPrimary} disabled={busy || Boolean(problem) || Boolean(conflict)} onClick={() => void confirm()}>{busy ? t("Guardando…", "Saving…") : t("Confirmar apartado", "Confirm hold")}</button>
      <button className={btnSoft} disabled={busy} onClick={onCancel}>{t("Cancelar", "Cancel")}</button>
    </div>
  );
}
