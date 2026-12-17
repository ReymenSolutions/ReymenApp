import { fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import type { resaleFinancials } from "@/lib/resale/summary";

export function FinancialResult({ lang, result }: { lang: Lang; result: Awaited<ReturnType<typeof resaleFinancials>> }) {
  const t = tr(lang);
  const signed = (v: string) => `${Number(v) < 0 ? "−" : ""}${fmtMoney(Math.abs(Number(v)), lang)}`;
  return (
    <div className="mt-2 space-y-1 text-sm">
      <dl className="space-y-1">
        <div className="flex justify-between gap-2"><dt>{t("Ganancia de ventas", "Sales profit")}</dt><dd className="font-bold" data-testid="sales-profit">{signed(result.profit)}</dd></div>
        <div className="flex justify-between gap-2"><dt>{t("Perdido en dañado", "Lost to damage")}</dt><dd className="font-bold" data-testid="shrink-loss">{fmtMoney(result.shrinkLoss, lang)}</dd></div>
        <div className="flex justify-between gap-2"><dt>{t("Devoluciones", "Returns")}</dt><dd className="font-bold" data-testid="resale-returns">{fmtMoney(result.returns, lang)}</dd></div>
        <div className="flex justify-between gap-2 border-t border-slate-200 pt-1 font-black"><dt>{t("Resultado final", "Final result")}</dt><dd className={Number(result.netProfit) < 0 ? "text-red-700" : "text-emerald-700"} data-testid="net-profit">{signed(result.netProfit)}</dd></div>
      </dl>
      <p className="text-xs text-slate-500">{t("Devoluciones muestra el monto de las ventas devueltas del periodo. El resultado final resta lo perdido en dañado de la ganancia de las ventas vigentes.", "Returns shows the amount of sales returned in the period. The final result deducts damage losses from the profit on active sales.")}</p>
    </div>
  );
}
