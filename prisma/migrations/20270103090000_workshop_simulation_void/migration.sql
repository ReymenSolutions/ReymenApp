ALTER TABLE "WorkshopFiscalSimulation"
    ADD COLUMN "voidedAt" TIMESTAMP(3),
    ADD COLUMN "voidedById" TEXT,
    ADD COLUMN "voidReason" TEXT,
    ADD CONSTRAINT "workshop_simulation_void_audit" CHECK (
        ("voidedAt" IS NULL AND "voidedById" IS NULL AND "voidReason" IS NULL)
        OR ("voidedAt" IS NOT NULL AND "voidedById" IS NOT NULL AND "voidReason" IS NOT NULL AND length(trim("voidReason")) >= 10)
    );
