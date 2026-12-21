import type { Prisma, ResaleApprovedPrice, ResaleInquiry, ResaleOffer, ResaleProduct, ResaleReservation } from "@prisma/client";

export const REPLY_INTENTS = ["DISPONIBLE", "PRECIO", "OFERTA", "APARTAR", "NO_DISPONIBLE"] as const;
export type ReplyIntent = (typeof REPLY_INTENTS)[number];

export const latestOfferOrder = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.ResaleOfferOrderByWithRelationInput[];

type Product = Pick<ResaleProduct, "title" | "brand" | "variant" | "status" | "quantityOnHand" | "quantityReserved" | "unitCost">;
type Price = Pick<ResaleApprovedPrice, "listPrice" | "floorPrice" | "negotiationSteps">;
type Inquiry = Pick<ResaleInquiry, "status" | "lastActivityAt">;
type Hold = Pick<ResaleReservation, "id" | "expiresAt" | "agreedPrice" | "depositMxn" | "quantity">;
type Offer = Pick<ResaleOffer, "id" | "amount" | "agreedPrice">;

export function availableToOffer(product: Product) {
  return product.status === "DISPONIBLE" ? product.quantityOnHand - product.quantityReserved : 0;
}

export function canConfirmPrice(product: Product, intent: ReplyIntent) {
  return intent !== "APARTAR" && intent !== "NO_DISPONIBLE"
    && ["BORRADOR", "PRECIO_PENDIENTE", "DISPONIBLE"].includes(product.status)
    && product.quantityOnHand > product.quantityReserved;
}

export function replyContextKey(intent: ReplyIntent, { product, price, inquiry, offer, hold }: {
  product: Product; price: Price | null; inquiry: Inquiry | null; offer: Offer | null; hold: Hold | null;
}) {
  const available = intent !== "NO_DISPONIBLE" && (hold !== null || availableToOffer(product) > 0);
  return JSON.stringify([
    [product.title, product.brand, product.variant, product.unitCost?.toString()],
    inquiry && [inquiry.status, inquiry.lastActivityAt.toISOString()],
    intent === "OFERTA" && offer ? [offer.id, offer.amount.toString(), offer.agreedPrice?.toString()] : null,
    hold && [hold.id, hold.expiresAt.toISOString(), hold.agreedPrice?.toString(), hold.depositMxn?.toString(), hold.quantity],
    available,
    available && price ? [price.listPrice.toString(), price.floorPrice.toString(), price.negotiationSteps]
      : !price && canConfirmPrice(product, intent) ? "precio-pendiente" : null,
  ]);
}

export function readTemplateContext(json: Prisma.JsonValue | null) {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const intent = REPLY_INTENTS.find((value) => json.intent === value);
  if (!intent || typeof json.key !== "string") return null;
  return { intent, key: json.key, holdId: typeof json.holdId === "string" ? json.holdId : null };
}
