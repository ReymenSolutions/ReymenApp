-- Teléfono público y días cerrados del taller. Solo agrega columnas.
ALTER TABLE "WorkshopSettings" ADD COLUMN "telefono" TEXT;
ALTER TABLE "WorkshopSettings" ADD COLUMN "diasCerrados" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
-- Duración estimada de cada servicio, en minutos. Vacía hasta que el taller la capture.
ALTER TABLE "WorkshopService" ADD COLUMN "duracionMin" INTEGER;
