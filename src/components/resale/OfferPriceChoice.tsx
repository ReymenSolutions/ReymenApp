import { fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import { btnSoft } from "./ui";

export type OfferPrice = { amount: string; agreedPrice?: string | null };

export const priceNumber = (value: string | null | undefined) => value?.trim() ? Number(value.replace(/[$,\s]/g, "")) : NaN;

export function offeredPrice(offer: OfferPrice | null | undefined, listPrice: string, floorPrice: string | null) {
  const floor = priceNumber(floorPrice);
  const amount = offer?.agreedPrice ?? offer?.amount;
  const n = priceNumber(amount);
  return amount && n > 0 && (offer?.agreedPrice || !Number.isFinite(floor) || n >= floor) ? amount : listPrice;
}

export function OfferPriceChoice({ lang, offer, listPrice, agreedPrice, onChange, disabled }: {
  lang: Lang; offer?: string | null; listPrice?: string | null; agreedPrice: string; onChange: (price: string) => void; disabled?: boolean;
}) {
  if (!offer || !listPrice || !(priceNumber(offer) > priceNumber(listPrice))) return null;
  const t = tr(lang);
  return (
    <div className="space-y-1 rounded-xl bg-blue-50 p-2 text-sm" data-testid="above-list-offer">
      <p className="font-bold">{t("Te ofreció más que tu precio", "They offered more than your price")}</p>
      <p>{t("¿En qué precio quieres cerrar?", "Which price do you want to use?")}</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={`${btnSoft} aria-pressed:ring-2 aria-pressed:ring-blue-600`} disabled={disabled} aria-pressed={priceNumber(agreedPrice) === priceNumber(offer)} onClick={() => onChange(offer)}>{t("Aceptar", "Accept")} {fmtMoney(priceNumber(offer), lang)}</button>
        <button type="button" className={`${btnSoft} aria-pressed:ring-2 aria-pressed:ring-blue-600`} disabled={disabled} aria-pressed={priceNumber(agreedPrice) === priceNumber(listPrice)} onClick={() => onChange(listPrice)}>{t("Publicado", "Listed")} {fmtMoney(listPrice, lang)}</button>
      </div>
    </div>
  );
}
