ALTER TABLE "ResaleProduct" ADD COLUMN "initialPhotoHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
