// Módulo puro: etiquetas bilingües y formato de dinero de Reventa (cliente y servidor).
export type Lang = "es" | "en";
type L = { es: string; en: string };

export const CONDITION_LABEL: Record<string, L> = {
  NUEVO_CON_ETIQUETA: { es: "Nuevo con etiqueta", en: "New with tags" },
  NUEVO_SIN_ETIQUETA: { es: "Nuevo sin etiqueta", en: "New without tags" },
  USADO_EXCELENTE: { es: "Usado, excelente", en: "Used, excellent" },
  USADO_BUENO: { es: "Usado, bueno", en: "Used, good" },
  CON_DEFECTO: { es: "Con detalle", en: "With flaws" },
  DESCONOCIDO: { es: "Sin definir", en: "Not set" },
};

export const STATUS_LABEL: Record<string, L & { tone: "green" | "amber" | "blue" | "slate" | "red" }> = {
  BORRADOR: { es: "Falta confirmar", en: "Needs confirmation", tone: "slate" },
  PRECIO_PENDIENTE: { es: "Sin precio", en: "No price", tone: "amber" },
  DISPONIBLE: { es: "Disponible", en: "Available", tone: "green" },
  APARTADO: { es: "Apartado", en: "Reserved", tone: "blue" },
  AGOTADO: { es: "Vendido", en: "Sold out", tone: "slate" },
  PAUSADO: { es: "Pausado", en: "Paused", tone: "slate" },
  MERMA: { es: "Perdido / dañado", en: "Lost / damaged", tone: "red" },
};

export const CHANNEL_LABEL: Record<string, L> = {
  FACEBOOK_MARKETPLACE: { es: "Marketplace", en: "Marketplace" },
  FACEBOOK_PAGE: { es: "Página de Facebook", en: "Facebook Page" },
  INSTAGRAM: { es: "Instagram", en: "Instagram" },
  WHATSAPP: { es: "WhatsApp", en: "WhatsApp" },
  MERCADO_FISICO: { es: "Mercado físico", en: "In-person market" },
  WEB: { es: "Web", en: "Web" },
};

export const PAYMENT_LABEL: Record<string, L> = {
  EFECTIVO: { es: "Efectivo", en: "Cash" },
  TRANSFERENCIA: { es: "Transferencia", en: "Transfer" },
  TARJETA: { es: "Tarjeta", en: "Card" },
  OTRO: { es: "Otro", en: "Other" },
};

export const SOURCE_LABEL: Record<string, L> = {
  TIENDA_OFICIAL: { es: "Tienda oficial", en: "Official store" },
  RETAIL: { es: "Tienda departamental", en: "Retailer" },
  MARKETPLACE_VENDIDO: { es: "Vendido en Marketplace", en: "Sold on Marketplace" },
  MARKETPLACE_PUBLICADO: { es: "Publicado en Marketplace", en: "Listed on Marketplace" },
  PROVEEDOR: { es: "Proveedor", en: "Supplier" },
  USUARIO: { es: "Yo lo sé", en: "I know it" },
};

export const FLAG_LABEL: Record<string, L> = {
  SIN_COSTO: { es: "Falta el costo.", en: "Cost is missing." },
  SIN_GANANCIA_MINIMA: { es: "Falta la ganancia mínima: ponla en Ajustes (general) o en «Corregir datos» de este producto.", en: "Minimum profit missing: set it in Settings (general) or in this product's “Edit details”." },
  VARIANTE_NO_IDENTIFICADA: { es: "Confirma qué producto es (modelo y variante).", en: "Confirm the exact product and variant." },
  SIN_EVIDENCIA: { es: "No hay precios de referencia.", en: "No reference prices." },
  EVIDENCIA_VENCIDA: { es: "Algún precio de referencia ya es viejo.", en: "Some reference prices are outdated." },
  EVIDENCIA_NO_EQUIVALENTE: { es: "Alguna fuente no es el mismo producto o estado; no se usó.", en: "Some sources aren't equivalent and were ignored." },
  FUENTES_DISPARES: { es: "Las fuentes dan precios muy distintos.", en: "Sources disagree a lot." },
  ESTADO_REQUIERE_REVISION: { es: "Con este estado el precio lo decides tú.", en: "With this condition, you set the price." },
  MARGEN_INSUFICIENTE: { es: "Para ganar lo mínimo que pediste hay que publicarlo un poco más caro de lo que suele venderse usado. Puede tardar más en venderse.", en: "To make your minimum you need to list a bit above the usual resale price. It may take longer to sell." },
  SIN_MARGEN_POSIBLE: { es: "Con lo que te costó, para ganar lo mínimo que pediste tendrías que venderlo más caro que en tienda. Pon tu precio o baja tu ganancia mínima.", en: "Given your cost, making your minimum would mean selling above the new price. Set your price or lower your minimum." },
  PRECIO_SOSPECHOSO: { es: "El precio en tienda es mucho menor a lo que te costó. ¿Lo escribiste bien? (ej. 3,450 y no 34.50)", en: "The new price is far below your cost. Did you type it right? (e.g. 3,450, not 34.50)" },
  MARGEN_DELGADO: { es: "Margen delgado: lo compraste cerca del precio en tienda.", en: "Thin margin: you bought it close to the new price." },
};

/**
 * Ganancia o pérdida en palabras: nunca «Ganaste $-750». `done` = venta hecha («Ganaste/Perdiste»);
 * si no, se usa el sustantivo («Ganancia/Pérdida»), p. ej. en ventas canceladas o totales del día.
 */
export function profitText(v: string | number, lang: Lang = "es", done = true): { text: string; negative: boolean } {
  const n = typeof v === "number" ? v : Number(v);
  const negative = Number.isFinite(n) && n < 0;
  const amount = fmtMoney(Math.abs(n), lang);
  if (lang === "es") return { negative, text: `${done ? (negative ? "Perdiste" : "Ganaste") : negative ? "Pérdida" : "Ganancia"} ${amount}` };
  return { negative, text: `${done ? (negative ? "You lost" : "You made") : negative ? "Loss" : "Profit"} ${amount}` };
}

export function fmtMoney(v: string | number | null | undefined, lang: Lang = "es") {
  if (v === null || v === undefined || v === "") return "—";
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return "—";
  // Ronda 13: con centavos siempre dos decimales ($950.50, nunca $950.5); sin centavos, sin decimales.
  const cents = Math.round(n * 100) % 100 !== 0;
  return `$${n.toLocaleString(lang === "es" ? "es-MX" : "en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** Toda fecha que ve la usuaria va en hora de Monterrey, con día, mes y hora completos. */
export const RESALE_TZ = "America/Monterrey";
export function fmtDateTime(v: string | Date, lang: Lang = "es") {
  return new Intl.DateTimeFormat(lang === "es" ? "es-MX" : "en-US", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: RESALE_TZ }).format(new Date(v));
}
export function fmtDate(v: string | Date, lang: Lang = "es") {
  return new Intl.DateTimeFormat(lang === "es" ? "es-MX" : "en-US", { day: "numeric", month: "short", year: "numeric", timeZone: RESALE_TZ }).format(new Date(v));
}

/** Cierra una oración con punto sin duplicarlo: las horas en español ya terminan en «a.m.» / «p.m.». */
export const endSentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** Quita palabras repetidas seguidas («café café» → «café»), sin importar mayúsculas. */
export const collapseRepeatedWords = (s: string) => s.replace(/(^|\s)([^\s.,;:!?]+)(?:\s+\2)+(?=[\s.,;:!?]|$)/giu, "$1$2");

export const tr = (lang: Lang) => (es: string, en: string) => (lang === "es" ? es : en);

export function newIdempotencyKey(prefix: string) {
  const rnd = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}_${rnd}`.slice(0, 80);
}
