import type { OrderProfit as Profit } from "@/lib/workshop/profit";

const fmt = (v: { toFixed(n: number): string }) => `$${Number(v.toFixed(2)).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Utilidad estimada (cotización) frente a utilidad real (refacciones a costo de compra). Solo para finanzas. */
export function OrderProfit({ profit, es }: { profit: Profit; es: boolean }) {
  const diff = profit.utilidadEstimada === null ? null : profit.utilidadReal.minus(profit.utilidadEstimada);
  return (
    <details className="my-2 rounded border border-slate-200 p-2">
      <summary className="cursor-pointer text-sm">
        {es ? "Utilidad real" : "Actual profit"}: <strong className={profit.utilidadReal.lt(0) ? "text-red-700" : "text-emerald-700"}>{fmt(profit.utilidadReal)} MXN</strong>
        {profit.utilidadEstimada !== null && <span className="text-slate-500"> · {es ? "estimada" : "estimated"} {fmt(profit.utilidadEstimada)}{diff && !diff.isZero() && <> ({diff.gt(0) ? "+" : "−"}{fmt(diff.abs())})</>}</span>}
      </summary>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:max-w-md">
        <dt>{es ? "Cobrado sin IVA" : "Charged before VAT"}</dt><dd className="text-right">{fmt(profit.ingresoNeto)}</dd>
        <dt>{es ? "Refacciones (costo de compra)" : "Parts (purchase cost)"}</dt><dd className="text-right">−{fmt(profit.costoRealRefacciones)}</dd>
        <dt>{es ? "Mano de obra y servicios (costo capturado)" : "Labor and services (entered cost)"}</dt><dd className="text-right">−{fmt(profit.costoOtros)}</dd>
        <dt className="font-semibold">{es ? "Utilidad real" : "Actual profit"}</dt><dd className="text-right font-semibold">{fmt(profit.utilidadReal)}</dd>
        <dt>{es ? "Costo estimado al cotizar" : "Cost estimated in quote"}</dt><dd className="text-right">{profit.costoEstimado === null ? "—" : fmt(profit.costoEstimado)}</dd>
      </dl>
      {(profit.salidasSinCompra > 0 || profit.lineasSinCosto > 0) && (
        <p className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
          {profit.salidasSinCompra > 0 && (es
            ? `${profit.salidasSinCompra} salida(s) de refacción sin compra registrada: se usó el costo de la línea o del catálogo. Registra la compra para un resultado exacto. `
            : `${profit.salidasSinCompra} part issue(s) with no recorded purchase: the line or catalog cost was used. Record the purchase for an exact result. `)}
          {profit.lineasSinCosto > 0 && (es
            ? `${profit.lineasSinCosto} línea(s) de mano de obra o servicio sin costo: cuentan como $0.`
            : `${profit.lineasSinCosto} labor or service line(s) without cost: counted as $0.`)}
        </p>
      )}
    </details>
  );
}
