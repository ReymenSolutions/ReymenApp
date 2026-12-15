import type { Prisma } from "@prisma/client";
import { collapseRepeatedWords } from "./labels";
import { prisma } from "@/lib/prisma";
import { runAiCall } from "@/lib/ai/gateway";
import { activeProviderName, getProvider } from "@/lib/ai/providers";
import { UserError } from "@/lib/user-error";
import type { Actor } from "./inventory";
import { validateCustomerMessage } from "./validator";
import { normalizeLine, normalizeMultiline } from "@/lib/text";

/**
 * «Generar descripción»: texto breve y llamativo para publicar (Marketplace, Página, Instagram) con el producto y
 * su precio publicado aprobado. Reglas:
 * - Solo usa datos confirmados del producto; nunca costo, piso, ganancia ni escalones.
 * - Si la IA de la plataforma está disponible, redacta con esos datos y su texto pasa por el validador (montos,
 *   promesas, datos internos). Si la IA no está configurada, falla o su texto no pasa, se usa una plantilla
 *   determinística y se indica cuál se usó. Nunca se presenta como dato algo que no se capturó.
 */
const CONDITION: Record<string, string> = {
  // Sin género: el producto puede ser «la bolsa» o «el perfume».
  NUEVO_CON_ETIQUETA: "nuevo con etiqueta",
  NUEVO_SIN_ETIQUETA: "nuevo sin etiqueta",
  USADO_EXCELENTE: "usado, excelente",
  USADO_BUENO: "usado, buen estado",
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
const AI_TIMEOUT_MS = 8_000;
const trimDot = (s: string) => s.trim().replace(/\.+$/, "");

/** Plantillas llamativas sin datos inventados. `variant` elige otra redacción («Generar otra»). */
export function templateDescription(f: DescriptionFacts, variant = 0): string {
  const brandFirst = f.brand && !f.title.toLowerCase().includes(f.brand.toLowerCase()) ? f.brand : null;
  const variantExtra = f.variant && !f.title.toLowerCase().includes(f.variant.trim().toLowerCase()) ? f.variant : null;
  const name = [brandFirst, f.title, variantExtra].filter(Boolean).join(" ");
  const cond = CONDITION[f.condition] ?? "";
  // Ronda 11: la descripción que ella guardó es el cuerpo del texto; la plantilla solo completa estado y precio.
  const own = f.description ? ` ${trimDot(normalizeLine(f.description))}.` : "";
  const extras = [own.trim(), f.accessories ? `Incluye ${trimDot(f.accessories)}.` : "", f.defects ? `Detalle: ${trimDot(f.defects)}.` : ""].filter(Boolean).join(" ");
  const price = money(f.listPrice);
  const state = cond ? ` Estado: ${cond}.` : "";
  const options = [
    `${name}.${state} ${extras} Precio: ${price}. ¡Pregunta antes de que se acabe!`,
    `¿Buscabas ${name}? Aquí está.${state} ${extras} Precio: ${price}. Escríbeme para apartar.`,
    `Disponible: ${name}.${state} ${extras} Solo ${price}. Mándame mensaje y te doy detalles.`,
    `${name} a ${price}.${state} ${extras} Escríbeme y es para ti.`,
  ];
  const chosen = options[Math.abs(variant) % options.length];
  return collapseRepeatedWords(normalizeLine(chosen).replace(/ \./g, ".")).slice(0, MAX_LEN);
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
  let t = normalizeLine(raw);
  t = t.replace(/^[\s"'«]+/, "").replace(/[\s"'»]+$/, "");
  return collapseRepeatedWords(t).slice(0, MAX_LEN);
}

/** ¿Hay un proveedor de IA real con su llave configurada? Si no, la descripción sale de una plantilla y así se rotula. */
export function aiDescriptionsAvailable() {
  if (process.env.RESALE_AI_DESCRIPTIONS === "off") return false;
  const name = activeProviderName();
  return name !== "mock" && Boolean(getProvider(name)?.isConfigured());
}

export async function generateListingDescription(a: Actor, productId: string, opts: { variant?: number; saveIfEmpty?: boolean } = {}) {
  const p = await prisma.resaleProduct.findFirst({ where: { id: productId, organizationId: a.orgId, deletedAt: null } });
  if (!p) throw new UserError("Producto no encontrado");
  if (p.quantityOnHand <= 0) throw new UserError("Este producto ya no tiene piezas. Si te llegaron más, súmalas en «Corregir datos».");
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
  const ctx = { productStatus: "DISPONIBLE", available: 1, approved: { listPrice: price.listPrice, floorPrice: price.floorPrice, steps: [] as string[] }, unitCost: p.unitCost, productText: [p.title, p.brand, p.variant, p.description] };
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
      // Tope de espera: si la IA tarda, se usa la plantilla al instante (nunca un «Generando…» eterno).
      let timer: ReturnType<typeof setTimeout> | undefined;
      const r = await Promise.race([
        runAiCall(
          { organizationId: a.orgId, agentKey: "resale:description", operation: "draft", origin: "resale", requestId: `resale-desc-${productId}-${Date.now()}-${opts.variant ?? 0}` },
          { system, messages: [{ role: "user", content: user }], maxOutputTokens: 300 },
        ),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("tardó más de 8 s")), AI_TIMEOUT_MS); }),
      ]).finally(() => clearTimeout(timer));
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
    // Plantilla local: se prueban las redacciones y, si ninguna pasa (por ejemplo, porque la descripción
    // capturada trae una palabra interna), queda la mínima «nombre + precio», que siempre es segura.
    const v0 = opts.variant ?? 0;
    const candidates = [0, 1, 2, 3].map((i) => templateDescription(facts, v0 + i));
    text = candidates.find((c) => passes(c).ok) ?? null;
    if (!text) {
      const minimal = `${p.title.slice(0, 120)}. Precio: ${money(facts.listPrice)}.`;
      text = passes(minimal).ok ? minimal : `Precio: ${money(facts.listPrice)}. Escríbeme para más detalles.`;
      note = `${note ? `${note}; ` : ""}plantilla mínima`;
    }
  }
  // La primera descripción (la del alta) se guarda sola; las siguientes esperan a que ella diga «Usar esta».
  let saved = false;
  if (opts.saveIfEmpty && !p.listingDescription) {
    const n = await prisma.resaleProduct.updateMany({ where: { id: p.id, organizationId: a.orgId, listingDescription: null }, data: { listingDescription: text } });
    saved = n.count === 1;
  }
  await prisma.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.description.generate", resource: "ResaleProduct", resourceId: productId, metadata: { source, note, saved } } });
  return { text, source, saved };
}

function descriptionCheck(text: string, p: { title: string; brand: string | null; variant: string | null; description?: string | null; unitCost: Prisma.Decimal | null }, price: { listPrice: Prisma.Decimal; floorPrice: Prisma.Decimal }) {
  const v = validateCustomerMessage(text, { productStatus: "DISPONIBLE", available: 1, approved: { listPrice: price.listPrice, floorPrice: price.floorPrice, steps: [] }, unitCost: p.unitCost, productText: [p.title, p.brand, p.variant, p.description ?? null] });
  return v;
}

/** «Usar esta» / «Guardar texto»: guarda la descripción para publicar. Pasa por el validador (sin costo, piso ni otros montos). */
export async function saveListingDescription(a: Actor, productId: string, raw: string) {
  const text = normalizeMultiline(raw).slice(0, 1000);
  if (text.length < 10) throw new UserError("Escribe una descripción un poco más larga");
  const p = await prisma.resaleProduct.findFirst({ where: { id: productId, organizationId: a.orgId, deletedAt: null } });
  if (!p) throw new UserError("Producto no encontrado");
  const price = await prisma.resaleApprovedPrice.findFirst({ where: { organizationId: a.orgId, productId, supersededAt: null } });
  if (!price) throw new UserError("Este producto todavía no tiene precio aprobado");
  const v = descriptionCheck(text, p, price);
  if (!v.ok) throw new UserError("Esa descripción trae algo que no debe ver el cliente (costo, piso u otro precio). Corrígela.");
  await prisma.resaleProduct.update({ where: { id: p.id }, data: { listingDescription: text } });
  await prisma.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.description.save", resource: "ResaleProduct", resourceId: productId, metadata: { length: text.length } } });
  return { text };
}

/**
 * La descripción guardada, si sigue siendo válida con el precio vigente. Si el precio cambió y el texto trae el
 * viejo, se marca «desactualizada» para que la usuaria genere otra (nunca se publica un precio viejo).
 */
export function savedDescriptionState(p: { listingDescription: string | null; description?: string | null; title: string; brand: string | null; variant: string | null; unitCost: Prisma.Decimal | null }, price: { listPrice: Prisma.Decimal; floorPrice: Prisma.Decimal } | null): { text: string; stale: boolean } | null {
  if (!p.listingDescription) return null;
  // Ronda 10: la descripción que ella escribió en «Corregir datos» también va en el texto (si no está ya).
  const own = p.description?.trim();
  const text = own && !p.listingDescription.includes(own) ? `${p.listingDescription}\n\n${own}` : p.listingDescription;
  if (!price) return { text, stale: true };
  const v = descriptionCheck(text, p, price);
  return { text, stale: !v.ok };
}
