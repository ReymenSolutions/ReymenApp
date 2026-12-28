ALTER TABLE "ResaleOffer" ADD COLUMN "agreedPrice" DECIMAL(12,2);

-- Preserve the amount quoted by the previous above-list template.
UPDATE "ResaleOffer" AS offer
SET "agreedPrice" = REPLACE(SUBSTRING(reply.body FROM '^Gracias\. Está en \$([0-9,]+(?:\.[0-9]{1,2})?)'), ',', '')::DECIMAL(12,2)
FROM "ResaleSuggestedReply" AS reply
WHERE reply."organizationId" = offer."organizationId"
  AND reply."productId" = offer."productId"
  AND reply."inquiryId" = offer."inquiryId"
  AND reply."customerOffer" = offer.amount
  AND reply."createdAt" = offer."createdAt"
  AND reply.kind = 'ACEPTAR'
  AND reply.status = 'LISTA'
  AND reply.body LIKE 'Gracias. Está en $%';
