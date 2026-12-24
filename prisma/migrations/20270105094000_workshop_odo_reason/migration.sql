ALTER TABLE "WorkshopWorkOrder"
  ADD COLUMN "odometroIlegible" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "motivoOdometro" TEXT,
  ADD CONSTRAINT "workshop_arrival_mileage" CHECK (
    ("kilometrajeIngreso" IS NOT NULL AND NOT "odometroIlegible" AND "motivoOdometro" IS NULL)
    OR ("kilometrajeIngreso" IS NULL AND "odometroIlegible" AND "motivoOdometro" IS NOT NULL AND length(trim("motivoOdometro")) >= 3)
  ) NOT VALID;
