-- Add-only extension for Chapter 10. Existing Chapter 9 payroll records and values are preserved.
ALTER TYPE "PayrollPreparationStatus" ADD VALUE IF NOT EXISTS 'FINALISED';
ALTER TYPE "PayrollPreparationStatus" ADD VALUE IF NOT EXISTS 'PAID';

CREATE TYPE "PayrollItemPaymentStatus" AS ENUM ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'NOT_PAYABLE');
CREATE TYPE "PayrollPaymentMethod" AS ENUM ('BANK_TRANSFER', 'UPI', 'CASH', 'CHEQUE', 'OTHER');
CREATE TYPE "PayrollPaymentStatus" AS ENUM ('CONFIRMED');
CREATE TYPE "PayrollPaymentReversalCategory" AS ENUM ('RECORDING_ERROR', 'PAYMENT_FAILED', 'EXTERNAL_REVERSAL');
CREATE TYPE "PayrollAdjustmentStatus" AS ENUM ('APPROVED', 'PENDING', 'REJECTED', 'CANCELLED');

ALTER TABLE "PayrollPreparation"
  ADD COLUMN "finalisedById" UUID,
  ADD COLUMN "finalisedAt" TIMESTAMP(3),
  ADD COLUMN "finalisedCalculationVersion" INTEGER,
  ADD COLUMN "statutoryReviewReason" TEXT,
  ADD COLUMN "statutoryReviewedAt" TIMESTAMP(3),
  ADD COLUMN "statutoryReviewedById" UUID,
  ADD COLUMN "totalFinalisedPayable" DECIMAL(16,2) NOT NULL DEFAULT 0,
  ADD COLUMN "totalEffectivePaid" DECIMAL(16,2) NOT NULL DEFAULT 0,
  ADD COLUMN "totalOutstanding" DECIMAL(16,2) NOT NULL DEFAULT 0,
  ADD COLUMN "totalReversed" DECIMAL(16,2) NOT NULL DEFAULT 0;

ALTER TABLE "PayrollItem"
  ADD COLUMN "finalisedPayableSalary" DECIMAL(16,2),
  ADD COLUMN "finalisedSnapshot" JSONB,
  ADD COLUMN "finalisedAt" TIMESTAMP(3),
  ADD COLUMN "finalisedCalculationVersion" INTEGER,
  ADD COLUMN "paymentStatus" "PayrollItemPaymentStatus" NOT NULL DEFAULT 'UNPAID';

ALTER TABLE "PayrollAdjustment"
  ADD COLUMN "status" "PayrollAdjustmentStatus" NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN "postFinalisation" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "reviewedById" UUID,
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "reviewReason" TEXT;

CREATE TABLE "PayrollPaymentPermission" (
  "id" TEXT NOT NULL,
  "userId" UUID NOT NULL,
  "grantedById" UUID NOT NULL,
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokedReason" TEXT,
  "revokedById" UUID,
  "reason" TEXT NOT NULL,
  CONSTRAINT "PayrollPaymentPermission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollPayment" (
  "id" TEXT NOT NULL,
  "preparationId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "amount" DECIMAL(16,2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
  "paymentDate" DATE NOT NULL,
  "method" "PayrollPaymentMethod" NOT NULL,
  "status" "PayrollPaymentStatus" NOT NULL DEFAULT 'CONFIRMED',
  "paymentReference" TEXT NOT NULL,
  "transactionReference" TEXT,
  "remarks" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "recordedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PayrollPayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PayrollPayment_amount_positive_check" CHECK ("amount" > 0),
  CONSTRAINT "PayrollPayment_reference_nonempty_check" CHECK (length(trim("paymentReference")) > 0)
);

CREATE TABLE "PayrollPaymentReversal" (
  "id" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "preparationId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "amount" DECIMAL(16,2) NOT NULL,
  "category" "PayrollPaymentReversalCategory" NOT NULL,
  "reason" TEXT NOT NULL,
  "effectiveDate" DATE NOT NULL,
  "externalReference" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "authorizedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PayrollPaymentReversal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PayrollPaymentReversal_amount_positive_check" CHECK ("amount" > 0)
);

CREATE INDEX "PayrollPaymentPermission_userId_revokedAt_grantedAt_idx" ON "PayrollPaymentPermission"("userId", "revokedAt", "grantedAt");
CREATE UNIQUE INDEX "PayrollPayment_idempotencyKey_key" ON "PayrollPayment"("idempotencyKey");
CREATE INDEX "PayrollPayment_preparationId_paymentDate_idx" ON "PayrollPayment"("preparationId", "paymentDate");
CREATE INDEX "PayrollPayment_employeeId_paymentDate_idx" ON "PayrollPayment"("employeeId", "paymentDate");
CREATE INDEX "PayrollPayment_itemId_createdAt_idx" ON "PayrollPayment"("itemId", "createdAt");
CREATE INDEX "PayrollPayment_paymentReference_idx" ON "PayrollPayment"("paymentReference");
CREATE UNIQUE INDEX "PayrollPaymentReversal_paymentId_key" ON "PayrollPaymentReversal"("paymentId");
CREATE UNIQUE INDEX "PayrollPaymentReversal_idempotencyKey_key" ON "PayrollPaymentReversal"("idempotencyKey");
CREATE INDEX "PayrollPaymentReversal_preparationId_effectiveDate_idx" ON "PayrollPaymentReversal"("preparationId", "effectiveDate");
CREATE INDEX "PayrollPaymentReversal_itemId_createdAt_idx" ON "PayrollPaymentReversal"("itemId", "createdAt");

ALTER TABLE "PayrollPreparation" ADD CONSTRAINT "PayrollPreparation_finalisedById_fkey" FOREIGN KEY ("finalisedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPreparation" ADD CONSTRAINT "PayrollPreparation_statutoryReviewedById_fkey" FOREIGN KEY ("statutoryReviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPaymentPermission" ADD CONSTRAINT "PayrollPaymentPermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPaymentPermission" ADD CONSTRAINT "PayrollPaymentPermission_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPaymentPermission" ADD CONSTRAINT "PayrollPaymentPermission_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPayment" ADD CONSTRAINT "PayrollPayment_preparationId_fkey" FOREIGN KEY ("preparationId") REFERENCES "PayrollPreparation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPayment" ADD CONSTRAINT "PayrollPayment_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PayrollItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPayment" ADD CONSTRAINT "PayrollPayment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPayment" ADD CONSTRAINT "PayrollPayment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPaymentReversal" ADD CONSTRAINT "PayrollPaymentReversal_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "PayrollPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPaymentReversal" ADD CONSTRAINT "PayrollPaymentReversal_preparationId_fkey" FOREIGN KEY ("preparationId") REFERENCES "PayrollPreparation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPaymentReversal" ADD CONSTRAINT "PayrollPaymentReversal_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PayrollItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPaymentReversal" ADD CONSTRAINT "PayrollPaymentReversal_authorizedById_fkey" FOREIGN KEY ("authorizedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
