-- CreateEnum
CREATE TYPE "ResaleCondition" AS ENUM ('NUEVO_CON_ETIQUETA', 'NUEVO_SIN_ETIQUETA', 'USADO_EXCELENTE', 'USADO_BUENO', 'CON_DEFECTO', 'DESCONOCIDO');

-- CreateEnum
CREATE TYPE "ResaleAuthenticity" AS ENUM ('NO_VERIFICADA', 'DECLARADA_POR_PROVEEDOR', 'VERIFICADA', 'NO_APLICA');

-- CreateEnum
CREATE TYPE "ResaleProductStatus" AS ENUM ('BORRADOR', 'PRECIO_PENDIENTE', 'DISPONIBLE', 'APARTADO', 'AGOTADO', 'PAUSADO', 'MERMA');

-- CreateEnum
CREATE TYPE "ResaleCategoryKind" AS ENUM ('MODA_MARCA', 'ESTABLE');

-- CreateEnum
CREATE TYPE "ResaleChannel" AS ENUM ('FACEBOOK_MARKETPLACE', 'FACEBOOK_PAGE', 'INSTAGRAM', 'WHATSAPP', 'MERCADO_FISICO', 'WEB');

-- CreateEnum
CREATE TYPE "ResaleListingStatus" AS ENUM ('BORRADOR', 'ACTIVA', 'PAUSADA', 'APARTADA', 'VENDIDA', 'ELIMINADA', 'DESCONOCIDA');

-- CreateEnum
CREATE TYPE "ResaleSyncMode" AS ENUM ('MANUAL', 'ASISTIDA', 'API');

-- CreateEnum
CREATE TYPE "ResaleResearchStatus" AS ENUM ('PENDIENTE', 'COMPLETA', 'INSUFICIENTE', 'VENCIDA', 'RECHAZADA');

-- CreateEnum
CREATE TYPE "ResaleConfidence" AS ENUM ('ALTA', 'MEDIA', 'BAJA', 'INSUFICIENTE');

-- CreateEnum
CREATE TYPE "ResaleEvidenceSource" AS ENUM ('TIENDA_OFICIAL', 'RETAIL', 'MARKETPLACE_VENDIDO', 'MARKETPLACE_PUBLICADO', 'PROVEEDOR', 'USUARIO');

-- CreateEnum
CREATE TYPE "ResaleInquiryStatus" AS ENUM ('INTERESADO', 'OFERTO', 'APARTADO', 'VENDIDO', 'NO_COMPRO');

-- CreateEnum
CREATE TYPE "ResaleOfferStatus" AS ENUM ('RECIBIDA', 'ACEPTADA', 'RECHAZADA', 'EXPIRADA', 'ESCALADA');

-- CreateEnum
CREATE TYPE "ResaleReservationStatus" AS ENUM ('ACTIVO', 'VENCIDO', 'LIBERADO', 'CONVERTIDO');

-- CreateEnum
CREATE TYPE "ResaleSaleStatus" AS ENUM ('CONFIRMADA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "ResalePaymentMethod" AS ENUM ('EFECTIVO', 'TRANSFERENCIA', 'TARJETA', 'OTRO');

-- CreateEnum
CREATE TYPE "ResalePaymentStatus" AS ENUM ('PENDIENTE', 'PAGADO');

-- CreateEnum
CREATE TYPE "ResaleMovementType" AS ENUM ('ALTA', 'AJUSTE', 'APARTADO', 'LIBERACION', 'VENTA', 'CANCELACION_VENTA', 'MERMA');

-- CreateEnum
CREATE TYPE "ResaleReplyStatus" AS ENUM ('LISTA', 'BLOQUEADA');

-- AlterEnum
ALTER TYPE "PlatformModule" ADD VALUE 'RESALE';

-- CreateTable
CREATE TABLE "ResaleSettings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "minProfitMxn" DECIMAL(12,2),
    "reservationHours" INTEGER NOT NULL DEFAULT 24,
    "evidenceDaysFashion" INTEGER NOT NULL DEFAULT 14,
    "evidenceDaysStable" INTEGER NOT NULL DEFAULT 30,
    "ceilingFactors" JSONB,
    "catalogFeedToken" TEXT,
    "catalogContactUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResaleSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleCounter" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ResaleCounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleProduct" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "variant" TEXT,
    "category" TEXT,
    "categoryKind" "ResaleCategoryKind" NOT NULL DEFAULT 'ESTABLE',
    "condition" "ResaleCondition" NOT NULL DEFAULT 'DESCONOCIDO',
    "description" TEXT,
    "defects" TEXT,
    "accessories" TEXT,
    "authenticityStatus" "ResaleAuthenticity" NOT NULL DEFAULT 'NO_VERIFICADA',
    "identificationConfidence" DECIMAL(3,2),
    "identificationConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "quantityOnHand" INTEGER NOT NULL DEFAULT 0,
    "quantityReserved" INTEGER NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(12,2),
    "extraCosts" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" "ResaleProductStatus" NOT NULL DEFAULT 'BORRADOR',
    "locationLabel" TEXT,
    "createdById" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResaleProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleProductPhoto" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isCover" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'USUARIO',
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResaleProductPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResalePriceResearch" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "status" "ResaleResearchStatus" NOT NULL DEFAULT 'PENDIENTE',
    "identifiedVariant" TEXT,
    "identificationConfidence" DECIMAL(3,2),
    "newPriceReference" DECIMAL(12,2),
    "marketCeiling" DECIMAL(12,2),
    "suggestedListPrice" DECIMAL(12,2),
    "suggestedFloorPrice" DECIMAL(12,2),
    "confidence" "ResaleConfidence" NOT NULL DEFAULT 'INSUFICIENTE',
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "researchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "summary" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResalePriceResearch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResalePriceEvidence" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "researchId" TEXT NOT NULL,
    "sourceType" "ResaleEvidenceSource" NOT NULL,
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "observedPrice" DECIMAL(12,2) NOT NULL,
    "shippingCost" DECIMAL(12,2),
    "condition" "ResaleCondition" NOT NULL DEFAULT 'DESCONOCIDO',
    "variant" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "isSoldPrice" BOOLEAN NOT NULL DEFAULT false,
    "differences" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResalePriceEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleApprovedPrice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "listPrice" DECIMAL(12,2) NOT NULL,
    "floorPrice" DECIMAL(12,2) NOT NULL,
    "negotiationSteps" JSONB NOT NULL DEFAULT '[]',
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "researchId" TEXT,
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "overrideReason" TEXT,
    "brokenRules" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "ResaleApprovedPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleChannelListing" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "channel" "ResaleChannel" NOT NULL,
    "externalId" TEXT,
    "externalUrl" TEXT,
    "publishedPrice" DECIMAL(12,2),
    "status" "ResaleListingStatus" NOT NULL DEFAULT 'BORRADOR',
    "syncMode" "ResaleSyncMode" NOT NULL DEFAULT 'MANUAL',
    "lastCheckedAt" TIMESTAMP(3),
    "needsManualUpdate" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResaleChannelListing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleInquiry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "leadId" TEXT,
    "contactName" TEXT,
    "channel" "ResaleChannel" NOT NULL DEFAULT 'FACEBOOK_MARKETPLACE',
    "status" "ResaleInquiryStatus" NOT NULL DEFAULT 'INTERESADO',
    "note" TEXT,
    "conversationId" TEXT,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResaleInquiry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleOffer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "inquiryId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "ResaleOfferStatus" NOT NULL DEFAULT 'RECIBIDA',
    "belowFloor" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResaleOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleReservation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "inquiryId" TEXT,
    "leadId" TEXT,
    "contactName" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "agreedPrice" DECIMAL(12,2),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "ResaleReservationStatus" NOT NULL DEFAULT 'ACTIVO',
    "releasedAt" TIMESTAMP(3),
    "releaseReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdByType" TEXT NOT NULL DEFAULT 'USUARIO',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResaleReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleSale" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "channel" "ResaleChannel" NOT NULL,
    "leadId" TEXT,
    "inquiryId" TEXT,
    "reservationId" TEXT,
    "sellerUserId" TEXT,
    "paymentMethod" "ResalePaymentMethod" NOT NULL,
    "paymentStatus" "ResalePaymentStatus" NOT NULL DEFAULT 'PENDIENTE',
    "subtotal" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "costTotal" DECIMAL(12,2) NOT NULL,
    "grossProfit" DECIMAL(12,2) NOT NULL,
    "soldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "ResaleSaleStatus" NOT NULL DEFAULT 'CONFIRMADA',
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResaleSale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleSaleItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL,
    "extraCosts" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "lineProfit" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "ResaleSaleItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleMovement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "type" "ResaleMovementType" NOT NULL,
    "onHandDelta" INTEGER NOT NULL DEFAULT 0,
    "reservedDelta" INTEGER NOT NULL DEFAULT 0,
    "refType" TEXT,
    "refId" TEXT,
    "actorId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResaleMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResaleSuggestedReply" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "inquiryId" TEXT,
    "customerOffer" DECIMAL(12,2),
    "body" TEXT NOT NULL,
    "status" "ResaleReplyStatus" NOT NULL,
    "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "generatedBy" TEXT NOT NULL DEFAULT 'PLANTILLA',
    "taskId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResaleSuggestedReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResaleSettings_organizationId_key" ON "ResaleSettings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ResaleCounter_organizationId_key_key" ON "ResaleCounter"("organizationId", "key");

-- CreateIndex
CREATE INDEX "ResaleProduct_organizationId_status_idx" ON "ResaleProduct"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ResaleProduct_organizationId_sku_key" ON "ResaleProduct"("organizationId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "ResaleProduct_organizationId_id_key" ON "ResaleProduct"("organizationId", "id");

-- CreateIndex
CREATE INDEX "ResaleProductPhoto_organizationId_productId_idx" ON "ResaleProductPhoto"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "ResalePriceResearch_organizationId_productId_researchedAt_idx" ON "ResalePriceResearch"("organizationId", "productId", "researchedAt");

-- CreateIndex
CREATE INDEX "ResalePriceEvidence_organizationId_researchId_idx" ON "ResalePriceEvidence"("organizationId", "researchId");

-- CreateIndex
CREATE INDEX "ResaleApprovedPrice_organizationId_productId_approvedAt_idx" ON "ResaleApprovedPrice"("organizationId", "productId", "approvedAt");

-- CreateIndex
CREATE INDEX "ResaleChannelListing_organizationId_productId_idx" ON "ResaleChannelListing"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "ResaleChannelListing_organizationId_needsManualUpdate_idx" ON "ResaleChannelListing"("organizationId", "needsManualUpdate");

-- CreateIndex
CREATE INDEX "ResaleInquiry_organizationId_productId_idx" ON "ResaleInquiry"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "ResaleInquiry_organizationId_status_lastActivityAt_idx" ON "ResaleInquiry"("organizationId", "status", "lastActivityAt");

-- CreateIndex
CREATE INDEX "ResaleOffer_organizationId_productId_idx" ON "ResaleOffer"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "ResaleReservation_organizationId_status_expiresAt_idx" ON "ResaleReservation"("organizationId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "ResaleReservation_organizationId_productId_status_idx" ON "ResaleReservation"("organizationId", "productId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ResaleReservation_organizationId_idempotencyKey_key" ON "ResaleReservation"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "ResaleSale_organizationId_status_soldAt_idx" ON "ResaleSale"("organizationId", "status", "soldAt");

-- CreateIndex
CREATE UNIQUE INDEX "ResaleSale_organizationId_folio_key" ON "ResaleSale"("organizationId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "ResaleSale_organizationId_idempotencyKey_key" ON "ResaleSale"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "ResaleSaleItem_organizationId_productId_idx" ON "ResaleSaleItem"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "ResaleMovement_organizationId_productId_createdAt_idx" ON "ResaleMovement"("organizationId", "productId", "createdAt");

-- CreateIndex
CREATE INDEX "ResaleSuggestedReply_organizationId_productId_createdAt_idx" ON "ResaleSuggestedReply"("organizationId", "productId", "createdAt");

-- AddForeignKey
ALTER TABLE "ResaleSettings" ADD CONSTRAINT "ResaleSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleCounter" ADD CONSTRAINT "ResaleCounter_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleProduct" ADD CONSTRAINT "ResaleProduct_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleProductPhoto" ADD CONSTRAINT "ResaleProductPhoto_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleProductPhoto" ADD CONSTRAINT "ResaleProductPhoto_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResalePriceResearch" ADD CONSTRAINT "ResalePriceResearch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResalePriceResearch" ADD CONSTRAINT "ResalePriceResearch_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResalePriceEvidence" ADD CONSTRAINT "ResalePriceEvidence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResalePriceEvidence" ADD CONSTRAINT "ResalePriceEvidence_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "ResalePriceResearch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleApprovedPrice" ADD CONSTRAINT "ResaleApprovedPrice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleApprovedPrice" ADD CONSTRAINT "ResaleApprovedPrice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleApprovedPrice" ADD CONSTRAINT "ResaleApprovedPrice_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "ResalePriceResearch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleChannelListing" ADD CONSTRAINT "ResaleChannelListing_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleChannelListing" ADD CONSTRAINT "ResaleChannelListing_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleInquiry" ADD CONSTRAINT "ResaleInquiry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleInquiry" ADD CONSTRAINT "ResaleInquiry_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleInquiry" ADD CONSTRAINT "ResaleInquiry_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleOffer" ADD CONSTRAINT "ResaleOffer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleOffer" ADD CONSTRAINT "ResaleOffer_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleOffer" ADD CONSTRAINT "ResaleOffer_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "ResaleInquiry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleReservation" ADD CONSTRAINT "ResaleReservation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleReservation" ADD CONSTRAINT "ResaleReservation_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleReservation" ADD CONSTRAINT "ResaleReservation_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "ResaleInquiry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleReservation" ADD CONSTRAINT "ResaleReservation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleSale" ADD CONSTRAINT "ResaleSale_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleSale" ADD CONSTRAINT "ResaleSale_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleSaleItem" ADD CONSTRAINT "ResaleSaleItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleSaleItem" ADD CONSTRAINT "ResaleSaleItem_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "ResaleSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleSaleItem" ADD CONSTRAINT "ResaleSaleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleMovement" ADD CONSTRAINT "ResaleMovement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleMovement" ADD CONSTRAINT "ResaleMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleSuggestedReply" ADD CONSTRAINT "ResaleSuggestedReply_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleSuggestedReply" ADD CONSTRAINT "ResaleSuggestedReply_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ResaleProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResaleSuggestedReply" ADD CONSTRAINT "ResaleSuggestedReply_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "ResaleInquiry"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Reventa: reglas que la base garantiza aunque el código falle.
-- Un solo precio aprobado vigente por producto (cambiar precio cierra el anterior con supersededAt).
CREATE UNIQUE INDEX "ResaleApprovedPrice_one_current_per_product" ON "ResaleApprovedPrice"("organizationId", "productId") WHERE "supersededAt" IS NULL;
-- Una publicación externa no se vincula dos veces al mismo canal.
CREATE UNIQUE INDEX "ResaleChannelListing_org_channel_externalId" ON "ResaleChannelListing"("organizationId", "channel", "externalId") WHERE "externalId" IS NOT NULL;
-- Existencias nunca negativas y nunca más apartado que existencia: impide vender dos veces la última pieza.
ALTER TABLE "ResaleProduct" ADD CONSTRAINT "ResaleProduct_stock_check" CHECK ("quantityOnHand" >= 0 AND "quantityReserved" >= 0 AND "quantityReserved" <= "quantityOnHand");
ALTER TABLE "ResaleReservation" ADD CONSTRAINT "ResaleReservation_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "ResaleSaleItem" ADD CONSTRAINT "ResaleSaleItem_quantity_check" CHECK ("quantity" > 0);

CREATE UNIQUE INDEX "ResaleSettings_catalogFeedToken_key" ON "ResaleSettings"("catalogFeedToken");
