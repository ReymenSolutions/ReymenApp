-- Increment on every write, including raw inventory updates and automated state changes.
CREATE FUNCTION bump_resale_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  RETURN NEW;
END;
$$;

ALTER TABLE "ResaleProduct" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER "ResaleProduct_version" BEFORE UPDATE ON "ResaleProduct"
FOR EACH ROW EXECUTE FUNCTION bump_resale_version();

ALTER TABLE "ResaleInquiry" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER "ResaleInquiry_version" BEFORE UPDATE ON "ResaleInquiry"
FOR EACH ROW EXECUTE FUNCTION bump_resale_version();

ALTER TABLE "ResaleSale" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER "ResaleSale_version" BEFORE UPDATE ON "ResaleSale"
FOR EACH ROW EXECUTE FUNCTION bump_resale_version();
