"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { reviewResaleProduct } from "@/actions/resale";
import { getErrorMessage } from "@/lib/user-error";
import { fmtMoney, STATUS_LABEL, tr, type Lang } from "@/lib/resale/labels";
import type { ResaleRevision } from "@/lib/resale/revisions";
import { btnPrimary, btnSoft } from "./ui";
import { useProductRevisionReview } from "./ProductRevisionReview";
import { useResaleReview } from "./UnsavedChanges";
import { useFreshRefresh } from "./useFreshRefresh";

const INQUIRY_LABEL: Record<string, { es: string; en: string }> = {
  INTERESADO: { es: "Interesada", en: "Interested" },
  OFERTO: { es: "Hizo una oferta", en: "Made an offer" },
  APARTADO: { es: "Apartado", en: "On hold" },
  VENDIDO: { es: "Compró", en: "Bought" },
  NO_COMPRO: { es: "No compró", en: "Didn't buy" },
};

export function useResaleConflict(onReview?: (current: ResaleRevision, renderedVersion: number) => void) {
  const refresh = useFreshRefresh();
  const productReview = useProductRevisionReview();
  const { reviewing, review } = useResaleReview();
  const [notice, setNotice] = useState<{ current: ResaleRevision; keep?: (current: ResaleRevision) => void; explanation?: string } | null>(null);
  return {
    notice,
    reviewing,
    clear: () => setNotice(null),
    show: (current: ResaleRevision, keep?: (current: ResaleRevision) => void, explanation?: string) => setNotice({ current, keep, explanation }),
    review: async () => {
      if (!notice || reviewing) return;
      const apply = (current: ResaleRevision, renderedVersion = current.version) => {
        onReview?.(current, renderedVersion);
        setNotice(null);
      };
      const { current } = notice;
      try {
        await review(async () => {
          if (current.kind !== "product" || productReview?.id !== current.id) {
            apply(current);
            await refresh();
            return;
          }
          const latest = await reviewResaleProduct(current.id);
          if (latest.deleted) {
            apply(latest);
            return;
          }
          await new Promise<void>((resolve) => productReview.adopt({
            version: latest.version,
            apply: (renderedVersion) => {
              apply(latest, renderedVersion);
              resolve();
            },
          }));
        });
      } catch (error) {
        toast.error(getErrorMessage(error, "No se pudieron cargar los cambios. Vuelve a intentar."));
      }
    },
  };
}

type ConflictField = "price" | "product" | "description" | "stock" | "offer" | "hold" | "sale";

export function ResaleConflictNotice({ lang, notice, review, busy, field }: { lang: Lang; notice: ReturnType<typeof useResaleConflict>["notice"]; review: () => void; busy?: boolean; field?: ConflictField }) {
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
  const subject = field ?? (current.kind === "inquiry" ? "offer" : current.kind === "sale" ? "sale" : "product");
  const reviewText: Record<ConflictField, string> = {
    price: t("Revisa el precio nuevo y el mínimo que aceptas.", "Review the new price and the lowest price you accept."),
    product: t("Revisa los datos actuales del producto.", "Review the current product details."),
    description: t("Revisa la descripción nueva.", "Review the new description."),
    stock: t("Revisa cuántas piezas hay ahora.", "Review the current stock."),
    offer: t("Revisa la oferta guardada y el estado de la persona.", "Review the saved offer and the buyer’s status."),
    hold: t("Revisa el estado y las piezas antes de apartar.", "Review the status and stock before placing the hold."),
    sale: t("Revisa los datos actuales antes de continuar con la venta.", "Review the current details before continuing with the sale."),
  };
  return (
    <div ref={ref} role="alert" tabIndex={-1} className="my-3 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-left text-sm text-amber-950 scroll-mt-24" data-testid="resale-conflict">
      <p className="font-black">{t("Esto cambió en otro lado.", "This changed somewhere else.")} {reviewText[subject]}</p>
      <p className="font-bold">{t("Lo que está guardado ahora", "Currently saved")}</p>
      {current.kind === "product" ? (
        <div className="space-y-1">
          <p className="break-words font-semibold">{current.title}</p>
          {current.deleted ? <p>{t("Producto borrado", "Item deleted")}</p> : <>
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{current.description || t("Sin descripción", "No description")}</p>
            <p>{STATUS_LABEL[current.status]?.[lang] ?? current.status} · {t("Piezas", "Items")} {current.quantity} · {t("Apartadas", "Held")} {current.reserved}</p>
            <p>{t("Precio", "Price")} {money(current.list)} · {t("Mínimo que aceptas", "Lowest you accept")} {money(current.floor)}</p>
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
      {notice.explanation && <p>{notice.explanation}</p>}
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
