-- AlterTable
ALTER TABLE "WorkshopQuoteItem" ADD COLUMN     "claveProdServ" TEXT,
ADD COLUMN     "claveUnidad" TEXT,
ADD COLUMN     "objetoImp" TEXT;

-- AlterTable
ALTER TABLE "WorkshopOrderItem" ADD COLUMN     "claveProdServ" TEXT,
ADD COLUMN     "claveUnidad" TEXT,
ADD COLUMN     "objetoImp" TEXT;

-- AlterTable
ALTER TABLE "WorkshopPart" ADD COLUMN     "claveProdServ" TEXT,
ADD COLUMN     "claveUnidad" TEXT,
ADD COLUMN     "objetoImp" TEXT;

-- CreateTable
CREATE TABLE "OrganizationFiscalConfig" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "rfc" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "regimenFiscal" TEXT NOT NULL,
    "cpFiscal" TEXT NOT NULL,
    "serie" TEXT NOT NULL,
    "folioSiguiente" INTEGER NOT NULL DEFAULT 1,
    "pacProvider" TEXT NOT NULL DEFAULT 'FACTURAPI',
    "pacEnvironment" TEXT NOT NULL DEFAULT 'sandbox',
    "providerOrganizationId" TEXT NOT NULL,
    "credentialEnvRef" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT false,
    "defaults" JSONB NOT NULL,
    "csdCerEncrypted" TEXT,
    "csdKeyEncrypted" TEXT,
    "csdPasswordEncrypted" TEXT,
    "csdSerial" TEXT,
    "csdExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationFiscalConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerFiscalData" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "rfc" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "regimenFiscal" TEXT NOT NULL,
    "cpFiscal" TEXT NOT NULL,
    "usoCfdiDefault" TEXT NOT NULL,
    "esDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerFiscalData_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkshopInvoice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fiscalConfigId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "vehicleId" TEXT,
    "workOrderId" TEXT NOT NULL,
    "quoteId" TEXT,
    "tipo" TEXT NOT NULL DEFAULT 'INGRESO',
    "estado" TEXT NOT NULL DEFAULT 'BORRADOR',
    "serie" TEXT NOT NULL,
    "folio" INTEGER NOT NULL,
    "uuid" TEXT,
    "providerId" TEXT,
    "pacProvider" TEXT NOT NULL DEFAULT 'FACTURAPI',
    "metodoPago" TEXT NOT NULL DEFAULT 'PUE',
    "formaPago" TEXT NOT NULL,
    "usoCfdi" TEXT NOT NULL,
    "moneda" TEXT NOT NULL DEFAULT 'MXN',
    "subtotalNeto" DECIMAL(12,2) NOT NULL,
    "descuento" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "iva" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "emisor" JSONB NOT NULL,
    "receptor" JSONB NOT NULL,
    "payload" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "idempotencyKey" TEXT NOT NULL,
    "leaseUntil" TIMESTAMP(3),
    "xmlBytes" BYTEA,
    "pdfBytes" BYTEA,
    "cancelMotivo" TEXT,
    "sustituyeUuid" TEXT,
    "timbradaEn" TIMESTAMP(3),
    "canceladaEn" TIMESTAMP(3),
    "creadoPorId" TEXT NOT NULL,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkshopInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkshopInvoiceItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "concepto" TEXT NOT NULL,
    "claveProdServ" TEXT NOT NULL,
    "claveUnidad" TEXT NOT NULL,
    "cantidad" DECIMAL(12,3) NOT NULL,
    "valorUnitarioNeto" DECIMAL(12,2) NOT NULL,
    "importeNeto" DECIMAL(12,2) NOT NULL,
    "descuento" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "objetoImp" TEXT NOT NULL,
    "ivaImporte" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "WorkshopInvoiceItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkshopInvoiceEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "detalle" JSONB NOT NULL,
    "creadoPorId" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkshopInvoiceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationFiscalConfig_organizationId_id_key" ON "OrganizationFiscalConfig"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationFiscalConfig_organizationId_rfc_key" ON "OrganizationFiscalConfig"("organizationId", "rfc");

-- CreateIndex
CREATE INDEX "CustomerFiscalData_organizationId_customerId_idx" ON "CustomerFiscalData"("organizationId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerFiscalData_organizationId_customerId_rfc_key" ON "CustomerFiscalData"("organizationId", "customerId", "rfc");

-- CreateIndex
CREATE UNIQUE INDEX "WorkshopInvoice_idempotencyKey_key" ON "WorkshopInvoice"("idempotencyKey");

-- CreateIndex
CREATE INDEX "WorkshopInvoice_organizationId_createdAt_idx" ON "WorkshopInvoice"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkshopInvoice_organizationId_id_key" ON "WorkshopInvoice"("organizationId", "id");

-- CreateIndex
CREATE INDEX "WorkshopInvoice_organizationId_workOrderId_idx" ON "WorkshopInvoice"("organizationId", "workOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkshopInvoice_organizationId_fiscalConfigId_serie_folio_key" ON "WorkshopInvoice"("organizationId", "fiscalConfigId", "serie", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "WorkshopInvoice_organizationId_uuid_key" ON "WorkshopInvoice"("organizationId", "uuid");

-- CreateIndex
CREATE INDEX "WorkshopInvoiceItem_organizationId_invoiceId_idx" ON "WorkshopInvoiceItem"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "WorkshopInvoiceEvent_organizationId_invoiceId_fecha_idx" ON "WorkshopInvoiceEvent"("organizationId", "invoiceId", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_organizationId_id_key" ON "Customer"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "OrganizationFiscalConfig" ADD CONSTRAINT "OrganizationFiscalConfig_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerFiscalData" ADD CONSTRAINT "CustomerFiscalData_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerFiscalData" ADD CONSTRAINT "CustomerFiscalData_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "Customer"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopInvoice" ADD CONSTRAINT "WorkshopInvoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopInvoice" ADD CONSTRAINT "WorkshopInvoice_organizationId_fiscalConfigId_fkey" FOREIGN KEY ("organizationId", "fiscalConfigId") REFERENCES "OrganizationFiscalConfig"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopInvoice" ADD CONSTRAINT "WorkshopInvoice_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "Customer"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopInvoice" ADD CONSTRAINT "WorkshopInvoice_organizationId_workOrderId_fkey" FOREIGN KEY ("organizationId", "workOrderId") REFERENCES "WorkshopWorkOrder"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopInvoiceItem" ADD CONSTRAINT "WorkshopInvoiceItem_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "WorkshopInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkshopInvoiceEvent" ADD CONSTRAINT "WorkshopInvoiceEvent_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "WorkshopInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Phase 2A is fail-closed, regardless of malformed manual configuration.
ALTER TABLE "OrganizationFiscalConfig" ADD CONSTRAINT "fiscal_sandbox_only" CHECK ("pacEnvironment" = 'sandbox' AND "pacProvider" = 'FACTURAPI' AND "folioSiguiente" > 0);
ALTER TABLE "WorkshopInvoice" ADD CONSTRAINT "fiscal_income_pue_only" CHECK ("tipo" = 'INGRESO' AND "metodoPago" = 'PUE' AND "moneda" = 'MXN');
ALTER TABLE "WorkshopInvoice" ADD CONSTRAINT "fiscal_state_valid" CHECK ("estado" IN ('BORRADOR','ENVIANDO','INCIERTA','ERROR','TIMBRADA','CANCELACION_PENDIENTE','CANCELADA'));
CREATE UNIQUE INDEX "fiscal_one_default_customer" ON "CustomerFiscalData"("organizationId", "customerId") WHERE "esDefault" = true;

CREATE UNIQUE INDEX "fiscal_one_active_order_invoice" ON "WorkshopInvoice"("organizationId", "workOrderId") WHERE "estado" <> 'CANCELADA';
