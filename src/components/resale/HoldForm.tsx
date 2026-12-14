"use client";

import { useState } from "react";
import { CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { createResaleInquiry, reserveResaleProduct } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { cn } from "@/lib/utils";
import { fmtDateTime, fmtMoney, newIdempotencyKey, tr, type Lang } from "@/lib/resale/labels";
import { btnPrimary, btnSoft, input } from "./ui";

export type HoldPerson = { inquiryId: string; name: string | null; phone: string | null; lastOffer?: { amount: string } | null };

const num = (v: string) => Number(String(v).replace(/[$,\s]/g, ""));

/**
 * Confirmación de apartado (ronda 4): nunca se aparta de un toque. Muestra para quién, en cuánto, hasta cuándo y
 * que es sin anticipo. El precio acordado es obligatorio y no puede quedar debajo del piso (el servidor también lo
 * revisa). Con «people» se puede elegir a alguien que ya preguntó y se precargan su nombre y teléfono.
 */
export function HoldForm({ lang, productId, listPrice, floorPrice, reservationHours, hasMarketplace, person, people = [], onDone, onCancel }: {
  lang: Lang;
  productId: string;
  listPrice: string;
  floorPrice: string | null;
  reservationHours: number;
  hasMarketplace: boolean;
  /** Persona fija (desde su tarjeta de interesado). */
  person?: HoldPerson | null;
  /** Interesados activos para elegir (desde «Apartar» del producto). */
  people?: HoldPerson[];
  onDone: (r: { inquiryId: string | null }) => void;
  onCancel: () => void;
}) {
  const t = tr(lang);
  const offer = person?.lastOffer ? num(person.lastOffer.amount) : NaN;
  const floor = floorPrice ? num(floorPrice) : NaN;
  const offerOk = Number.isFinite(offer) && offer > 0 && (!Number.isFinite(floor) || offer >= floor) && offer <= num(listPrice);
  const [chosen, setChosen] = useState<HoldPerson | null>(person ?? null);
  const [name, setName] = useState(person?.name ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [price, setPrice] = useState(offerOk ? String(offer) : listPrice);
  const [hours, setHours] = useState(String(reservationHours));
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => newIdempotencyKey("res"));
  const [openedAt] = useState(() => Date.now());

  const p = num(price);
  const h = Number(hours);
  const priceOk = Number.isFinite(p) && p > 0;
  const belowFloor = priceOk && Number.isFinite(floor) && p < floor;
  const hoursOk = Number.isInteger(h) && h >= 1 && h <= 168;
  const who = (chosen?.name ?? name).trim();
  const until = hoursOk ? fmtDateTime(new Date(openedAt + h * 3_600_000).toISOString(), lang) : null;
  const problem = !priceOk
    ? t("Escribe el precio en que se lo apartas.", "Enter the price you're holding it at.")
    : belowFloor
      ? t(`Ese precio está debajo de lo menos que aceptas (${fmtMoney(floorPrice, lang)}). Pon uno igual o mayor.`, `That price is below the lowest you accept (${fmtMoney(floorPrice, lang)}). Use one equal or higher.`)
      : !hoursOk
        ? t("Las horas deben ser de 1 a 168 (una semana).", "Hours must be 1 to 168 (one week).")
        : null;

  function pick(x: HoldPerson | null) {
    setChosen(x);
    setName(x?.name ?? "");
    setPhone(x?.phone ?? "");
  }

  async function confirm() {
    if (problem) return;
    setBusy(true);
    try {
      let inquiryId = chosen?.inquiryId ?? null;
      const contactName = (chosen?.name ?? name).trim() || null;
      const contactPhone = (chosen?.phone ?? phone).trim() || null;
      // Sin persona elegida pero con nombre o teléfono: se usa (o reutiliza) su interesado, así no se duplica.
      if (!inquiryId && (contactName || contactPhone)) {
        inquiryId = (await createResaleInquiry({ productId, contactName, contactPhone, channel: hasMarketplace ? "FACEBOOK_MARKETPLACE" : "MERCADO_FISICO" })).id;
      }
      await reserveResaleProduct({ productId, inquiryId, contactName, agreedPrice: String(p), hours: h, idempotencyKey: key });
      toast.success(t("Apartado guardado", "Hold saved"));
      onDone({ inquiryId });
    } catch (e) { toast.error(getErrorMessage(e, t("No se pudo apartar", "Could not hold"))); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-3 rounded-2xl border-2 border-blue-200 bg-blue-50/40 p-3">
      <p className="text-xl font-black" tabIndex={-1} data-autofocus>{t("Confirmar apartado", "Confirm hold")}</p>

      {person ? (
        <p className="text-base"><b>{person.name ?? t("Sin nombre", "No name")}</b>{person.phone ? ` · ${person.phone}` : ""}</p>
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
            <input className={`${input} mt-1 text-base`} autoComplete="off" value={chosen ? chosen.name ?? "" : name} disabled={Boolean(chosen)} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </label>
          <label className="block text-sm font-bold">{t("Teléfono (opcional)", "Phone (optional)")}
            <input className={`${input} mt-1 text-base`} inputMode="tel" autoComplete="off" value={chosen ? chosen.phone ?? "" : phone} disabled={Boolean(chosen)} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
          </label>
        </>
      )}

      {person?.lastOffer && !offerOk && (
        <p className="flex gap-1.5 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-800"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{t(`Ofreció ${fmtMoney(person.lastOffer.amount, lang)}, que está debajo de lo que aceptas. Apártalo solo en un precio que sí aceptes.`, `They offered ${fmtMoney(person.lastOffer.amount, lang)}, below what you accept. Only hold it at a price you accept.`)}</p>
      )}

      <label className="block text-sm font-bold">{t("Precio acordado", "Agreed price")}
        <input className={`${input} mt-1 text-base`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        <span className="mt-0.5 block text-xs font-normal text-slate-500">{t(`Publicado en ${fmtMoney(listPrice, lang)}.`, `Listed at ${fmtMoney(listPrice, lang)}.`)}{floorPrice ? ` ${t(`Lo menos que aceptas: ${fmtMoney(floorPrice, lang)} (solo tú lo ves).`, `Lowest you accept: ${fmtMoney(floorPrice, lang)} (only you see it).`)}` : ""}</span>
      </label>
      <label className="block text-sm font-bold">{t("¿Cuántas horas se lo guardas?", "How many hours do you hold it?")}
        <input className={`${input} mt-1 text-base`} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} />
      </label>
      <p className="text-sm text-slate-600">{t("Anticipo: sin anticipo (Reymen todavía no registra anticipos; si te lo dan, anótalo tú).", "Deposit: none (Reymen doesn't record deposits yet; if you get one, note it yourself).")}</p>

      <div className="rounded-xl bg-white p-2 text-sm ring-1 ring-slate-200">
        <p className="font-black">{t("Resumen", "Summary")}</p>
        <p>{t("Para", "For")}: <b>{who || t("alguien sin nombre", "someone without a name")}</b></p>
        <p>{t("Precio", "Price")}: <b>{priceOk ? fmtMoney(p, lang) : "—"}</b></p>
        <p>{t("Se libera solo el", "Released automatically on")}: <b>{until ?? "—"}</b></p>
      </div>

      {problem && <p className="text-sm font-bold text-red-700">{problem}</p>}
      <button className={btnPrimary} disabled={busy || Boolean(problem)} onClick={confirm}>{busy ? t("Guardando…", "Saving…") : t("Confirmar apartado", "Confirm hold")}</button>
      <button className={btnSoft} disabled={busy} onClick={onCancel}>{t("Cancelar", "Cancel")}</button>
    </div>
  );
}
