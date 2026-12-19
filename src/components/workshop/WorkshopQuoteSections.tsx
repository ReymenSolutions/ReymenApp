"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function WorkshopQuoteSections({ lang, view, pending }: { lang: string; view: "pending" | "mine"; pending: number }) {
  const router = useRouter();
  const es = lang === "es";
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === "visible" && !document.activeElement?.closest("form")) router.refresh(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [router]);
  return <nav aria-label={es ? "Apartados de cotizaciones" : "Quote sections"} className="mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
    <Link href="/portal/workshop?tab=quotes&view=pending" aria-current={view === "pending" ? "page" : undefined} className={`flex min-w-0 items-center justify-center gap-2 rounded-md border-b-2 px-3 py-1.5 text-center text-xs font-medium transition-colors sm:text-sm ${view === "pending" ? "border-[#C93B44] bg-white text-slate-900 shadow-sm" : "border-transparent text-slate-600 hover:text-slate-900"}`}>
      <span>{es ? "Por atender" : "To review"}</span>{pending > 0 && <span aria-label={es ? `${pending} por atender` : `${pending} pending`} className="min-w-6 rounded-full bg-[#B4232D] px-1.5 py-0.5 text-center text-xs text-white">{pending}</span>}
    </Link>
    <Link href="/portal/workshop?tab=quotes&view=mine" aria-current={view === "mine" ? "page" : undefined} className={`rounded-md border-b-2 px-3 py-1.5 text-center text-xs font-medium transition-colors sm:text-sm ${view === "mine" ? "border-[#C93B44] bg-white text-slate-900 shadow-sm" : "border-transparent text-slate-600 hover:text-slate-900"}`}>{es ? "Mis cotizaciones" : "My quotes"}</Link>
  </nav>;
}
