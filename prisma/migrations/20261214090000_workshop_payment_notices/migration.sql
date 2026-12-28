ALTER TABLE "WorkshopWorkOrder" ADD COLUMN "remindAfter" TIMESTAMP(3);
CREATE UNIQUE INDEX "WorkshopWorkOrder_organizationId_id_key" ON "WorkshopWorkOrder" ("organizationId","id");
CREATE TABLE "WorkshopPaymentNotice" (
  "id" TEXT PRIMARY KEY, "organizationId" TEXT NOT NULL, "orderId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL, "amount" DECIMAL(12,2) NOT NULL CHECK ("amount" > 0),
  "advance" BOOLEAN NOT NULL, "method" "WorkshopPaymentMethod" NOT NULL, "reportedById" TEXT NOT NULL,
  "reviewedById" TEXT, "reviewedAt" TIMESTAMP(3), "confirmed" BOOLEAN,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId","orderId") REFERENCES "WorkshopWorkOrder" ("organizationId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "WorkshopPaymentNotice_organizationId_requestKey_key" ON "WorkshopPaymentNotice" ("organizationId","requestKey");
CREATE INDEX "WorkshopPaymentNotice_organizationId_orderId_reviewedAt_idx" ON "WorkshopPaymentNotice" ("organizationId","orderId","reviewedAt");
