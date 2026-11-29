
-- Nullable unique key allows clients to safely retry direct dispatch requests.
-- Existing dispatch records remain unchanged and can keep NULL values.

ALTER TABLE "Dispatch"
ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "Dispatch_idempotencyKey_key"
ON "Dispatch"("idempotencyKey");
