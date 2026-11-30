"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Tab = { id: string; es: string; en: string };

export function WorkshopTabs({ tabs, selected, lang, pending }: { tabs: Tab[]; selected: string; lang: string; pending: number }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const es = lang === "es";
  const primary = tabs.slice(0, 4);
  const more = tabs.slice(4);
  const activeMore = more.find((tab) => tab.id === selected);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => { if (!menuRef.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  const style = (active: boolean) => `shrink-0 whitespace-nowrap border-b-2 px-1 py-2 text-[13px] transition-colors sm:px-3 sm:text-sm xl:px-4 ${active ? "border-[#C93B44] font-bold text-slate-900 dark:text-white" : "border-transparent font-medium text-slate-600 hover:text-slate-900 dark:text-white"}`;
  return <nav aria-label={es ? "Secciones del taller" : "Workshop sections"} className="relative mb-5 flex w-full items-end justify-between gap-0 border-b border-slate-200 sm:justify-start sm:gap-1">
    {primary.map((tab) => <Link key={tab.id} href={`/portal/workshop?tab=${tab.id}`} aria-current={selected === tab.id ? "page" : undefined} className={style(selected === tab.id)}>{es ? tab.es : tab.en}{tab.id === "quotes" && pending > 0 && <span className="ml-1 rounded-full bg-[#B4232D] px-1.5 py-0.5 text-[10px] text-white">{pending}</span>}</Link>)}
    {more.length > 0 && <div ref={menuRef} className="relative"><button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)} className={`${style(!!activeMore)} flex items-center gap-0.5`}>{es ? "Más" : "More"}<ChevronDown className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} /></button>
      {open && <div role="menu" className="absolute right-0 top-full z-30 mt-1 min-w-48 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">{more.map((tab) => <Link key={tab.id} href={`/portal/workshop?tab=${tab.id}`} role="menuitem" aria-current={selected === tab.id ? "page" : undefined} onClick={() => setOpen(false)} className={`block rounded px-3 py-2 text-sm text-slate-700 transition-colors ${selected === tab.id ? "bg-slate-50 font-bold" : "hover:bg-slate-50"}`}>{es ? tab.es : tab.en}</Link>)}</div>}
    </div>}
  </nav>;
}
