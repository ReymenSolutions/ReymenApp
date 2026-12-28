"use client";

import { CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtMoney, tr, type Lang } from "@/lib/resale/labels";
import { validCheckedOn, validExplanation, validSource } from "@/lib/resale/evidence";
import { input } from "./ui";

export type ScarcityValue = { reason: "AGOTADO_EN_TIENDA" | "EDICION_LIMITADA" | "VARIANTE_DIFICIL" | "OTRO" | ""; source: string; checkedOn: string; explanation: string };

const REASONS: { id: Exclude<ScarcityValue["reason"], "">; es: string; en: string }[] = [
  { id: "AGOTADO_EN_TIENDA", es: "Agotado en tienda", en: "Sold out in stores" },
  { id: "EDICION_LIMITADA", es: "Edición limitada o descontinuado", en: "Limited or discontinued" },
  { id: "VARIANTE_DIFICIL", es: "Color o talla difícil de conseguir", en: "Hard-to-find color or size" },
  { id: "OTRO", es: "Otro motivo", en: "Other reason" },
];

export function todayMonterrey(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Monterrey", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export const emptyScarcity = (): ScarcityValue => ({ reason: "", source: "", checkedOn: todayMonterrey(), explanation: "" });

/** Igual que en el servidor: motivo, fuente (3+ letras), fecha y una frase (15+ letras). */
export function scarcityComplete(v: ScarcityValue): boolean {
  return Boolean(v.reason) && validSource(v.source) && validCheckedOn(v.checkedOn) && validExplanation(v.explanation);
}

export function toScarcityPayload(v: ScarcityValue) {
  return v.reason ? { reason: v.reason, source: v.source, checkedOn: v.checkedOn, explanation: v.explanation } : null;
}

/** Evidencia obligatoria para publicar arriba del precio de nueva (queda en el historial y la auditoría). */
export function ScarcityForm({ lang, newPrice, value, onChange }: { lang: Lang; newPrice: string; value: ScarcityValue; onChange: (v: ScarcityValue) => void }) {
  const t = tr(lang);
  const set = (patch: Partial<ScarcityValue>) => onChange({ ...value, ...patch });
  return (
    <div className="mt-2 rounded-2xl border-2 border-red-200 bg-red-50 p-3">
      <p className="flex gap-1.5 font-black text-red-700"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />{t(`Estás vendiendo MÁS CARO que en tienda (${fmtMoney(newPrice, lang)}).`, `You're selling ABOVE the new price (${fmtMoney(newPrice, lang)}).`)}</p>
      <p className="mt-1 text-sm text-slate-700">{t("Casi nadie paga más que en tienda. Solo hazlo si de verdad ya no se consigue nuevo. Dinos por qué:", "Almost nobody pays more than in stores. Only do it if it truly can't be found new. Tell us why:")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {REASONS.map((r) => (
          <button key={r.id} type="button" onClick={() => set({ reason: r.id })} className={cn("rounded-full border px-3 py-1.5 text-sm font-bold", value.reason === r.id ? "border-red-600 bg-white text-red-700" : "border-slate-200 bg-white")}>{r[lang]}</button>
        ))}
      </div>
      <label className="mt-2 block text-sm font-bold">{t("¿Dónde lo comprobaste?", "Where did you check?")}
        <input className={`${input} mt-1 text-base`} placeholder={t("Ej. coach.com, Liverpool, Palacio", "e.g. coach.com, Liverpool")} value={value.source} onChange={(e) => set({ source: e.target.value })} maxLength={200} />
      </label>
      <label className="mt-2 block text-sm font-bold">{t("¿Qué día lo revisaste?", "What day did you check?")}
        <input type="date" className={`${input} mt-1 text-base`} value={value.checkedOn} max={todayMonterrey()} onChange={(e) => set({ checkedOn: e.target.value })} />
      </label>
      <label className="mt-2 block text-sm font-bold">{t("Explícalo en una frase", "Explain in one sentence")}
        <textarea className={`${input} mt-1 text-base`} rows={2} placeholder={t("Ej. Ya no está en la tienda oficial en este color y en Liverpool aparece agotada.", "e.g. No longer in the official store in this color.")} value={value.explanation} onChange={(e) => set({ explanation: e.target.value })} maxLength={500} />
      </label>
      {!scarcityComplete(value) && (
        <ul className="mt-1 space-y-0.5 text-xs font-bold text-red-700">
          {!value.reason && <li>{t("• Elige por qué vale más que en tienda.", "• Choose why it's worth more than new.")}</li>}
          {!validSource(value.source) && <li>{t("• Escribe la tienda o pega el enlace donde lo comprobaste.", "• Type the store or paste the link where you checked.")}</li>}
          {!validCheckedOn(value.checkedOn) && <li>{t("• La fecha debe ser de los últimos 30 días.", "• The date must be within the last 30 days.")}</li>}
          {!validExplanation(value.explanation) && <li>{t("• Explica con tus palabras (al menos 3 palabras distintas, sin repetir).", "• Explain in your own words (at least 3 different words, no repeats).")}</li>}
        </ul>
      )}
    </div>
  );
}
