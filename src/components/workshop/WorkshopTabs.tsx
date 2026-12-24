"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { BookOpen, House, FileText, ClipboardList, Users, Box, ShoppingCart, Calculator, Settings, type LucideIcon } from "lucide-react";
import { CarIcon } from "./CarIcon";

const icons: Record<string, LucideIcon> = { guide: BookOpen, panel: House, quotes: FileText, orders: ClipboardList, vehicles: CarIcon, contacts: Users, inventory: Box, purchases: ShoppingCart, cash: Calculator, invoices: FileText, settings: Settings };

type Tab = { id: string; es: string; en: string };

export function WorkshopTabs({ tabs, selected, lang, pending }: { tabs: Tab[]; selected: string; lang: string; pending: number }) {
  const activeLink = useRef<HTMLAnchorElement>(null);
  const es = lang === "es";

  useEffect(() => {
    const link = activeLink.current;
    const strip = link?.parentElement;
    if (link && strip && strip.scrollWidth > strip.clientWidth) {
      strip.scrollLeft += link.getBoundingClientRect().left - strip.getBoundingClientRect().left
        - (strip.clientWidth - link.offsetWidth) / 2;
    }
  }, [selected, lang]);

  return (
    <nav aria-label={es ? "Secciones del taller" : "Workshop sections"} className="mb-5 flex max-w-full items-end gap-1 overflow-x-auto border-b border-slate-200 lg:mb-6">
      {tabs.map((tab) => {
        const active = selected === tab.id;
        const Icon = icons[tab.id];
        return (
          <Link
            key={tab.id}
            ref={active ? activeLink : undefined}
            href={`/portal/workshop?tab=${tab.id}`}
            aria-current={active ? "page" : undefined}
            className={`inline-flex items-center gap-2 shrink-0 whitespace-nowrap border-b-4 px-3 py-2 text-sm transition-colors focus-visible:outline-offset-[-2px] xl:px-4 ${active
              ? "border-[#ef1646] font-semibold text-slate-950"
              : "border-transparent font-medium text-slate-800 hover:text-slate-950"}`}
          >
            {Icon && <Icon aria-hidden size={23} strokeWidth={1.5}  />}
            {es ? tab.es : tab.en}
            {tab.id === "quotes" && pending > 0 && <span className="ml-1 rounded-full bg-[#B4232D] px-1.5 py-0.5 text-[10px] text-[#FFFFFF]">{pending}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
