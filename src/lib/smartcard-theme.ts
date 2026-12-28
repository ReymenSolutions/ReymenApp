/**
 * Contraste WCAG entre dos colores — portado de reymen-smartcard
 * (packages/lib/src/contrast.ts) para el editor de "tema básico" del
 * perfil digital self-service (primary_color/accent_color sobre
 * profiles.theme_overrides). Misma fórmula, misma razón para no usar un
 * atajo más simple (una comparación ingenua de brillo da falsos
 * positivos/negativos en varios pares de colores reales): luminancia
 * relativa y razón de contraste tal como las define WCAG 2.x
 * (https://www.w3.org/TR/WCAG21/#dfn-relative-luminance).
 *
 * No se importa el paquete original porque reymen-smartcard es un
 * monorepo aparte (no publicado) — mismo criterio ya usado por
 * smartcard-company.ts para el resto de esta integración (portar la
 * lógica, no importarla).
 */

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function hexToRgb(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return null;
  const int = parseInt(match[1], 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
}

function channelLuminance(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/**
 * Razón de contraste entre dos colores `#RRGGBB`, de 1 (idénticos) a 21
 * (negro sobre blanco). `null` si algún color no es un hex válido.
 */
export function contrastRatio(hexA: string, hexB: string): number | null {
  const rgbA = hexToRgb(hexA);
  const rgbB = hexToRgb(hexB);
  if (!rgbA || !rgbB) return null;

  const lumA = relativeLuminance(rgbA);
  const lumB = relativeLuminance(rgbB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Umbral AA de WCAG: 4.5:1 para texto normal, 3:1 para texto grande/íconos.
 * Un color inválido no reprueba aquí — el formulario ya rechaza eso aparte
 * (HEX_COLOR), este chequeo es solo la advertencia de legibilidad.
 */
export function passesWcagAA(hexA: string, hexB: string, largeOrIcon = false): boolean {
  const ratio = contrastRatio(hexA, hexB);
  if (ratio === null) return true;
  return ratio >= (largeOrIcon ? 3 : 4.5);
}

/**
 * Whitelist de tokens de `themes.config` — portado de reymen-smartcard's
 * packages/lib/src/theme-tokens.ts (Fase 10/11 allá). Usado por el editor
 * completo de temas en /admin/smartcard/settings (a diferencia del "tema
 * básico" de arriba, acotado a 2 colores — esto es el catálogo real que
 * theme_id referencia). Son exactamente los mismos 4 themes sembrados en
 * seed_themes.sql — nada inventado aquí tampoco.
 */
export const LAYOUT_OPTIONS = [
  { value: "minimal", label: "Minimal" },
  { value: "corporate", label: "Corporate" },
  { value: "real_estate", label: "Real Estate" },
  // Plantilla personalizada de Taller Wolf (dic 2026); ver smartcard-public/apps/public/components/WolfProfileView.tsx.
  { value: "wolf", label: "Taller Wolf" },
] as const;

export const BORDER_RADIUS_OPTIONS = [
  { value: "sm", label: "Chico" },
  { value: "md", label: "Mediano" },
  { value: "lg", label: "Grande" },
] as const;

export const FONT_OPTIONS = [{ value: "inter", label: "Inter" }] as const;

export interface ThemeConfigFields {
  layout: string;
  primaryColor: string;
  accentColor: string;
  font: string;
  borderRadius: string;
  darkBackground: boolean;
}

/** Usado para precargar el formulario de edición de un theme — mismos
 * defaults que el lado de reymen-smartcard cuando un campo falta. */
export function parseThemeConfig(config: unknown): ThemeConfigFields {
  const c = (config ?? {}) as Record<string, unknown>;
  return {
    layout: typeof c.layout === "string" ? c.layout : "minimal",
    primaryColor: typeof c.primary_color === "string" ? c.primary_color : "#111111",
    accentColor: typeof c.accent_color === "string" ? c.accent_color : "#4F46E5",
    font: typeof c.font === "string" ? c.font : "inter",
    borderRadius: typeof c.border_radius === "string" ? c.border_radius : "md",
    darkBackground: c.background === "dark",
  };
}

/**
 * Layouts de plantillas hechas para un solo cliente (Taller Wolf). El portal no las ofrece a las
 * demás empresas: solo aparecen si ya son el tema del perfil; las asigna el equipo de Reymen desde
 * Admin → SmartCard → Perfiles en ReymenApp.
 */
export const CUSTOM_TEMPLATE_LAYOUTS: readonly string[] = ["wolf"];

export function isCustomTemplateConfig(config: unknown): boolean {
  return CUSTOM_TEMPLATE_LAYOUTS.includes(parseThemeConfig(config).layout);
}

/** Reconstruye el objeto `config` entero a partir de campos controlados —
 * mismo criterio que buildThemeConfig del lado de reymen-smartcard: nunca
 * acepta JSON libre, valida cada valor contra su whitelist antes de armar
 * el objeto. `null` si algo no es válido. */
export function buildThemeConfig(fields: ThemeConfigFields): Record<string, unknown> | null {
  if (!LAYOUT_OPTIONS.some((o) => o.value === fields.layout)) return null;
  if (!FONT_OPTIONS.some((o) => o.value === fields.font)) return null;
  if (!BORDER_RADIUS_OPTIONS.some((o) => o.value === fields.borderRadius)) return null;
  if (!HEX_COLOR.test(fields.primaryColor) || !HEX_COLOR.test(fields.accentColor)) return null;

  const config: Record<string, unknown> = {
    layout: fields.layout,
    primary_color: fields.primaryColor,
    accent_color: fields.accentColor,
    font: fields.font,
    border_radius: fields.borderRadius,
  };
  if (fields.darkBackground) config.background = "dark";
  return config;
}

export interface CardTokens {
  primary: string;
  accent: string;
  dark: boolean;
  /** Fondo propio de la tarjeta; null = el claro/oscuro del diseño. */
  background: string | null;
  /** Variante base del tema (minimal, corporate, real_estate): decide el fondo plano por defecto. */
  layout?: string;
}

/**
 * Colores con los que se ve de verdad la tarjeta pública: la configuración del tema del perfil
 * (ej. «Real Estate») y, encima, los colores propios del perfil si son válidos — mismo orden de
 * prioridad que mergeThemeConfig de la tarjeta (los ajustes del perfil ganan campo por campo).
 */
export function resolveCardTokens(
  themeConfig: unknown,
  primaryOverride?: string | null,
  accentOverride?: string | null,
  backgroundOverride?: string | null
): CardTokens {
  const base = parseThemeConfig(themeConfig);
  const custom = backgroundOverride && HEX_COLOR.test(backgroundOverride) ? backgroundOverride : null;
  return {
    primary: primaryOverride && HEX_COLOR.test(primaryOverride) ? primaryOverride : base.primaryColor,
    accent: accentOverride && HEX_COLOR.test(accentOverride) ? accentOverride : base.accentColor,
    // Con fondo propio, claro/oscuro se decide por contraste (igual que la tarjeta pública).
    dark: custom ? (contrastRatio(custom, "#FFFFFF") ?? 0) > (contrastRatio(custom, "#000000") ?? 0) : base.darkBackground,
    background: custom,
    layout: base.layout,
  };
}

const VARIANT_BG: Record<string, { bg: string; accent: string }> = {
  minimal: { bg: "#F5F2ED", accent: "#6C5CE7" },
  corporate: { bg: "#DBEAFE", accent: "#2563EB" },
  real_estate: { bg: "#F5E6D3", accent: "#B45309" },
};

/**
 * Paleta del diseño premium de la tarjeta (dic 2026) — misma regla que ProfileView.tsx de
 * smartcard-public: fondo plano por variante, un solo acento y neutros para todo lo demás.
 */
export function cardPalette(tokens: CardTokens) {
  const { accent, dark } = tokens;
  const variant = VARIANT_BG[tokens.layout ?? "minimal"] ?? VARIANT_BG.minimal;
  const layout = tokens.layout ?? "minimal";
  const pageBg =
    tokens.background ??
    (dark ? "#1A1A1A" : layout === "minimal" || accent.toUpperCase() === variant.accent ? variant.bg : `color-mix(in srgb, ${accent} 14%, #FFFFFF)`);
  const onAccent = (contrastRatio(accent, "#FFFFFF") ?? 0) >= (contrastRatio(accent, "#111111") ?? 0) ? "#FFFFFF" : "#111111";
  const accentText =
    tokens.background || (contrastRatio(accent, dark ? "#1A1A1A" : variant.bg) ?? 0) >= 4.5
      ? accent
      : `color-mix(in srgb, ${accent} 82%, ${dark ? "#FFFFFF" : "#000000"})`;
  return {
    pageBg,
    textPrimary: dark ? "#FFFFFF" : "#111111",
    textMuted: dark ? "#9CA3AF" : "#5B6270",
    textLabel: dark ? "#D1D5DB" : "#374151",
    hairline: dark ? "rgba(255,255,255,0.10)" : "rgba(17,17,17,0.08)",
    surface: dark ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.55)",
    chevron: dark ? "#6B7280" : "#C4C7CC",
    shadow: dark ? "0 1px 2px rgba(0,0,0,0.4)" : "0 1px 2px rgba(17,17,17,0.04)",
    onAccent,
    accentText,
  };
}
