import { CalendarDays } from "lucide-react";
import Link from "next/link";
import Form from "next/form";
import type { PeriodKey } from "@/lib/loyalty/period";
import { loyaltyStrings } from "@/lib/i18n-loyalty";
import { pickDict } from "@/lib/i18n-dict";
import type { Lang } from "@/lib/i18n";

export function WorkshopPeriodFilters({ lang, params, fromDay, toDay }: {
  lang: Lang;
  params: Record<string, string>;
  fromDay: string;
  toDay: string;
}) {
  const L = pickDict(loyaltyStrings, lang);
  const periods: [PeriodKey, string][] = [
    ["today", L.periodToday], ["7d", L.period7d], ["30d", L.period30d],
    ["month", L.periodMonth], ["custom", L.periodCustom],
  ];
  const { p, from, to, ...filters } = params;
  const selected = p || (from || to ? "custom" : undefined);
  const href = (values: Record<string, string>) => "/portal/workshop?" + new URLSearchParams({ ...filters, ...values });
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      {params.tab === "panel" && <CalendarDays size={24} aria-hidden />}
      <nav className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1" aria-label={lang === "es" ? "Periodo" : "Period"}>
        {periods.map(([key, label]) => (
          <Link key={key} href={href(key === "custom" ? { p: key, from: from || fromDay, to: to || toDay } : { p: key })}
            scroll={false} aria-current={selected === key ? "true" : undefined}
            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${selected === key && params.tab === "panel" ? "bg-[#065fbd] text-[#fff]" : selected === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
            {label}
          </Link>
        ))}
      </nav>
      {selected === "custom" && (
        <Form key={`${from ?? ""}:${to ?? ""}`} action="/portal/workshop" scroll={false} className="flex flex-wrap items-center gap-1.5 text-xs">
          {Object.entries(filters).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
          <input type="hidden" name="p" value="custom" />
          <input aria-label={L.from} name="from" type="date" defaultValue={from} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs" />
          <span aria-hidden="true" className="text-slate-400">–</span>
          <input aria-label={L.to} name="to" type="date" defaultValue={to} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs" />
          <button className="h-8 rounded-md bg-[#245A9F] px-3 font-medium text-white transition-colors hover:bg-[#1C4A84]">{L.apply}</button>
        </Form>
      )}
      {selected && selected !== "all" && <Link href={href(params.tab === "panel" ? {p:"all"} : {})} scroll={false} className="px-2 py-1 text-xs font-medium text-slate-600 hover:underline">{lang === "es" ? "Todas las fechas" : "All dates"}</Link>}
    </div>
  );
}
