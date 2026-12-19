-- Reventa ronda 6: limpieza única de TODOS los productos (no depende de abrir cada ficha) y restricciones en la base.
-- 1) Junta interesadas repetidas: misma persona en el mismo producto (primero por teléfono normalizado, luego por
--    contacto del CRM). Ofertas, apartados, ventas y respuestas pasan a la que se conserva; la oportunidad repetida
--    de Reventa se borra (sus tareas pasan a la que queda). Cada junta deja auditoría.
-- 2) Llena el teléfono normalizado que falte y corrige «apartado» sin apartado activo.
-- 3) Una oportunidad solo puede seguir a una interesada (índice único) y se borran oportunidades de Reventa
--    repetidas que ya no siguen a nadie.
-- 4) Etapa de cada oportunidad y estado del contacto según el estado real de la interesada.
-- 5) Textos viejos: «café café», «a.m..», «Liberado por la usuaria».

CREATE TEMP TABLE "rv6_inq" ("id" TEXT PRIMARY KEY);
CREATE TEMP TABLE "rv6_lead" ("id" TEXT PRIMARY KEY);

DO $$
DECLARE
  pass INT;
  g RECORD;
  o RECORD;
  keep_row "ResaleInquiry"%ROWTYPE;
  others TEXT[];
  keep_opp TEXT;
  new_status TEXT;
  phone TEXT;
  lead TEXT;
  nm TEXT;
  last_act TIMESTAMP(3);
BEGIN
  FOR pass IN 1..2 LOOP
    FOR g IN
      SELECT x."org", x."prod", x."k", array_agg(x."id" ORDER BY x."active" DESC, x."act" DESC, x."created" DESC) AS "ids"
      FROM (
        SELECT i."id", i."organizationId" AS "org", i."productId" AS "prod",
               CASE WHEN pass = 1 THEN COALESCE(i."contactPhoneKey", l."phoneKey") ELSE i."leadId" END AS "k",
               i."lastActivityAt" AS "act", i."createdAt" AS "created",
               EXISTS (SELECT 1 FROM "ResaleReservation" r WHERE r."inquiryId" = i."id" AND r."status" = 'ACTIVO') AS "active"
        FROM "ResaleInquiry" i
        LEFT JOIN "Lead" l ON l."id" = i."leadId"
      ) x
      WHERE x."k" IS NOT NULL
      GROUP BY x."org", x."prod", x."k"
      HAVING count(*) > 1
    LOOP
      SELECT * INTO keep_row FROM "ResaleInquiry" WHERE "id" = g."ids"[1];
      others := g."ids"[2:array_length(g."ids", 1)];

      UPDATE "ResaleOffer" SET "inquiryId" = keep_row."id" WHERE "inquiryId" = ANY(others);
      UPDATE "ResaleReservation" SET "inquiryId" = keep_row."id" WHERE "inquiryId" = ANY(others);
      UPDATE "ResaleSale" SET "inquiryId" = keep_row."id" WHERE "inquiryId" = ANY(others);
      UPDATE "ResaleSuggestedReply" SET "inquiryId" = keep_row."id" WHERE "inquiryId" = ANY(others);

      keep_opp := keep_row."opportunityId";
      IF keep_opp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Opportunity" WHERE "id" = keep_opp) THEN keep_opp := NULL; END IF;
      FOR o IN
        SELECT q."id", q."opportunityId" AS "opp" FROM "ResaleInquiry" q
        WHERE q."id" = ANY(others) ORDER BY array_position(g."ids", q."id")
      LOOP
        CONTINUE WHEN o."opp" IS NULL OR o."opp" = keep_opp;
        CONTINUE WHEN NOT EXISTS (SELECT 1 FROM "Opportunity" WHERE "id" = o."opp");
        IF keep_opp IS NULL THEN keep_opp := o."opp"; CONTINUE; END IF;
        UPDATE "Task" SET "opportunityId" = keep_opp WHERE "opportunityId" = o."opp";
        DELETE FROM "Opportunity" WHERE "id" = o."opp" AND 'reventa' = ANY("tags");
      END LOOP;

      -- Estado real: apartado activo > compró (venta vigente) > «no compró» si todas lo eran > ofreció > preguntó.
      new_status := CASE
        WHEN EXISTS (SELECT 1 FROM "ResaleReservation" WHERE "inquiryId" = keep_row."id" AND "status" = 'ACTIVO') THEN 'APARTADO'
        WHEN EXISTS (SELECT 1 FROM "ResaleSale" WHERE "inquiryId" = keep_row."id" AND "status" = 'CONFIRMADA') THEN 'VENDIDO'
        WHEN NOT EXISTS (SELECT 1 FROM "ResaleInquiry" WHERE "id" = ANY(g."ids") AND "status" <> 'NO_COMPRO') THEN 'NO_COMPRO'
        WHEN EXISTS (SELECT 1 FROM "ResaleOffer" WHERE "inquiryId" = keep_row."id") THEN 'OFERTO'
        ELSE 'INTERESADO'
      END;

      phone := COALESCE(
        keep_row."contactPhoneKey",
        (SELECT q."contactPhoneKey" FROM "ResaleInquiry" q WHERE q."id" = ANY(others) AND q."contactPhoneKey" IS NOT NULL LIMIT 1),
        (SELECT l."phoneKey" FROM "Lead" l WHERE l."id" = keep_row."leadId")
      );
      -- Nunca chocar con otra fila (fuera del grupo) que ya tenga ese teléfono en el producto.
      IF phone IS NOT NULL AND EXISTS (
        SELECT 1 FROM "ResaleInquiry" q
        WHERE q."organizationId" = g."org" AND q."productId" = g."prod" AND q."contactPhoneKey" = phone AND NOT (q."id" = ANY(g."ids"))
      ) THEN phone := keep_row."contactPhoneKey"; END IF;
      lead := COALESCE(keep_row."leadId", (SELECT q."leadId" FROM "ResaleInquiry" q WHERE q."id" = ANY(others) AND q."leadId" IS NOT NULL LIMIT 1));
      nm := COALESCE(keep_row."contactName", (SELECT q."contactName" FROM "ResaleInquiry" q WHERE q."id" = ANY(others) AND q."contactName" IS NOT NULL LIMIT 1));
      SELECT max("lastActivityAt") INTO last_act FROM "ResaleInquiry" WHERE "id" = ANY(g."ids");

      -- Primero se borran las repetidas (liberan su teléfono en el índice único) y luego se completa la que queda.
      DELETE FROM "ResaleInquiry" WHERE "id" = ANY(others);
      UPDATE "ResaleInquiry"
      SET "status" = new_status::"ResaleInquiryStatus", "opportunityId" = keep_opp, "contactPhoneKey" = phone,
          "leadId" = lead, "contactName" = nm, "lastActivityAt" = last_act, "updatedAt" = NOW()
      WHERE "id" = keep_row."id";

      INSERT INTO "AuditLog" ("id", "organizationId", "action", "resource", "resourceId", "metadata", "createdAt")
      VALUES ('rv6' || md5(random()::TEXT || keep_row."id"), g."org", 'resale.inquiry.merge_duplicates', 'ResaleInquiry', keep_row."id",
              jsonb_build_object('merged', to_jsonb(others), 'source', 'migration_20261222090000', 'by', CASE WHEN pass = 1 THEN 'phone' ELSE 'lead' END),
              NOW());
      INSERT INTO "rv6_inq" VALUES (keep_row."id") ON CONFLICT DO NOTHING;
      IF lead IS NOT NULL THEN INSERT INTO "rv6_lead" VALUES (lead) ON CONFLICT DO NOTHING; END IF;
    END LOOP;
  END LOOP;
END $$;

-- 2) Teléfono normalizado desde el contacto donde falte (ya no hay dos filas con la misma persona y producto).
UPDATE "ResaleInquiry" AS i
SET "contactPhoneKey" = l."phoneKey"
FROM "Lead" AS l
WHERE l."id" = i."leadId" AND i."contactPhoneKey" IS NULL AND l."phoneKey" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "ResaleInquiry" q
    WHERE q."organizationId" = i."organizationId" AND q."productId" = i."productId" AND q."contactPhoneKey" = l."phoneKey"
  );

-- «Apartado» sin apartado activo regresa a «ofreció» o «interesado».
WITH fixed AS (
  UPDATE "ResaleInquiry" AS i
  SET "status" = (CASE WHEN EXISTS (SELECT 1 FROM "ResaleOffer" f WHERE f."inquiryId" = i."id") THEN 'OFERTO' ELSE 'INTERESADO' END)::"ResaleInquiryStatus",
      "updatedAt" = NOW()
  WHERE i."status" = 'APARTADO'
    AND NOT EXISTS (SELECT 1 FROM "ResaleReservation" r WHERE r."inquiryId" = i."id" AND r."status" = 'ACTIVO')
  RETURNING i."id", i."leadId"
), a AS (INSERT INTO "rv6_inq" SELECT "id" FROM fixed ON CONFLICT DO NOTHING)
INSERT INTO "rv6_lead" SELECT DISTINCT "leadId" FROM fixed WHERE "leadId" IS NOT NULL ON CONFLICT DO NOTHING;

-- 3) Una oportunidad sigue a una sola interesada: si dos la comparten, se queda con la más reciente.
UPDATE "ResaleInquiry" AS i
SET "opportunityId" = NULL, "updatedAt" = NOW()
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "opportunityId" ORDER BY "lastActivityAt" DESC, "id") AS "rn"
  FROM "ResaleInquiry" WHERE "opportunityId" IS NOT NULL
) AS x
WHERE x."id" = i."id" AND x."rn" > 1;

CREATE UNIQUE INDEX "ResaleInquiry_opportunityId_key"
  ON "ResaleInquiry" ("opportunityId")
  WHERE "opportunityId" IS NOT NULL;

-- Oportunidades de Reventa repetidas que ya no siguen a nadie (misma persona y mismo producto que una que sí):
-- sus tareas pasan a la que se queda y se borran.
CREATE TEMP TABLE "rv6_orphan" AS
SELECT o."id" AS "orphan", o."leadId" AS "lead",
  (SELECT q."opportunityId" FROM "ResaleInquiry" q JOIN "Opportunity" o2 ON o2."id" = q."opportunityId"
   WHERE q."organizationId" = o."organizationId" AND q."leadId" = o."leadId" AND o2."title" = o."title"
   ORDER BY q."lastActivityAt" DESC LIMIT 1) AS "target"
FROM "Opportunity" o
WHERE 'reventa' = ANY(o."tags")
  AND NOT EXISTS (SELECT 1 FROM "ResaleInquiry" q WHERE q."opportunityId" = o."id");
DELETE FROM "rv6_orphan" WHERE "target" IS NULL;
UPDATE "Task" AS t SET "opportunityId" = r."target" FROM "rv6_orphan" r WHERE t."opportunityId" = r."orphan";
DELETE FROM "Opportunity" AS o USING "rv6_orphan" r WHERE o."id" = r."orphan";
INSERT INTO "rv6_lead" SELECT DISTINCT "lead" FROM "rv6_orphan" ON CONFLICT DO NOTHING;

-- 4) Etapa según el estado real (interesado → Contactado · ofreció → Calificado · apartó → Propuesta · compró →
--    Ganado · no compró → Perdido), dentro del mismo embudo de la oportunidad. Solo si existe esa etapa.
WITH want AS (
  SELECT i."opportunityId" AS "opp",
    CASE i."status"::TEXT WHEN 'INTERESADO' THEN 'CONTACTED' WHEN 'OFERTO' THEN 'QUALIFIED' WHEN 'APARTADO' THEN 'PROPOSAL' WHEN 'VENDIDO' THEN 'WON' ELSE 'LOST' END AS "target"
  FROM "ResaleInquiry" i
  WHERE i."opportunityId" IS NOT NULL AND i."leadId" IS NOT NULL
), pick AS (
  SELECT w."opp", w."target",
    (SELECT s."id" FROM "PipelineStage" s
     WHERE s."pipelineId" = cur."pipelineId"
       AND ((w."target" = 'WON' AND s."isWon") OR (w."target" = 'LOST' AND s."isLost")
            OR (w."target" NOT IN ('WON', 'LOST') AND s."leadStatus"::TEXT = w."target" AND NOT s."isWon" AND NOT s."isLost"))
     ORDER BY s."order" LIMIT 1) AS "stage"
  FROM want w
  JOIN "Opportunity" o ON o."id" = w."opp"
  JOIN "PipelineStage" cur ON cur."id" = o."pipelineStageId"
), moved AS (
  UPDATE "Opportunity" AS o
  SET "pipelineStageId" = p."stage",
      "closedAt" = CASE WHEN p."target" IN ('WON', 'LOST') THEN COALESCE(o."closedAt", NOW()) ELSE NULL END,
      "updatedAt" = NOW()
  FROM pick p
  WHERE o."id" = p."opp" AND p."stage" IS NOT NULL AND o."pipelineStageId" <> p."stage"
  RETURNING o."leadId"
)
INSERT INTO "rv6_lead" SELECT DISTINCT "leadId" FROM moved ON CONFLICT DO NOTHING;

-- Estado del contacto = el de sus oportunidades: ganado si alguna está ganada; si no, la etapa abierta más avanzada;
-- perdido si todas están perdidas.
UPDATE "Lead" AS l
SET "status" = x."st"::"LeadStatus", "updatedAt" = NOW()
FROM (
  SELECT o."leadId",
    CASE
      WHEN bool_or(s."isWon") THEN 'WON'
      WHEN bool_and(s."isLost") THEN 'LOST'
      ELSE (array_agg(s."leadStatus"::TEXT ORDER BY s."order" DESC) FILTER (WHERE NOT s."isLost"))[1]
    END AS "st"
  FROM "Opportunity" o
  JOIN "PipelineStage" s ON s."id" = o."pipelineStageId"
  WHERE o."leadId" IN (SELECT "id" FROM "rv6_lead")
  GROUP BY o."leadId"
) AS x
WHERE l."id" = x."leadId" AND x."st" IS NOT NULL AND l."status"::TEXT <> x."st";

-- 5) Textos viejos.
UPDATE "ResaleProduct"
SET "listingDescription" = regexp_replace("listingDescription", '(^|\s)([^\s.,;:!?]+)(\s+\2)+(?=[\s.,;:!?]|$)', '\1\2', 'gi'), "updatedAt" = NOW()
WHERE "listingDescription" IS NOT NULL
  AND "listingDescription" <> regexp_replace("listingDescription", '(^|\s)([^\s.,;:!?]+)(\s+\2)+(?=[\s.,;:!?]|$)', '\1\2', 'gi');

UPDATE "Note" SET "content" = replace("content", 'm..', 'm.') WHERE "content" LIKE 'Reventa:%' AND "content" LIKE '%m..%';
UPDATE "Task" SET "description" = replace("description", 'm..', 'm.'), "updatedAt" = NOW() WHERE "title" LIKE 'Reventa:%' AND "description" LIKE '%m..%';
UPDATE "ResaleSuggestedReply" SET "body" = replace("body", 'm.. ', 'm. ') WHERE "body" LIKE '%m.. %';

UPDATE "Note" SET "content" = replace("content", 'Liberado por la usuaria', 'lo liberaste tú porque no vino') WHERE "content" LIKE '%Liberado por la usuaria%';
UPDATE "ResaleReservation" SET "releaseReason" = 'lo liberaste tú porque no vino' WHERE "releaseReason" = 'Liberado por la usuaria';
UPDATE "ResaleMovement" SET "note" = 'lo liberaste tú porque no vino' WHERE "note" = 'Liberado por la usuaria';

DROP TABLE "rv6_orphan";
DROP TABLE "rv6_inq";
DROP TABLE "rv6_lead";
