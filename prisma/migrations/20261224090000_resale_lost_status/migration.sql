-- Reventa ronda 9: un producto cuya última pieza se perdió o dañó dice «Perdido / dañado» (MERMA), no «Vendido».
UPDATE "ResaleProduct" AS p
SET "status" = 'MERMA', "updatedAt" = NOW()
WHERE p."status" = 'AGOTADO' AND p."quantityOnHand" <= 0 AND p."deletedAt" IS NULL
  AND (
    SELECT m."type"::TEXT FROM "ResaleMovement" m
    WHERE m."productId" = p."id" AND m."onHandDelta" < 0
    ORDER BY m."createdAt" DESC LIMIT 1
  ) = 'MERMA';
