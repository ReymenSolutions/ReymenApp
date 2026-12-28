ALTER TABLE "WorkshopSettings" ADD COLUMN "cajaAbiertaEn" TIMESTAMP(3), ADD COLUMN "cajaCerradaEn" TIMESTAMP(3);
ALTER TABLE "WorkshopWorkOrder" ADD COLUMN "listaEn" TIMESTAMP(3);

UPDATE "WorkshopWorkOrder" o
SET "listaEn" = history.ready_at
FROM (
  SELECT "organizationId", "resourceId", MAX("createdAt") AS ready_at
  FROM "AuditLog"
  WHERE action = 'workshop.order.advance'
    AND resource = 'WorkshopWorkOrder'
    AND metadata->>'estado' = 'LISTA_PARA_ENTREGA'
  GROUP BY "organizationId", "resourceId"
) history
WHERE o."organizationId" = history."organizationId" AND o.id = history."resourceId"
  AND o.estado = 'LISTA_PARA_ENTREGA';
