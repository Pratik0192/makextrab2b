CREATE TYPE "CustomerSource" AS ENUM ('LEAD', 'MANUAL');

ALTER TABLE "Customer"
ADD COLUMN "source" "CustomerSource" NOT NULL DEFAULT 'MANUAL';

-- Preserve the provenance of customers that already came through CRM conversion.
UPDATE "Customer"
SET "source" = 'LEAD'
WHERE "convertedFromLeadId" IS NOT NULL;
