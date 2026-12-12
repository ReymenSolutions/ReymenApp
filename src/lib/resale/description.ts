import { prisma } from "@/lib/prisma";
import { runAiCall } from "@/lib/ai/gateway";
import { activeProviderName, getProvider } from "@/lib/ai/providers";
import { UserError } from "@/lib/user-error";
import type { Actor } from "./inventory";
import { validateCustomerMessage } from "./validator";

/**
 * «Generar descripción»: texto breve y llamativo para publicar (Marketplace, Página, Instagram) con el producto y
 * su precio publicado aprobado. Reglas:
 * - Solo usa datos confirmados del producto; nunca costo, piso, ganancia ni escalones.
 * - Si la IA de la plataforma está disponible, redacta con esos datos y su texto pasa por el validador (montos,
 *   promesas, datos internos). Si la IA no está configurada, falla o su texto no pasa, se usa una plantilla
 *   determinística y se indica cuál se usó. Nunca se presenta como dato algo que no se capturó.
 */
const CONDITION: Record<string, string> = {
  NUEVO_CON_ETIQUETA: "nueva con etiqueta",
  NUEVO_SIN_ETIQUETA: "nueva sin etiqueta",
  USADO_EXCELENTE: "en excelente estado",
  USADO_BUENO: "en buen estado",
  CON_DEFECTO: "con detalle (ver descripción)",
  DESCONOCIDO: "",
};

export type DescriptionFacts = {
  title: string;
  brand: string | null;
  variant: string | null;
  condition: string;
  description: string | null;
  accessories: string | null;
  defects: string | null;
  authenticityVerified: boolean;
  listPrice: string;
};

const money = (v: string) => `$${Number(v).toLocaleString("es-MX", { maximumFractionDigits: 2 })}`;
const MAX_LEN = 420;
const trimDot = (s: string) => s.trim().replace(/\.+$/, "");

/** Plantillas llamativas sin datos inventados. `variant` elige otra redacción («Generar otra»). */
export function templateDescription(f: DescriptionFacts, variant = 0): string {
  const brandFirst = f.brand && !f.title.toLowerCase().includes(f.brand.toLowerCase()) ? f.brand : null;
  const name = [brandFirst, f.title, f.variant].filter(Boolean).join(" ");
  const cond = CONDITION[f.condition] ?? "";
  const extras = [f.accessories ? `Incluye ${trimDot(f.accessories)}.` : "", f.defects ? `Detalle: ${trimDot(f.defects)}.` : ""].filter(Boolean).join(" ");
  const price = money(f.listPrice);
  const options = [
    `${name}${cond ? `, ${cond}` : ""}. ${extras} Precio: ${price}. ¡Pregunta por ella antes de que se vaya!`,
    `¿Buscabas ${name}? Aquí está${cond ? `, ${cond}` : ""}. ${extras} Llévatela en ${price}. Escríbeme para apartarla.`,
    `Disponible: ${name}${cond ? `, ${cond}` : ""}. ${extras} Solo ${price}. Mándame mensaje y te doy detalles.`,
    `${name} a ${price}${cond ? `, ${cond}` : ""}. ${extras} Lista para estrenar dueña. Escríbeme.`,
  ];
  const chosen = options[Math.abs(variant) % options.length];
  return chosen.replace(/\s+/g, " ").replace(/ \./g, ".").trim().slice(0, MAX_LEN);
}

function aiPrompt(f: DescriptionFacts) {
  const facts = [
    `Producto: ${f.title}`,
    f.brand ? `Marca: ${f.brand}` : "",
    f.variant ? `Color, talla o variante: ${f.variant}` : "",
    CONDITION[f.condition] ? `Estado: ${CONDITION[f.condition]}` : "",
    f.description ? `Notas de la vendedora: ${f.description}` : "",
    f.accessories ? `Incluye: ${f.accessories}` : "",
    f.defects ? `Detalles o defectos: ${f.defects}` : "",
    `Precio publicado: ${money(f.listPrice)} MXN`,
  ].filter(Boolean).join("\n");
  const system = [
    "Escribes descripciones de venta para Facebook Marketplace en español de México.",
    "Reglas estrictas:",
    "- Máximo 3 frases cortas y menos de 350 caracteres. Tono cálido y llamativo.",
    "- Usa SOLO los datos de la lista. No inventes materiales, medidas, tallas, marcas, estados ni accesorios.",
    `- Menciona el precio exactamente así: ${money(f.listPrice)}. No menciones ningún otro monto, descuento ni rebaja.`,
    f.authenticityVerified ? "- Puedes decir que la autenticidad está verificada." : "- No digas que es original, auténtica ni garantizada.",
    "- No prometas envío, entrega inmediata, apartados sin límite ni formas de pago.",
    "- Sin emojis, sin hashtags y sin comillas. Responde solo con la descripción.",
  ].join("\n");
  return { system, user: facts };
}

function cleanAiText(raw: string): string {
  let t = raw.replace(/\s+/g, " ").trim();
  t = t.replace(/^[\s"'«]+/, "").replace(/[\s"'»]+$/, "");
  return t.slice(0, MAX_LEN);
}

/** ¿Hay un proveedor de IA real con su llave configurada? Si no, la descripción sale de una plantilla y así se rotula. */
export function aiDescriptionsAvailable() {
  if (process.env.RESALE_AI_DESCRIPTIONS === "off") return false;
  const name = activeProviderName();
  return name !== "mock" && Boolean(getProvider(name)?.isConfigured());
}

export async function generateListingDescription(a: Actor, productId: string, opts: { variant?: number } = {}) {
  const p = await prisma.resaleProduct.findFirst({ where: { id: productId, organizationId: a.orgId, deletedAt: null } });
  if (!p) throw new UserError("Producto no encontrado");
  const price = await prisma.resaleApprovedPrice.findFirst({ where: { organizationId: a.orgId, productId, supersededAt: null } });
  if (!price) throw new UserError("Este producto todavía no tiene precio aprobado");
  const facts: DescriptionFacts = {
    title: p.title,
    brand: p.brand,
    variant: p.variant,
    condition: p.condition,
    description: p.description,
    accessories: p.accessories,
    defects: p.defects,
    authenticityVerified: p.authenticityStatus === "VERIFICADA",
    listPrice: price.listPrice.toString(),
  };
  // Validación: solo el precio publicado (sin escalones) y debe aparecer.
  const ctx = { productStatus: "DISPONIBLE", available: 1, approved: { listPrice: price.listPrice, floorPrice: price.floorPrice, steps: [] as string[] }, unitCost: p.unitCost };
  const passes = (text: string) => {
    const v = validateCustomerMessage(text, ctx);
    return { ok: v.ok && v.amounts.some((n) => price.listPrice.eq(n)), reasons: v.reasons };
  };

  let text: string | null = null;
  let source: "IA" | "PLANTILLA" = "PLANTILLA";
  let note: string | null = null;
  if (aiDescriptionsAvailable()) {
    try {
      const { system, user } = aiPrompt(facts);
      const r = await runAiCall(
        { organizationId: a.orgId, agentKey: "resale:description", operation: "draft", origin: "resale", requestId: `resale-desc-${productId}-${Date.now()}-${opts.variant ?? 0}` },
        { system, messages: [{ role: "user", content: user }], maxOutputTokens: 300 },
      );
      if ("text" in r) {
        const candidate = cleanAiText(r.text);
        const check = passes(candidate);
        if (check.ok) {
          text = candidate;
          source = "IA";
        } else note = `IA descartada: ${check.reasons.join(", ") || "sin precio"}`;
      }
    } catch (e) {
      note = `IA no disponible: ${e instanceof Error ? e.message : "error"}`;
    }
  }
  if (!text) {
    text = templateDescription(facts, opts.variant ?? 0);
    if (!passes(text).ok) throw new UserError("No se pudo generar una descripción segura; escríbela tú");
  }
  await prisma.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.description.generate", resource: "ResaleProduct", resourceId: productId, metadata: { source, note } } });
  return { text, source };
}
