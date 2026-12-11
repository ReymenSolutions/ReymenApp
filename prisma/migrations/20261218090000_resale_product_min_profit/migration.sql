-- Reventa: ganancia mínima por producto (opcional). Si es NULL se usa la general de ResaleSettings.
ALTER TABLE "ResaleProduct" ADD COLUMN "minProfitMxn" DECIMAL(12,2);
