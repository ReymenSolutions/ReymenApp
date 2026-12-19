-- Reventa ronda 11: llave del alta para que un doble toque o reintento no cree dos productos.
ALTER TABLE "ResaleProduct" ADD COLUMN "createKey" TEXT;
CREATE UNIQUE INDEX "ResaleProduct_organizationId_createKey_key" ON "ResaleProduct"("organizationId", "createKey");
