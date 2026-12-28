ALTER TABLE "WorkshopQuote" ADD COLUMN "cerradaEn" TIMESTAMP(3), ADD COLUMN "cierreMotivo" TEXT;
ALTER TABLE "WorkshopWorkOrder" ADD COLUMN "canceladaEn" TIMESTAMP(3), ADD COLUMN "cancelacionMotivo" TEXT, ADD COLUMN "importeAcordadoCancelacion" DECIMAL(12,2);
ALTER TABLE "WorkshopWorkOrder" ADD COLUMN "cancelRequestKey" TEXT, ADD COLUMN "cancelFingerprint" TEXT;
