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

  return (
    <ProductReviewContext.Provider value={{ id, adopt: setPending }}>
      {reviewedVersion === version && (
        <p role="status" className="sticky top-16 z-10 rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-900 shadow-sm" data-testid="resale-reviewed">
          {t("Ya estás viendo lo nuevo", "You’re viewing the latest version")}
        </p>
      )}
      {children}
    </ProductReviewContext.Provider>
  );
}
