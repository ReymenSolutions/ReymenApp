-- Avisos de citas por WhatsApp: bajas por número, envíos reservados y teléfono de cada solicitud. Solo agrega.
ALTER TABLE "AppointmentRequest" ADD COLUMN "requesterName" TEXT;
ALTER TABLE "AppointmentRequest" ADD COLUMN "requesterPhone" TEXT;

CREATE TYPE "AppointmentNoticeStatus" AS ENUM ('SENDING', 'SENT', 'UNCERTAIN', 'REJECTED');

CREATE TABLE "AppointmentNotice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "status" "AppointmentNoticeStatus" NOT NULL DEFAULT 'SENDING',
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "detail" TEXT,
    "claimedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppointmentNotice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AppointmentNotice_organizationId_dedupeKey_key" ON "AppointmentNotice"("organizationId", "dedupeKey");
CREATE INDEX "AppointmentNotice_organizationId_status_claimedAt_idx" ON "AppointmentNotice"("organizationId", "status", "claimedAt");
CREATE INDEX "AppointmentNotice_requestId_idx" ON "AppointmentNotice"("requestId");
ALTER TABLE "AppointmentNotice" ADD CONSTRAINT "AppointmentNotice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AppointmentNotice" ADD CONSTRAINT "AppointmentNotice_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "AppointmentRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "WhatsappOptOut" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "phoneKey" TEXT NOT NULL,
    "optedOutAt" TIMESTAMP(3) NOT NULL,
    "liftedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsappOptOut_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsappOptOut_organizationId_phoneKey_key" ON "WhatsappOptOut"("organizationId", "phoneKey");
ALTER TABLE "WhatsappOptOut" ADD CONSTRAINT "WhatsappOptOut_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
