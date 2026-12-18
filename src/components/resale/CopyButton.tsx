"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { tr, type Lang } from "@/lib/resale/labels";

/** Botón «Copiar» que confirma a la vista: cambia a «Copiado ✓» unos segundos (ronda 5), además del aviso. */
export function CopyButton({ text, label, lang, className, disabled, getText }: { text: string; label: string; lang: Lang; className: string; disabled?: boolean; getText?: () => Promise<string> }) {
  const t = tr(lang);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(className, copied && "!bg-emerald-600 !text-white")}
      onClick={async () => {
        try { const currentText = getText ? await getText() : text; await navigator.clipboard.writeText(currentText); setCopied(true); toast.success(t("Copiado: pégalo donde lo necesites", "Copied: paste it where you need it")); }
        catch (error) { toast.error(error instanceof Error ? error.message : t("No se pudo copiar", "Could not copy")); }
      }}
      aria-live="polite"
    >
      {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
      {copied ? t("Copiado ✓", "Copied ✓") : label}
    </button>
  );
}
