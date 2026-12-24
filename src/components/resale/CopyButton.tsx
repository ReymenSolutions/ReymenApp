"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { tr, type Lang } from "@/lib/resale/labels";

function copyWithSelection(text: string) {
  const field = document.createElement("textarea");
  const focused = document.activeElement;
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none;font-size:16px";
  document.body.append(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    field.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}

/** Marketplace y respuestas comparten la copia, incluida la selección manual. */
export function CopyButton({ text, label, lang, className, disabled, getText }: { text: string; label: string; lang: Lang; className: string; disabled?: boolean; getText?: () => Promise<string | null> }) {
  const t = tr(lang);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState<{ source: string; value: string } | null>(null);
  const active = useRef<object | null>(null);
  useEffect(() => {
    active.current = disabled ? null : {};
    return () => { active.current = null; };
  }, [text, disabled]);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(id);
  }, [copied]);

  async function copy() {
    const request = active.current;
    if (!request) return;
    const clipboard = window.isSecureContext ? navigator.clipboard : undefined;
    let currentText: string | null = text;
    let success = false;
    if (getText) {
      const validated = getText().catch(() => {
        toast.error(t("No se pudo comprobar la respuesta. Vuelve a generarla.", "Couldn't check the reply. Generate it again."));
        return null;
      }).then((value) => active.current === request ? value : null);
      // Safari necesita iniciar write dentro del toque; los datos pueden llegar después de la validación.
      if (clipboard?.write && typeof ClipboardItem === "function") {
        try {
          const data = validated.then((value) => {
            if (value === null) throw new Error("copy_cancelled");
            return new Blob([value], { type: "text/plain" });
          });
          void data.catch(() => {});
          await clipboard.write([new ClipboardItem({ "text/plain": data })]);
          success = true;
        } catch { /* se intenta la selección */ }
      }
      currentText = await validated;
    }
    if (currentText === null || active.current !== request) return;
    if (!success && clipboard?.writeText) {
      try { await clipboard.writeText(currentText); success = true; }
      catch { /* se intenta la selección */ }
    }
    if (active.current !== request) return;
    success ||= copyWithSelection(currentText);
    if (success) {
      setManual(null);
      setCopied(true);
      toast.success(t("Copiado: pégalo donde lo necesites", "Copied: paste it where you need it"));
    } else {
      setManual({ source: text, value: currentText });
    }
  }

  return (
    <>
    <button
      type="button"
      disabled={disabled}
      className={cn(className, copied && "!bg-emerald-600 !text-white")}
      onClick={copy}
      aria-live="polite"
    >
      {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
      {copied ? t("Copiado ✓", "Copied ✓") : label}
    </button>
    {!disabled && manual?.source === text && (
      <div className="col-span-full mt-2 space-y-1 rounded-xl bg-slate-50 p-2 text-sm text-slate-900">
        <p role="status">{t("No se pudo copiar. Mantén presionado el texto para copiarlo", "Couldn't copy. Press and hold the text to copy it.")}</p>
        <p className="select-text whitespace-pre-wrap break-words" data-testid="manual-copy-text">{manual.value}</p>
      </div>
    )}
    </>
  );
}
