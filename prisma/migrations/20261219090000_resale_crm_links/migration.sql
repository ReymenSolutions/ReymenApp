-- Reventa ↔ CRM: oportunidad por interesado y tareas de apartado/oferta (todas opcionales, aditivas).
ALTER TABLE "ResaleInquiry" ADD COLUMN "opportunityId" TEXT;
ALTER TABLE "ResaleReservation" ADD COLUMN "taskId" TEXT;
ALTER TABLE "ResaleOffer" ADD COLUMN "taskId" TEXT;
