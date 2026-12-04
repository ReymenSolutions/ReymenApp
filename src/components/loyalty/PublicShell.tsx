import type { CSSProperties } from "react";
import css from "./PremiumLoyaltyCard.module.css";
import { cardStyle } from "@/lib/loyalty/card-style";
import { CARD_ICON_COMPONENTS } from "./LoyaltyCardFace";

type CardTheme = { cardTemplate?: string | null; cardColor?: string | null; cardAccent?: string | null; cardIcon?: string | null };

/**
 * Marco mobile-first de las páginas públicas de Lealtad (inscripción y
 * tarjeta). Usa el diseño de la tarjeta del programa: el fondo toma su color
 * y el ícono de la cabecera es el del programa.
 */
export function PublicShell({ businessName, logoUrl, theme, unified = false, wolfBlack = false, children }: { businessName: string; logoUrl: string | null; theme?: CardTheme; unified?: boolean; wolfBlack?: boolean; children: React.ReactNode }) {
  const s = cardStyle(theme ?? {});
  const premium = theme?.cardTemplate === "premium";
  const joined = premium && unified && !wolfBlack;
  const variables = { "--card-base": s.base, "--card-ink": s.text, "--card-muted": s.muted, "--card-accent": s.accent, "--reward-ink": s.dark ? "#6EE7B7" : "#14532D", "--carbon-veil": s.dark ? "transparent" : "rgba(255,255,255,.75)" } as CSSProperties;
  const Icon = CARD_ICON_COMPONENTS[s.icon];
  const base = theme?.cardColor && /^#[0-9a-fA-F]{6}$/.test(theme.cardColor) ? theme.cardColor : "#0B1E4F";
  // Fondo siempre oscuro arriba (para que el nombre en blanco se lea), con el tono de la tarjeta.
  const top = s.dark ? base : `color-mix(in srgb, ${base} 35%, #0B1220)`;
  return (
    <div className="min-h-screen px-4 py-6 sm:py-10" style={{ background: premium ? `radial-gradient(ellipse at top, ${top}, #080b10)` : `linear-gradient(to bottom, ${top} 0%, color-mix(in srgb, ${top} 70%, #0B1220) 45%, #f1f5f9 100%)` }}>
      <div className="mx-auto w-full max-w-md">
        {!premium && <div className="mb-4 flex items-center justify-center gap-2 text-white">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" className="h-9 w-9 rounded-lg object-contain" />
          ) : (
            <span className="flex h-9 w-9 items-center justify-center rounded-lg" style={{ background: s.accent, color: s.onAccent }}>
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <span className="text-lg font-bold tracking-tight">{businessName}</span>
        </div>}
        <main style={joined || wolfBlack ? variables : undefined} className={wolfBlack ? css.wolfBlack : joined ? css.unified : premium ? "space-y-4" : "overflow-hidden rounded-3xl bg-white shadow-xl"}>{children}</main>
      </div>
    </div>
  );
}

export function PublicMessage({ text }: { text: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
      <p className="max-w-sm rounded-2xl bg-white p-6 text-center text-slate-600 shadow">{text}</p>
    </div>
  );
}
