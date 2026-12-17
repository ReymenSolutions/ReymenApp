import { collapseRepeatedWords } from "./labels";
import { prisma } from "@/lib/prisma";
import { runAiCall } from "@/lib/ai/gateway";
import { activeProviderName, getProvider } from "@/lib/ai/providers";
import { UserError } from "@/lib/user-error";
import type { Actor } from "./inventory";
import { buildListingText, listingBodyAllowed, type ListingSource } from "./marketplace";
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

export type DescriptionFacts = ListingSource & { authenticityVerified: boolean };

const MAX_LEN = 2000;
const AI_TIMEOUT_MS = 8_000;

/** La sugerencia guarda solo la descripción editable. El precio y las demás fichas se componen al mostrarla. */
export function templateDescription(f: DescriptionFacts, variant = 0): string {
  const options = [
    "Escríbeme si quieres más fotos.",
    "Mándame mensaje si tienes alguna pregunta.",
    "Escríbeme para coordinar la entrega.",
    "Con gusto te doy más detalles por mensaje.",
  ];
  const previous = normalizeMultiline(f.description);
  const lastEnding = options.find((option) => previous === option || previous.endsWith(`\n\n${option}`));
  const body = lastEnding ? previous.slice(0, -lastEnding.length).trimEnd() : previous;
  const ending = options[Math.abs(variant) % options.length];
  if (!body) return ending;
  const suggestion = `${body}\n\n${ending}`;
  return suggestion.length <= MAX_LEN ? suggestion : body;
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
  ].filter(Boolean).join("\n");
  const system = [
    "Escribes descripciones de venta para Facebook Marketplace en español de México.",
    "Reglas estrictas:",
    "- Máximo 3 frases cortas y menos de 350 caracteres. Tono cálido y llamativo.",
    "- Usa SOLO los datos de la lista. No inventes materiales, medidas, tallas, marcas, estados ni accesorios.",
    "- Escribe solo el cuerpo de la descripción. El sistema agrega el precio, el estado, los accesorios y los defectos por separado. Evita repetir esos campos.",
    "- No menciones precios, montos, descuentos ni rebajas.",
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
  const facts: DescriptionFacts = { ...p, authenticityVerified: p.authenticityStatus === "VERIFICADA" };
  let text: string | null = null;
  let source: "IA" | "PLANTILLA" = "PLANTILLA";
  let note: string | null = null;
  if ((!opts.saveIfEmpty || !p.description) && aiDescriptionsAvailable()) {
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
        if (listingBodyAllowed(candidate, p)) {
          text = candidate;
          source = "IA";
        } else note = "La sugerencia de IA no pasó la revisión";
      }
    } catch (e) {
      note = `IA no disponible: ${e instanceof Error ? e.message : "error"}`;
    }
  }
  if (!text) {
    const existing = p.description && listingBodyAllowed(p.description, p) ? p.description : null;
    text = templateDescription({ ...facts, description: existing }, opts.variant);
  }
  let saved = false;
  if (opts.saveIfEmpty && !p.description) {
    const n = await prisma.resaleProduct.updateMany({
      where: { id: p.id, organizationId: a.orgId, deletedAt: null, description: null },
      data: { description: text },
    });
    saved = n.count === 1;
    if (!saved) throw new UserError("La descripción cambió. Vuelve a abrir el producto.");
  }
  const description = opts.saveIfEmpty && p.description ? p.description : text;
  const listing = buildListingText({ ...p, description }, price.listPrice.toString());
  await prisma.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.description.generate", resource: "ResaleProduct", resourceId: productId, metadata: { source, note, saved } } });
  return { text: listing.description, title: listing.title, description, source, saved };
}

/** Guarda el cuerpo que comparte el producto con Marketplace. */
export async function saveListingDescription(a: Actor, productId: string, raw: string) {
  const description = normalizeMultiline(raw).slice(0, MAX_LEN);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ResaleProduct" WHERE id = ${productId} AND "organizationId" = ${a.orgId} FOR UPDATE`;
    const p = await tx.resaleProduct.findFirst({ where: { id: productId, organizationId: a.orgId, deletedAt: null } });
    if (!p) throw new UserError("Producto no encontrado");
    const price = await tx.resaleApprovedPrice.findFirst({ where: { organizationId: a.orgId, productId, supersededAt: null } });
    if (!price) throw new UserError("Este producto todavía no tiene precio aprobado");
    if (description && !listingBodyAllowed(description, p)) throw new UserError("La descripción tiene datos que no debe ver el cliente. El precio publicado se agrega automáticamente.");
    await tx.resaleProduct.update({ where: { id: p.id }, data: { description: description || null } });
    await tx.auditLog.create({ data: { organizationId: a.orgId, userId: a.userId, action: "resale.description.save", resource: "ResaleProduct", resourceId: productId, metadata: { length: description.length } } });
    return { text: buildListingText({ ...p, description }, price.listPrice.toString()).description, description };
  });
}
