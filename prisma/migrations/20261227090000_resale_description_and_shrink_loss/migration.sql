ALTER TABLE "ResaleMovement" ADD COLUMN "lossAmount" DECIMAL(18,2);

UPDATE "ResaleMovement" AS movement
SET "lossAmount" = (COALESCE(product."unitCost", 0) + product."extraCosts") * ABS(movement."onHandDelta")
FROM "ResaleProduct" AS product
WHERE movement."productId" = product.id AND movement.type = 'MERMA';

-- Recover older Marketplace-only descriptions when the product has no description.
-- Strip the previously rendered price so the current price is always composed at read time.
UPDATE "ResaleProduct"
SET description = NULLIF(BTRIM(REGEXP_REPLACE("listingDescription",
  '(precio:[[:space:]]*|solo[[:space:]]+|[[:space:]]a[[:space:]]+)?\$[[:space:]]*[0-9][0-9,]*(\.[0-9]{1,2})?([[:space:]]*MXN)?\.?',
  '', 'gi')), '')
WHERE "listingDescription" IS NOT NULL AND COALESCE(BTRIM(description), '') = '';
