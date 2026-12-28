-- Reventa ronda 3: productos que se quedaron sin portada (se borró la primera foto) vuelven a tener una:
-- la primera foto que quede. Solo datos; no cambia el esquema.
UPDATE "ResaleProductPhoto" AS p
SET "isCover" = true
WHERE p."id" IN (
  SELECT DISTINCT ON (x."productId") x."id"
  FROM "ResaleProductPhoto" AS x
  WHERE NOT EXISTS (
    SELECT 1 FROM "ResaleProductPhoto" AS y WHERE y."productId" = x."productId" AND y."isCover" = true
  )
  ORDER BY x."productId", x."sortOrder", x."createdAt"
);

-- Publicaciones marcadas vendidas de productos que vuelven a tener piezas libres (ventas deshechas antes de la
-- ronda 2): se marcan para que la usuaria las reactive en Facebook («Ya la reactivé»).
UPDATE "ResaleChannelListing" AS l
SET "needsManualUpdate" = true
FROM "ResaleProduct" AS p
WHERE l."productId" = p."id"
  AND l."status" = 'VENDIDA'
  AND p."deletedAt" IS NULL
  AND p."quantityOnHand" - p."quantityReserved" > 0;

-- Tareas de cobro de apartado duplicadas (de antes de la ronda 2): queda abierta solo la más reciente.
UPDATE "Task" AS t
SET "status" = 'CANCELLED'
WHERE t."status" = 'OPEN'
  AND t."title" LIKE 'Reventa: cobrar y entregar%'
  AND EXISTS (
    SELECT 1 FROM "Task" AS n
    WHERE n."organizationId" = t."organizationId"
      AND n."leadId" IS NOT DISTINCT FROM t."leadId"
      AND n."title" = t."title"
      AND n."status" = 'OPEN'
      AND n."createdAt" > t."createdAt"
  );
