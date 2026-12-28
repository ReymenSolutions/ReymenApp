-- Teléfono con el que se pidió cada cita, para el tope por número. Solo agrega.
ALTER TABLE "AppointmentRequest" ADD COLUMN "phoneKey" TEXT;

-- Las que ya existen toman el de su contacto, que es lo que se contaba hasta ahora.
UPDATE "AppointmentRequest" r SET "phoneKey" = l."phoneKey"
FROM "Appointment" a JOIN "Lead" l ON l."id" = a."leadId"
WHERE a."id" = r."appointmentId";

CREATE INDEX "AppointmentRequest_organizationId_phoneKey_createdAt_idx" ON "AppointmentRequest"("organizationId", "phoneKey", "createdAt");
