"use client";

import { useEffect, useRef, useState } from "react";
import { fmtMoney, STATUS_LABEL, tr, type Lang } from "@/lib/resale/labels";
import type { ResaleRevision } from "@/lib/resale/revisions";
import { btnPrimary, btnSoft } from "./ui";
import { useResaleReview } from "./UnsavedChanges";
import { useFreshRefresh } from "./useFreshRefresh";

const INQUIRY_LABEL: Record<string, { es: string; en: string }> = {
  INTERESADO: { es: "Interesada", en: "Interested" },
  OFERTO: { es: "Hizo una oferta", en: "Made an offer" },
  APARTADO: { es: "Apartado", en: "On hold" },
  VENDIDO: { es: "Compró", en: "Bought" },
  NO_COMPRO: { es: "No compró", en: "Didn't buy" },
};

export function useResaleConflict(onReview?: () => void) {
  const refresh = useFreshRefresh();
  const { review } = useResaleReview();
  const [notice, setNotice] = useState<{ current: ResaleRevision; keep?: (current: ResaleRevision) => void } | null>(null);
  return {
    notice,
    clear: () => setNotice(null),
    show: (current: ResaleRevision, keep?: (current: ResaleRevision) => void) => setNotice({ current, keep }),
    review: () => {
      setNotice(null);
      onReview?.();
      void review(refresh);
    },
  };
}

export function ResaleConflictNotice({ lang, notice, review, busy }: { lang: Lang; notice: ReturnType<typeof useResaleConflict>["notice"]; review: () => void; busy?: boolean }) {
  const t = tr(lang);
  const [confirmedVersion, setConfirmedVersion] = useState<ResaleRevision | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const current = notice?.current;
  useEffect(() => {
    if (current) ref.current?.focus();
  }, [current]);
  if (!notice || !current) return null;
  const confirming = confirmedVersion === current;
  const money = (value: string | null) => value === null ? t("Sin definir", "Unset") : fmtMoney(value, lang);
  return (
    <div ref={ref} role="alert" tabIndex={-1} className="my-3 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-left text-sm text-amber-950 scroll-mt-24" data-testid="resale-conflict">
      <p className="font-black">{t("Esto cambió en otro lado. Revisa el texto nuevo antes de guardar", "This changed somewhere else. Review the new details before saving")}</p>
      <p className="font-bold">{t("Lo que está guardado ahora", "Currently saved")}</p>
      {current.kind === "product" ? (
        <div className="space-y-1">
          <p className="break-words font-semibold">{current.title}</p>
          {current.deleted ? <p>{t("Producto borrado", "Item deleted")}</p> : <>
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{current.description || t("Sin descripción", "No description")}</p>
            <p>{STATUS_LABEL[current.status]?.[lang] ?? current.status} · {t("Piezas", "Items")} {current.quantity} · {t("Apartadas", "Held")} {current.reserved}</p>
            <p>{t("Precio", "Price")} {money(current.list)} · {t("Piso", "Floor")} {money(current.floor)}</p>
            <p>{t("Costo", "Cost")} {money(current.cost)} · {t("Gastos", "Extras")} {money(current.extraCosts)} · {t("Ganancia mínima", "Minimum profit")} {money(current.minProfit)}</p>
          </>}
        </div>
      ) : current.kind === "inquiry" ? (
        <div className="space-y-1">
          <p>{current.name || t("Sin nombre", "No name")} · {INQUIRY_LABEL[current.status]?.[lang] ?? current.status}</p>
          {current.offer && <p>{t("Última oferta", "Last offer")} {money(current.offer)}{current.agreedPrice && <> · {t("Acordado", "Agreed")} {money(current.agreedPrice)}</>}</p>}
        </div>
      ) : (
        <p>{current.folio} · {money(current.total)} · {current.status === "CANCELADA" ? t("Deshecha", "Undone") : current.paymentStatus === "PAGADO" ? t("Pagada", "Paid") : t("Pendiente de pago", "Payment pending")}</p>
      )}
      {confirming && <p>{t("Confirma que quieres guardar tu edición sobre la versión que acabas de revisar.", "Confirm that you want to save your edits over the version you just reviewed.")}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" className={btnSoft} onClick={review} disabled={busy}>{t("Ver nuevo", "View new version")}</button>
        {notice.keep && (confirming
          ? <button type="button" className={btnPrimary} disabled={busy} onClick={() => notice.keep?.(current)}>{t("Confirmar guardar mi versión", "Confirm saving my version")}</button>
          : <button type="button" className={btnSoft} disabled={busy} onClick={() => setConfirmedVersion(current)}>{t("Mantener mío", "Keep mine")}</button>)}
      </div>
    </div>
  );
}
