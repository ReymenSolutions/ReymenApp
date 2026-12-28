-- Citas que requieren autorización. Solo agrega: no cambia citas existentes ni a otros negocios.
ALTER TYPE "AppointmentStatus" ADD VALUE 'PENDING_APPROVAL' BEFORE 'SCHEDULED';

CREATE TYPE "AppointmentRequestStatus" AS ENUM ('PENDING', 'PROPOSED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED');

CREATE TABLE "AppointmentRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "conversationId" TEXT,
    "requesterHandle" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "lang" TEXT NOT NULL DEFAULT 'es',
    "status" "AppointmentRequestStatus" NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 1,
    "reviewDueAt" TIMESTAMP(3) NOT NULL,
    "reviewNoticeAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "whatsappConsentAt" TIMESTAMP(3),
    "whatsappConsentVersion" TEXT,
    "whatsappConsentPhone" TEXT,
    "whatsappRevokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppointmentRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AppointmentRequest_appointmentId_key" ON "AppointmentRequest"("appointmentId");
CREATE UNIQUE INDEX "AppointmentRequest_organizationId_requestKey_key" ON "AppointmentRequest"("organizationId", "requestKey");
CREATE INDEX "AppointmentRequest_organizationId_status_idx" ON "AppointmentRequest"("organizationId", "status");
CREATE INDEX "AppointmentRequest_organizationId_requesterHandle_idx" ON "AppointmentRequest"("organizationId", "requesterHandle");
CREATE INDEX "AppointmentRequest_status_reviewDueAt_idx" ON "AppointmentRequest"("status", "reviewDueAt");
CREATE INDEX "AppointmentRequest_conversationId_idx" ON "AppointmentRequest"("conversationId");

ALTER TABLE "AppointmentRequest" ADD CONSTRAINT "AppointmentRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AppointmentRequest" ADD CONSTRAINT "AppointmentRequest_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AppointmentRequest" ADD CONSTRAINT "AppointmentRequest_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
