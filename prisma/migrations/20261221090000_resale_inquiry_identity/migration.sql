-- Reventa ronda 5: identidad única de la interesada y anticipo del apartado.

-- Teléfono normalizado en la interesada y anticipo en el apartado.
ALTER TABLE "ResaleInquiry" ADD COLUMN "contactPhoneKey" TEXT;
ALTER TABLE "ResaleReservation" ADD COLUMN "depositMxn" DECIMAL(12,2);

-- Se llena desde el contacto del CRM, UNA fila por negocio + producto + teléfono (la del apartado activo o la más
-- reciente). Las demás filas repetidas de datos viejos se quedan sin llave y la app las junta al abrir la ficha.
UPDATE "ResaleInquiry" AS i
SET "contactPhoneKey" = x."pk"
FROM (
  SELECT DISTINCT ON (q."organizationId", q."productId", l."phoneKey") q."id", l."phoneKey" AS "pk"
  FROM "ResaleInquiry" AS q
  JOIN "Lead" AS l ON l."id" = q."leadId"
  WHERE l."phoneKey" IS NOT NULL
  ORDER BY q."organizationId", q."productId", l."phoneKey", (q."status" = 'APARTADO') DESC, q."lastActivityAt" DESC
) AS x
WHERE i."id" = x."id";

-- Restricción: la misma persona (mismo teléfono) no puede quedar dos veces en el mismo producto.
CREATE UNIQUE INDEX "ResaleInquiry_org_product_phone_key"
  ON "ResaleInquiry" ("organizationId", "productId", "contactPhoneKey")
  WHERE "contactPhoneKey" IS NOT NULL;
