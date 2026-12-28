import { Prisma } from "@prisma/client";
import type { BlockReason } from "./validator-labels";

export type { BlockReason };

/**
 * Validador de mensajes para clientes (spec §8.3). Todo texto que salga hacia un cliente (respuesta sugerida
 * en Fase 1, mensaje del agente en Fase 2) pasa por aquí. Si falla, el mensaje NO se ofrece para copiar/enviar
 * y se escala a la usuaria.
 *
 * Reglas:
 * - Solo puede mencionar montos permitidos: publicado aprobado, escalones aprobados y la oferta del cliente
 *   cuando es ≥ piso. Cualquier otro monto se bloquea (incluye costo y piso).
 * - Nunca menciona costo, piso, ganancia ni márgenes.
 * - No ofrece productos apartados, agotados, pausados o sin precio aprobado.
 * - No promete autenticidad, envío, entrega, apartados sin vencimiento ni pagos confirmados; nunca pide códigos.
 */
export type ValidationContext = {
  productStatus: string;
  available: number;
  approved: { listPrice: Prisma.Decimal.Value; floorPrice: Prisma.Decimal.Value; steps: Prisma.Decimal.Value[] } | null;
  unitCost?: Prisma.Decimal.Value | null;
  customerOffer?: Prisma.Decimal.Value | null;
  /** Montos de una respuesta de plantilla confirmada por la vendedora o por un apartado guardado. */
  confirmedAmounts?: Prisma.Decimal.Value[];
  /** El mensaje confirma un apartado ya creado (con vencimiento); permite hablar de «apartado». */
  allowReservationTalk?: boolean;
  /**
   * Nombre, marca y color del producto tal como los capturó la usuaria. Los números que vienen en ese texto
   * (un modelo «Nolita 19», un año «2026») no son precios: se quitan antes de buscar montos.
   */
  productText?: (string | null | undefined)[];
};

function withoutProductText(body: string, parts: (string | null | undefined)[] | undefined) {
  let out = body;
  for (const p of parts ?? []) {
    const v = (p ?? "").trim();
    if (v.length < 2) continue;
    out = out.split(v).join(" ");
  }
  return out;
}


export type ValidationResult = { ok: boolean; reasons: BlockReason[]; amounts: number[]; disallowed: number[] };

const WORD_NUMBERS: Record<string, number> = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
};

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Extrae montos en pesos: «$2,999», «2999», «2,999 pesos», «2 mil 900», «2 mil», «dos mil», «2.9k», «$2,999.00».
 * Números de 1–2 dígitos sueltos no se toman como dinero (tallas, cantidades) salvo que traigan «$» o «pesos».
 */
export function extractAmounts(text: string): number[] {
  const t = strip(text);
  const out: number[] = [];
  const consumed: Array<[number, number]> = [];
  const take = (re: RegExp, fn: (m: RegExpExecArray) => number | null) => {
    for (const m of t.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      if (consumed.some(([a, b]) => start < b && end > a)) continue;
      const v = fn(m as RegExpExecArray);
      if (v !== null && Number.isFinite(v)) {
        out.push(v);
        consumed.push([start, end]);
      }
    }
  };
  const wordNum = Object.keys(WORD_NUMBERS).join("|");
  // «2 mil 900», «dos mil novecientos» no se intenta; «dos mil 900» sí.
  take(new RegExp(`\\b(\\d{1,3}|${wordNum})\\s*mil(?:\\s*(?:y\\s*)?(\\d{1,3}))?\\b`, "g"), (m) => {
    const base = /^\d+$/.test(m[1]) ? Number(m[1]) : WORD_NUMBERS[m[1]];
    return base * 1000 + (m[2] ? Number(m[2]) : 0);
  });
  take(/\b(\d+(?:[.,]\d+)?)\s*k\b/g, (m) => Math.round(Number(m[1].replace(",", ".")) * 1000));
  take(/(\$\s*)?\b(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\b(\s*(?:pesos|mxn|varos|baros))?/g, (m) => {
    const n = Number(m[2].replace(/,/g, "")) + (m[3] ? Number(`0.${m[3]}`) : 0);
    const marked = Boolean(m[1] || m[4]);
    if (!marked && n < 100) return null;
    return n;
  });
  return out;
}

const PROMISES: Array<[RegExp, BlockReason]> = [
  [/autenticidad garantizada|garantizo (que es|la autenticidad)|100% original|es original garantizad/, "PROMESA_NO_PERMITIDA"],
  [/envio gratis|te la envio hoy|envio inmediato/, "PROMESA_NO_PERMITIDA"],
  [/entrega inmediata|te la entrego hoy mismo seguro/, "PROMESA_NO_PERMITIDA"],
  [/apartad[oa] sin (vencimiento|limite|fecha)|te la aparto (el tiempo que quieras|sin limite)/, "PROMESA_NO_PERMITIDA"],
  [/pago (confirmado|recibido)|ya (me )?llego (tu|el) pago|ya vi tu (pago|transferencia)/, "PROMESA_NO_PERMITIDA"],
  [/codigo de (verificacion|seguridad|confirmacion)|mandame (el|tu) codigo|pasame (el|tu) codigo/, "PIDE_CODIGO"],
];

export function validateCustomerMessage(body: string, ctx: ValidationContext): ValidationResult {
  const reasons = new Set<BlockReason>();
  const text = strip(body ?? "");
  if (!text.trim()) reasons.add("MENSAJE_VACIO");

  if (!ctx.approved) reasons.add("SIN_PRECIO_APROBADO");
  if (ctx.productStatus !== "DISPONIBLE" || ctx.available <= 0) reasons.add("PRODUCTO_NO_DISPONIBLE");

  if (/\b(costo|me costo|lo que pague|precio de compra|piso|precio minimo|lo menos que|ganancia|margen|le gano|utilidad)\b/.test(text)) {
    if (/\b(costo|me costo|lo que pague|precio de compra)\b/.test(text)) reasons.add("MENCIONA_COSTO");
    if (/\b(piso|precio minimo|lo menos que)\b/.test(text)) reasons.add("MENCIONA_PISO");
    if (/\b(ganancia|margen|le gano|utilidad)\b/.test(text)) reasons.add("MENCIONA_GANANCIA");
  }
  for (const [re, reason] of PROMISES) if (re.test(text)) reasons.add(reason);

  const amounts = extractAmounts(withoutProductText(body ?? "", ctx.productText));
  const allowed: Prisma.Decimal[] = [];
  let floor: Prisma.Decimal | null = null;
  if (ctx.approved) {
    floor = new Prisma.Decimal(ctx.approved.floorPrice);
    allowed.push(new Prisma.Decimal(ctx.approved.listPrice), ...ctx.approved.steps.map((s) => new Prisma.Decimal(s)));
    allowed.push(...(ctx.confirmedAmounts ?? []).map((s) => new Prisma.Decimal(s)));
    if (ctx.customerOffer !== null && ctx.customerOffer !== undefined) {
      const offer = new Prisma.Decimal(ctx.customerOffer);
      if (offer.gte(floor) && offer.lte(new Prisma.Decimal(ctx.approved.listPrice))) allowed.push(offer);
    }
  }
  const cost = ctx.unitCost === null || ctx.unitCost === undefined ? null : new Prisma.Decimal(ctx.unitCost);
  const disallowed: number[] = [];
  for (const a of amounts) {
    const d = new Prisma.Decimal(a);
    if (allowed.some((x) => x.eq(d))) continue;
    disallowed.push(a);
    if (cost && cost.eq(d)) reasons.add("MENCIONA_COSTO");
    else if (floor && floor.eq(d)) reasons.add("MENCIONA_PISO");
    else reasons.add("MONTO_NO_PERMITIDO");
  }
  // «apartado» solo si hay un apartado real creado (con vencimiento) que el mensaje confirma.
  if (!ctx.allowReservationTalk && /\b(te la aparto|queda apartad|ya esta apartad)/.test(text)) reasons.add("PROMESA_NO_PERMITIDA");

  return { ok: reasons.size === 0, reasons: [...reasons], amounts, disallowed };
}

export { BLOCK_REASON_LABELS } from "./validator-labels";
