"use client";

import { createElement } from "react";
import Link from "next/link";
import { BookOpen, House, FileText, ClipboardList, Users, Box, ShoppingCart, Calculator, Settings, ChevronDown, type LucideIcon } from "lucide-react";
import { CarIcon } from "./CarIcon";

const icons: Record<string, LucideIcon> = { guide: BookOpen, panel: House, quotes: FileText, orders: ClipboardList, vehicles: CarIcon, contacts: Users, inventory: Box, purchases: ShoppingCart, cash: Calculator, invoices: FileText, settings: Settings };

type Tab = { id: string; es: string; en: string };

export function WorkshopTabs({ tabs, selected, lang, pending }: { tabs: Tab[]; selected: string; lang: string; pending: number }) {
  const es = lang === "es";
  const current = tabs.find((tab) => tab.id === selected);
  const link = (tab: Tab, className: string, on: string, off: string) => {
    const active = selected === tab.id, Icon = icons[tab.id];
    return <Link key={tab.id} href={`/portal/workshop?tab=${tab.id}`} aria-current={active ? "page" : undefined} className={`inline-flex min-w-0 items-center gap-2 text-sm transition-colors focus-visible:outline-offset-[-2px] ${className} ${active ? on : off}`}>
      {Icon && <Icon aria-hidden className="shrink-0" size={23} strokeWidth={1.5} />}
      <span>{es ? tab.es : tab.en}</span>
      {tab.id === "quotes" && pending > 0 && <span className="ml-1 rounded-full bg-[#B4232D] px-1.5 py-0.5 text-[10px] text-[#FFFFFF]">{pending}</span>}
    </Link>;
  };

  // En el celular no caben once pestañas: se elige la sección en un menú. En pantallas grandes van todas, sin deslizar.
  return (
    <nav aria-label={es ? "Secciones del taller" : "Workshop sections"} className="mb-5 lg:mb-6">
      <details key={selected} className="group rounded-card border border-slate-300 bg-white shadow-card lg:hidden">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-base font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
          {current && icons[current.id] && createElement(icons[current.id], { "aria-hidden": true, className: "shrink-0", size: 23, strokeWidth: 1.5 })}
          <span className="min-w-0 flex-1">{current ? (es ? current.es : current.en) : (es ? "Secciones" : "Sections")}</span>
          {pending > 0 && <span className="rounded-full bg-[#B4232D] px-2 py-0.5 text-xs text-[#FFFFFF]">{es ? `${pending} por atender` : `${pending} to review`}</span>}
          <span className="text-sm font-medium text-slate-700">{es ? "Cambiar" : "Change"}</span>
          <ChevronDown aria-hidden size={20} className="shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid grid-cols-2 gap-1 border-t border-slate-200 p-2">
          {tabs.map((tab) => link(tab, "min-h-12 rounded-lg px-2", "bg-blue-100 font-semibold text-slate-950", "font-medium text-slate-800"))}
        </div>
      </details>
      <div className="hidden flex-wrap items-end gap-1 border-b border-slate-200 lg:flex">
        {tabs.map((tab) => link(tab, "shrink-0 whitespace-nowrap border-b-4 px-3 py-2 xl:px-4", "border-[#ef1646] font-semibold text-slate-950", "border-transparent font-medium text-slate-800 hover:text-slate-950"))}
      </div>
    </nav>
  );
}
