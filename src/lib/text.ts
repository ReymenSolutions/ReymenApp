// Pure module — importable from client and server contexts

/**
 * Espacios «raros» que algunos teclados, dictados, autocompletados o herramientas de llenado meten en lugar del
 * espacio normal: sin separación (U+00A0, U+202F), de ancho cero (U+200B–U+200D, U+2060, U+FEFF) y los tipográficos
 * (U+2000–U+200A, U+205F, U+3000, U+1680). Los de ancho cero se ven como si no hubiera espacio («AnaMaría») y `\s`
 * de JavaScript no los reconoce todos, así que se convierten aquí a un espacio normal (ronda 11).
 */
const ODD_SPACES = /[\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF]/g;

/**
 * Texto libre de una línea (nombres, títulos): espacios raros → espacio normal, espacios repetidos → uno y sin
 * espacios en los extremos. Nunca quita los espacios entre palabras. Úsala solo al guardar, nunca en cada tecla.
 */
export function normalizeLine(s: string | null | undefined): string {
  if (!s) return "";
  return s.replace(ODD_SPACES, " ").replace(/\s+/g, " ").trim();
}

/**
 * Texto libre de varias líneas (descripciones): igual que `normalizeLine`, pero conserva los saltos de línea
 * (como mucho una línea en blanco seguida).
 */
export function normalizeMultiline(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .replace(/\r\n?/g, "\n")
    .replace(ODD_SPACES, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
