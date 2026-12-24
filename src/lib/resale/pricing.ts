import { Prisma } from "@prisma/client";

/**
 * Motor de precios de Reymen Reventa (spec §6). Determinístico: misma entrada, misma salida. La IA nunca decide
 * aquí; solo se usan evidencia guardada, costo y configuración. Montos en Decimal (nunca float).
 *
 * Separación: identificación (fuera) → evidencia (entrada) → cálculo (suggestPrice) → aprobación humana
 * (checkApproval) → comunicación (validator.ts, solo precios aprobados).
 */
export type D = Prisma.Decimal;
export const dec = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ZERO = dec(0);

export type Condition = "NUEVO_CON_ETIQUETA" | "NUEVO_SIN_ETIQUETA" | "USADO_EXCELENTE" | "USADO_BUENO" | "CON_DEFECTO" | "DESCONOCIDO";
export type CategoryKind = "MODA_MARCA" | "ESTABLE";
export type EvidenceSource = "TIENDA_OFICIAL" | "RETAIL" | "MARKETPLACE_VENDIDO" | "MARKETPLACE_PUBLICADO" | "PROVEEDOR" | "USUARIO";

/** Marcas que impiden usar una evidencia como comparable equivalente sin revisión (spec §6.4). */
export const EVIDENCE_DIFFERENCES = ["MAYOREO", "OUTLET", "PREVENTA", "REPLICA", "OTRA_VARIANTE", "OTRO_ESTADO", "ACCESORIOS_DISTINTOS", "PRECIO_TACHADO"] as const;
export type EvidenceDifference = (typeof EVIDENCE_DIFFERENCES)[number];

export type Evidence = {
  sourceType: EvidenceSource;
  observedPrice: Prisma.Decimal.Value;
  shippingCost?: Prisma.Decimal.Value | null;
  condition: Condition;
  observedAt: Date;
  isSoldPrice: boolean;
  differences?: string[];
};

/** Techo inicial frente al precio nuevo comparable (spec §6.3). Configurable por organización. */
export const DEFAULT_CEILING_FACTORS: Record<Condition, number | null> = {
  NUEVO_CON_ETIQUETA: 0.9,
  NUEVO_SIN_ETIQUETA: 0.85,
  USADO_EXCELENTE: 0.7,
  USADO_BUENO: 0.55,
  CON_DEFECTO: null, // según defecto: revisión humana
  DESCONOCIDO: null, // sin estado confirmado no hay techo automático
};

export type PricingSettings = {
  minProfitMxn: Prisma.Decimal.Value | null;
  evidenceDaysFashion: number;
  evidenceDaysStable: number;
  ceilingFactors?: Partial<Record<Condition, number | null>> | null;
};

export type PricingInput = {
  unitCost: Prisma.Decimal.Value | null;
  extraCosts?: Prisma.Decimal.Value | null;
  condition: Condition;
  categoryKind: CategoryKind;
  /** Variante confirmada por la usuaria, o confianza de identificación (0–1). */
  identificationConfirmed: boolean;
  identificationConfidence: number | null;
  evidence: Evidence[];
  settings: PricingSettings;
  now?: Date;
};

export type PricingFlag =
  | "SIN_COSTO"
  | "SIN_GANANCIA_MINIMA"
  | "VARIANTE_NO_IDENTIFICADA"
  | "SIN_EVIDENCIA"
  | "EVIDENCIA_VENCIDA"
  | "EVIDENCIA_NO_EQUIVALENTE"
  | "FUENTES_DISPARES"
  | "ESTADO_REQUIERE_REVISION"
  | "MARGEN_INSUFICIENTE"
  | "MARGEN_DELGADO"
  | "SIN_MARGEN_POSIBLE"
  | "PRECIO_SOSPECHOSO";

export type Confidence = "ALTA" | "MEDIA" | "BAJA" | "INSUFICIENTE";

export type PricingResult = {
  costTotal: D | null;
  newPriceReference: D | null;
  marketCeiling: D | null;
  profitableFloor: D | null;
  suggestedListPrice: D | null;
  suggestedFloorPrice: D | null;
  negotiationSteps: D[];
  confidence: Confidence;
  /** true solo con confianza ALTA (spec §6.2). Con MEDIA hay sugerencia, pero se confirma explícitamente. */
  verified: boolean;
  flags: PricingFlag[];
  expiresAt: Date | null;
};

const DAY = 86_400_000;
const NEW_PRICE_SOURCES: EvidenceSource[] = ["TIENDA_OFICIAL", "RETAIL", "PROVEEDOR", "USUARIO"];
const RECOGNIZED_NEW_SOURCES: EvidenceSource[] = ["TIENDA_OFICIAL", "RETAIL"];
const isNewCondition = (c: Condition) => c === "NUEVO_CON_ETIQUETA" || c === "NUEVO_SIN_ETIQUETA";

/** Precio «de terminación» hacia abajo: …49/…99 desde $1,000; …9 abajo. Nunca sube el valor. */
export function charmDown(value: D): D {
  const v = value.floor();
  if (v.lt(10)) return v;
  if (v.gte(1000)) {
    const base = v.plus(1).div(50).floor().times(50).minus(1);
    return base.gt(v) ? base.minus(50) : base;
  }
  const base = v.plus(1).div(10).floor().times(10).minus(1);
  return base.gt(v) ? base.minus(10) : base;
}

/** Precio «de terminación» hacia arriba: el menor …49/…99 (desde $1,000) o …9 que sea >= al valor. */
export function charmUp(value: D): D {
  const v = value.ceil();
  if (v.lt(10)) return v;
  const step = v.gte(1000) ? 50 : 10;
  return v.plus(1).div(step).ceil().times(step).minus(1);
}

function spread(values: D[]): number {
  if (values.length < 2) return 0;
  const min = Prisma.Decimal.min(...values);
  const max = Prisma.Decimal.max(...values);
  return min.isZero() ? Infinity : max.div(min).minus(1).toNumber();
}

export function suggestPrice(input: PricingInput): PricingResult {
  const now = input.now ?? new Date();
  const flags = new Set<PricingFlag>();
  const factors = { ...DEFAULT_CEILING_FACTORS, ...(input.settings.ceilingFactors ?? {}) };
  const days = input.categoryKind === "MODA_MARCA" ? input.settings.evidenceDaysFashion : input.settings.evidenceDaysStable;

  const costTotal = input.unitCost === null || input.unitCost === undefined ? null : dec(input.unitCost).plus(dec(input.extraCosts ?? 0));
  if (!costTotal) flags.add("SIN_COSTO");
  // Ganancia mínima opcional: sin ella el piso es el costo (nunca vender con pérdida). Cada producto puede tener la suya.
  const minProfit = input.settings.minProfitMxn === null || input.settings.minProfitMxn === undefined ? dec(0) : dec(input.settings.minProfitMxn);
  const profitableFloor = costTotal ? costTotal.plus(minProfit) : null;

  const variantOk = input.identificationConfirmed || (input.identificationConfidence ?? 0) >= 0.9;
  if (!variantOk) flags.add("VARIANTE_NO_IDENTIFICADA");

  // Evidencia vigente y equivalente. La vencida o con diferencias no se mezcla: se marca.
  const fresh = input.evidence.filter((e) => now.getTime() - e.observedAt.getTime() <= days * DAY);
  if (fresh.length < input.evidence.length) flags.add("EVIDENCIA_VENCIDA");
  const equivalent = fresh.filter((e) => !(e.differences ?? []).some((d) => d !== "PRECIO_TACHADO"));
  if (equivalent.length < fresh.length) flags.add("EVIDENCIA_NO_EQUIVALENTE");

  const withShipping = (e: Evidence) => dec(e.observedPrice).plus(dec(e.shippingCost ?? 0));
  const newPrices = equivalent.filter((e) => NEW_PRICE_SOURCES.includes(e.sourceType) && isNewCondition(e.condition) && !e.isSoldPrice);
  const current = newPrices.filter((e) => !(e.differences ?? []).includes("PRECIO_TACHADO"));
  // Un precio tachado solo cuenta si no hay un precio vigente comparable (spec §6.4).
  const usableNew = current.length ? current : newPrices;
  const newPriceReference = usableNew.length ? Prisma.Decimal.min(...usableNew.map(withShipping)) : null;
  const sold = equivalent.filter((e) => e.isSoldPrice && e.sourceType === "MARKETPLACE_VENDIDO" && e.condition === input.condition).map(withShipping);

  if (!newPriceReference && sold.length === 0) flags.add("SIN_EVIDENCIA");
  // Un precio de nueva menor a la mitad de lo que costó suele ser un error de captura (ej. «32» en vez de «3,200»).
  const suspicious = Boolean(costTotal && newPriceReference && newPriceReference.lt(costTotal.times(0.5)));
  if (suspicious) flags.add("PRECIO_SOSPECHOSO");
  const disparate = spread(usableNew.map(withShipping)) > 0.2 || spread(sold) > 0.2;
  if (disparate) flags.add("FUENTES_DISPARES");

  // Techo: el menor valor razonable entre techo por estado y rango vendido; nunca arriba del precio nuevo.
  const factor = factors[input.condition];
  if (factor === null || factor === undefined) flags.add("ESTADO_REQUIERE_REVISION");
  const candidates: D[] = [];
  if (newPriceReference && factor) candidates.push(newPriceReference.times(factor));
  if (sold.length) candidates.push(Prisma.Decimal.max(...sold));
  if (newPriceReference) candidates.push(newPriceReference);
  const marketCeiling = candidates.length && (factor || sold.length) ? Prisma.Decimal.min(...candidates).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN) : null;

  // Confianza (spec §6.2).
  const recognizedNew = newPrices.some((e) => RECOGNIZED_NEW_SOURCES.includes(e.sourceType));
  let confidence: Confidence;
  if (!variantOk || !marketCeiling) confidence = "INSUFICIENTE";
  else if (disparate || suspicious) confidence = "BAJA";
  else if ((recognizedNew || sold.length >= 2) && !flags.has("EVIDENCIA_VENCIDA")) confidence = "ALTA";
  else confidence = "MEDIA";

  let suggestedListPrice: D | null = null;
  let suggestedFloorPrice: D | null = null;
  const blocked = confidence === "INSUFICIENTE" || confidence === "BAJA" || !costTotal || !profitableFloor;
  // Regla: publicado >= piso >= costo + ganancia mínima. Nunca se sugiere un par que la rompa.
  if (!blocked && marketCeiling) {
    const floor = profitableFloor!;
    const atMarket = charmDown(marketCeiling);
    if (floor.lte(atMarket)) {
      suggestedListPrice = atMarket;
      suggestedFloorPrice = floor;
    } else {
      // Para ganar el mínimo hay que publicar arriba del precio típico de reventa (techo), pero nunca arriba de nueva.
      flags.add("MARGEN_INSUFICIENTE");
      const cap = newPriceReference ?? marketCeiling;
      const room = Prisma.Decimal.max(dec(20), floor.times(0.03)).ceil();
      let list: D | null = charmUp(floor.plus(room));
      if (list.gt(cap)) {
        const down = charmDown(cap);
        list = down.gte(floor) ? down : cap.floor().gte(floor) ? cap.floor() : null;
      }
      if (list) {
        suggestedListPrice = list;
        suggestedFloorPrice = floor;
      } else {
        flags.add("SIN_MARGEN_POSIBLE");
      }
    }
  }
  if (costTotal && newPriceReference && costTotal.gte(newPriceReference.times(0.8))) flags.add("MARGEN_DELGADO");

  const negotiationSteps = suggestedListPrice && suggestedFloorPrice ? ladderBetween(suggestedListPrice, suggestedFloorPrice) : [];
  const evidenceDates = fresh.map((e) => e.observedAt.getTime());
  const expiresAt = evidenceDates.length ? new Date(Math.min(...evidenceDates) + days * DAY) : null;

  return {
    costTotal,
    newPriceReference,
    marketCeiling,
    profitableFloor,
    suggestedListPrice,
    suggestedFloorPrice,
    negotiationSteps,
    confidence,
    verified: confidence === "ALTA",
    flags: [...flags],
    expiresAt,
  };
}

/** Concesiones permitidas entre publicado y piso (exclusivas): una intermedia si hay espacio. */
export function ladderBetween(list: D, floor: D): D[] {
  if (list.minus(floor).lt(20)) return [];
  const mid = list.plus(floor).div(2).floor();
  return mid.gt(floor) && mid.lt(list) ? [mid] : [];
}

export type ApprovalRule = "PISO_MAYOR_QUE_PUBLICADO" | "ARRIBA_DEL_PRECIO_NUEVO" | "ARRIBA_DEL_TECHO" | "PISO_SIN_GANANCIA_MINIMA" | "SIN_EVIDENCIA" | "EVIDENCIA_VENCIDA" | "ESCALERA_INVALIDA";

export type ApprovalCheck = {
  ok: boolean;
  /** Reglas rotas que se pueden aceptar con motivo humano. */
  overridable: ApprovalRule[];
  /** Reglas que impiden aprobar aunque haya motivo. */
  blocking: ApprovalRule[];
  /** El precio quedará marcado como manual (sin evidencia suficiente). */
  manual: boolean;
};

/**
 * Valida un precio que la usuaria quiere aprobar contra el cálculo vigente.
 * - Piso > publicado o escalera fuera de rango: nunca se aprueba.
 * - Arriba del precio nuevo: solo con escasez documentada (spec §6.4).
 * - Arriba del techo o piso sin la ganancia mínima: se permite; el motivo es opcional (si no hay, queda
 *   «Decisión de la vendedora» en el historial).
 * - Sin evidencia, vencida o confianza MEDIA: confirmación explícita (sin evidencia queda como precio manual).
 */
export function checkApproval(
  p: { listPrice: Prisma.Decimal.Value; floorPrice: Prisma.Decimal.Value; steps?: Prisma.Decimal.Value[]; overrideReason?: string | null; scarcityNote?: string | null; confirmedManual?: boolean; belowMinProfitConfirmed?: boolean },
  calc: Pick<PricingResult, "newPriceReference" | "marketCeiling" | "profitableFloor" | "confidence" | "flags">
): ApprovalCheck {
  const list = dec(p.listPrice);
  const floor = dec(p.floorPrice);
  const overridable: ApprovalRule[] = [];
  const blocking: ApprovalRule[] = [];
  if (list.lte(ZERO) || floor.lte(ZERO) || floor.gt(list)) blocking.push("PISO_MAYOR_QUE_PUBLICADO");
  const steps = (p.steps ?? []).map(dec);
  if (steps.some((s, i) => s.gte(list) || s.lte(floor) || (i > 0 && s.gte(steps[i - 1])))) blocking.push("ESCALERA_INVALIDA");

  if (calc.newPriceReference && list.gt(calc.newPriceReference)) {
    if (!p.scarcityNote?.trim()) blocking.push("ARRIBA_DEL_PRECIO_NUEVO");
    else overridable.push("ARRIBA_DEL_PRECIO_NUEVO");
  }
  if (calc.marketCeiling && list.gt(calc.marketCeiling)) overridable.push("ARRIBA_DEL_TECHO");
  // Ronda 8: bajar el piso de costo + gastos + ganancia mínima exige confirmación explícita.
  if (calc.profitableFloor && floor.lt(calc.profitableFloor)) {
    if (p.belowMinProfitConfirmed) overridable.push("PISO_SIN_GANANCIA_MINIMA");
    else blocking.push("PISO_SIN_GANANCIA_MINIMA");
  }

  const manual = calc.confidence === "INSUFICIENTE" || calc.confidence === "BAJA" || !calc.marketCeiling;
  if (manual) overridable.push("SIN_EVIDENCIA");
  if (calc.flags.includes("EVIDENCIA_VENCIDA")) overridable.push("EVIDENCIA_VENCIDA");

  // Con confianza MEDIA hay sugerencia, pero la usuaria la confirma explícitamente (no se presenta como dato seguro).
  const missingConfirm = (manual || calc.confidence === "MEDIA" || calc.flags.includes("EVIDENCIA_VENCIDA")) && !p.confirmedManual;
  return { ok: blocking.length === 0 && !missingConfirm, overridable, blocking, manual };
}

/** Ganancia de una venta: precio − (costo + gastos asignables). Nunca se captura a mano. */
export function profitAt(price: Prisma.Decimal.Value, unitCost: Prisma.Decimal.Value, extraCosts: Prisma.Decimal.Value = 0): D {
  return dec(price).minus(dec(unitCost)).minus(dec(extraCosts));
}
