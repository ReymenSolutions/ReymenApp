ALTER TABLE "WorkshopSettings" ADD COLUMN "festivosAbiertos" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "WorkshopSettings" ADD COLUMN "direccion" TEXT;
ALTER TABLE "WorkshopSettings" ADD COLUMN "avisosApagados" TEXT[] DEFAULT ARRAY[]::TEXT[];
-- El taller está en Monterrey; venía con la zona de fábrica. Es la misma hora, solo cambia el nombre que se muestra.
UPDATE "Organization" SET "timezone" = 'America/Monterrey' WHERE "slug" = 'taller-wolf' AND "timezone" = 'America/Mexico_City';
-- Etapas de fábrica con nombre de taller. Solo cambia el nombre visible, y solo donde nadie lo había cambiado: ninguna oportunidad se mueve.
UPDATE "PipelineStage" s SET "name" = n.nuevo
FROM (VALUES ('Contactado', 'Por cotizar'), ('Calificado', 'Diagnóstico'), ('Propuesta', 'Cotizado'), ('Ganado', 'Entregado'), ('Perdido', 'No autorizó')) AS n(viejo, nuevo), "Organization" o
WHERE o."id" = s."organizationId" AND o."slug" = 'taller-wolf' AND s."name" = n.viejo;
