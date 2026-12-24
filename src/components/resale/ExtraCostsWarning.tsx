import { tr, type Lang } from "@/lib/resale/labels";

export function ExtraCostsWarning({ cost, extras, lang }: { cost: number; extras: number; lang: Lang }) {
  if (!Number.isFinite(cost) || !Number.isFinite(extras) || extras <= 0 || extras <= cost) return null;
  const t = tr(lang);
  return <p role="status" className="mt-2 rounded-xl bg-amber-50 p-2 text-sm font-bold text-amber-900">{t("Los gastos extra son mayores que el costo de la pieza. Revisa los montos antes de guardar.", "Extra costs exceed the item cost. Review the amounts before saving.")}</p>;
}
