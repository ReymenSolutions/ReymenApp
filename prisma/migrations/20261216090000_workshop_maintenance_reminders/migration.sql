-- CreateTable
CREATE TABLE "WorkshopReminderConsent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'whatsapp',
    "granted" BOOLEAN NOT NULL,
    "source" TEXT NOT NULL,
    "textVersion" TEXT,
    "grantedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkshopReminderConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkshopReminderLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "baseKey" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "providerMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkshopReminderLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkshopReminderConsent_organizationId_customerId_key" ON "WorkshopReminderConsent"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "WorkshopReminderLog_organizationId_baseKey_idx" ON "WorkshopReminderLog"("organizationId", "baseKey");

-- CreateIndex
CREATE INDEX "WorkshopReminderLog_organizationId_vehicleId_createdAt_idx" ON "WorkshopReminderLog"("organizationId", "vehicleId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkshopReminderLog_organizationId_idempotencyKey_key" ON "WorkshopReminderLog"("organizationId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "WorkshopReminderConsent" ADD CONSTRAINT "WorkshopReminderConsent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopReminderConsent" ADD CONSTRAINT "WorkshopReminderConsent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopReminderLog" ADD CONSTRAINT "WorkshopReminderLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopReminderLog" ADD CONSTRAINT "WorkshopReminderLog_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "WorkshopVehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopReminderLog" ADD CONSTRAINT "WorkshopReminderLog_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Listas de cotizaciones y órdenes ordenadas por fecha.
CREATE INDEX "WorkshopQuote_organizationId_createdAt_idx" ON "WorkshopQuote"("organizationId", "createdAt");

CREATE INDEX "WorkshopWorkOrder_organizationId_createdAt_idx" ON "WorkshopWorkOrder"("organizationId", "createdAt");
