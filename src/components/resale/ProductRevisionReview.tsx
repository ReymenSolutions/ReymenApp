"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { tr, type Lang } from "@/lib/resale/labels";

type Review = { version: number; apply: (renderedVersion: number) => void };
const ProductReviewContext = createContext<{ id: string; adopt: (review: Review) => void } | null>(null);

export function useProductRevisionReview() {
  return useContext(ProductReviewContext);
}

export function ProductRevisionReview({ id, version, lang, children }: { id: string; version: number; lang: Lang; children: ReactNode }) {
  const [pending, setPending] = useState<Review | null>(null);
  const [reviewedVersion, setReviewedVersion] = useState<number | null>(null);
  const t = tr(lang);

  useEffect(() => {
    if (!pending || version < pending.version) return;
    pending.apply(version);
    setPending(null);
    setReviewedVersion(version);
  }, [pending, version]);

  useEffect(() => {
    if (reviewedVersion === null) return;
    const timer = window.setTimeout(() => setReviewedVersion(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [reviewedVersion]);

  return (
    <ProductReviewContext.Provider value={{ id, adopt: setPending }}>
      {reviewedVersion === version && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 text-sm font-bold text-emerald-900" data-testid="resale-reviewed">
          <p role="status">{t("Ya estás viendo lo nuevo", "You’re viewing the latest version")}</p>
          <button type="button" aria-label={t("Cerrar aviso", "Dismiss notice")} className="min-h-[44px] min-w-[44px] rounded-lg text-lg" onClick={() => setReviewedVersion(null)}>×</button>
        </div>
      )}
      {children}
    </ProductReviewContext.Provider>
  );
}
