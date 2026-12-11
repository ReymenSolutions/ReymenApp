import Link from "next/link";
import { ArrowLeft, ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, type Lang } from "@/lib/resale/labels";

/** Piezas visuales de Reventa: botones grandes, tarjetas y una decisión clara por pantalla (prototipo). */
export const card = "rounded-[22px] border border-slate-200 bg-white p-4 shadow-[0_6px_18px_rgba(16,35,63,.05)]";
export const btn = "inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-base font-extrabold transition active:scale-[.99] disabled:opacity-50";
export const btnPrimary = cn(btn, "bg-blue-600 text-white");
export const btnSecondary = cn(btn, "bg-blue-50 text-blue-800");
export const btnSoft = cn(btn, "border border-slate-200 bg-slate-100 text-slate-800");
export const btnSuccess = cn(btn, "bg-emerald-600 text-white");
export const btnDanger = cn(btn, "bg-red-50 text-red-700");
export const input = "w-full rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-lg text-slate-900 outline-none focus:border-blue-600";
export const bigInput = "w-full rounded-2xl border-2 border-slate-200 bg-white px-4 py-4 text-center text-3xl font-black text-slate-900 outline-none focus:border-blue-600";

const TONE: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-800",
  blue: "bg-blue-50 text-blue-800",
  slate: "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200",
  red: "bg-red-50 text-red-700",
};

export function Pill({ tone = "slate", children }: { tone?: keyof typeof TONE; children: React.ReactNode }) {
  return <span className={cn("inline-block rounded-full px-2.5 py-1 text-xs font-extrabold", TONE[tone])}>{children}</span>;
}

export function StatusPill({ status, lang }: { status: string; lang: Lang }) {
  const s = STATUS_LABEL[status] ?? STATUS_LABEL.BORRADOR;
  return <Pill tone={s.tone}>{s[lang]}</Pill>;
}

export function Thumb({ photoId, alt, size = 72 }: { photoId: string | null; alt: string; size?: number }) {
  return (
    <div className="flex shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-blue-100 to-amber-50 text-3xl" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- foto privada servida por la API con sesión */}
      {photoId ? <img src={`/api/resale/photos/${photoId}?size=thumb`} alt={alt} className="h-full w-full object-cover" loading="lazy" /> : <ShoppingBag className="h-1/2 w-1/2 text-blue-800/60" aria-hidden />}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-blue-800"><ArrowLeft className="h-4 w-4" aria-hidden /> {children}</Link>;
}
