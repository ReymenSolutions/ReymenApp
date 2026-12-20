ALTER TABLE "WorkshopQuote" ADD COLUMN "creationKey" TEXT, ADD COLUMN "creationHash" TEXT, ADD COLUMN "creadoPorId" TEXT;
CREATE UNIQUE INDEX "WorkshopQuote_organizationId_creationKey_key" ON "WorkshopQuote"("organizationId", "creationKey");
