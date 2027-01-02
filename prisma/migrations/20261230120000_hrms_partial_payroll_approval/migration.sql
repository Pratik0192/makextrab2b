ALTER TABLE "PayrollItem"
ADD COLUMN "approvedById" UUID,
ADD COLUMN "approvedAt" TIMESTAMP(3);

ALTER TABLE "PayrollItem"
ADD CONSTRAINT "PayrollItem_approvedById_fkey"
FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "PayrollItem_approvedById_idx" ON "PayrollItem"("approvedById");
