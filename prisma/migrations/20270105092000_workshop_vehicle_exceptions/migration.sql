ALTER TABLE "WorkshopVehicle" ADD COLUMN "identificacionAlterna" TEXT;
CREATE UNIQUE INDEX "WorkshopVehicle_organizationId_identificacionAlterna_key" ON "WorkshopVehicle"("organizationId", "identificacionAlterna");
ALTER TABLE "WorkshopQuote" ADD COLUMN "sinPlacasMotivo" TEXT, ADD COLUMN "identificacionSinPlacas" TEXT,
  ADD COLUMN "odometroMotivo" TEXT, ADD COLUMN "excepcionPorId" TEXT;
