-- CreateTable
CREATE TABLE "WorkshopFiscalSimulation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fiscalConfigId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "operationKey" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "creadoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkshopFiscalSimulation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkshopFiscalLink" (
    "organizationId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "simulationId" TEXT NOT NULL,

    CONSTRAINT "WorkshopFiscalLink_pkey" PRIMARY KEY ("organizationId","workOrderId","simulationId")
);

-- CreateIndex
CREATE INDEX "WorkshopFiscalSimulation_organizationId_createdAt_idx" ON "WorkshopFiscalSimulation"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkshopFiscalSimulation_organizationId_id_key" ON "WorkshopFiscalSimulation"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WorkshopFiscalSimulation_organizationId_operationKey_key" ON "WorkshopFiscalSimulation"("organizationId", "operationKey");

-- AddForeignKey
ALTER TABLE "WorkshopFiscalSimulation" ADD CONSTRAINT "WorkshopFiscalSimulation_organizationId_fiscalConfigId_fkey" FOREIGN KEY ("organizationId", "fiscalConfigId") REFERENCES "OrganizationFiscalConfig"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopFiscalLink" ADD CONSTRAINT "WorkshopFiscalLink_organizationId_simulationId_fkey" FOREIGN KEY ("organizationId", "simulationId") REFERENCES "WorkshopFiscalSimulation"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopFiscalLink" ADD CONSTRAINT "WorkshopFiscalLink_organizationId_workOrderId_fkey" FOREIGN KEY ("organizationId", "workOrderId") REFERENCES "WorkshopWorkOrder"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
