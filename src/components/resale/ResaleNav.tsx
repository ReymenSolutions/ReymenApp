import Link from "next/link";
import { BookOpen, CircleDollarSign, House, LayoutGrid, Plus, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Lang } from "@/lib/resale/labels";

const ITEMS = [
  { v: "inicio", Icon: House, es: "Inicio", en: "Home" },
  { v: "productos", Icon: LayoutGrid, es: "Productos", en: "Products" },
  { v: "agregar", Icon: Plus, es: "Agregar", en: "Add" },
  { v: "mensajes", Icon: Users, es: "Interesados", en: "Leads" },
  { v: "ventas", Icon: CircleDollarSign, es: "Ventas", en: "Sales" },
  { v: "ayuda", Icon: BookOpen, es: "Cómo usar", en: "How to" },
] as const;

/** Barra inferior fija en celular (prototipo); en escritorio queda como fila de pestañas al final. */
export function ResaleNav({ current, lang }: { current: string; lang: Lang }) {
  return (
    <nav className="fixed inset-x-0 bottom-[var(--test-banner-height,0px)] z-30 border-t border-slate-200 bg-white px-1 pb-[max(12px,env(safe-area-inset-bottom))] pt-2 md:static md:mt-6 md:rounded-2xl md:border">
      <div className="mx-auto grid max-w-md grid-cols-6 gap-0.5">
        {ITEMS.map(({ v, Icon, es, en }) => (
          <Link
            key={v}
            href={`/portal/reventa?v=${v}`}
            aria-current={current === v ? "page" : undefined}
            className={cn(
              "flex flex-col items-center gap-0.5 rounded-2xl px-0.5 py-1.5 text-[10.5px] font-extrabold leading-tight",
              v === "agregar" ? "-mt-5 bg-blue-600 pt-3 text-white shadow-[0_10px_22px_rgba(11,92,255,.3)] md:mt-0" : current === v ? "bg-blue-50 text-blue-600" : "text-slate-500",
            )}
          >
            <Icon className="h-5 w-5" aria-hidden strokeWidth={2.4} />
            {lang === "es" ? es : en}
          </Link>
        ))}
      </div>
    </nav>
  );
}
