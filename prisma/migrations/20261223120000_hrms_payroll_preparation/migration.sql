-- CreateEnum
CREATE TYPE "PayrollPreparationStatus" AS ENUM ('DRAFT', 'CALCULATED', 'REVIEWED', 'APPROVED');

-- CreateEnum
CREATE TYPE "PayrollAdjustmentDirection" AS ENUM ('EARNING', 'DEDUCTION');

-- CreateTable
CREATE TABLE "PayrollPreparation" (
    "id" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "status" "PayrollPreparationStatus" NOT NULL DEFAULT 'DRAFT',
    "totalEligibleEmployees" INTEGER NOT NULL DEFAULT 0,
    "totalCalculatedEmployees" INTEGER NOT NULL DEFAULT 0,
    "totalExceptionEmployees" INTEGER NOT NULL DEFAULT 0,
    "totalReviewedEmployees" INTEGER NOT NULL DEFAULT 0,
    "totalApprovedEmployees" INTEGER NOT NULL DEFAULT 0,
    "totalEarnedFixedSalary" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "totalAdditionalEarnings" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "totalAdditionalDeductions" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "totalCalculatedNetSalary" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "salaryConfiguration" JSONB NOT NULL,
    "calculationVersion" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "calculatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollPreparation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollItem" (
    "id" TEXT NOT NULL,
    "preparationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "sourceAttendanceSummaryId" TEXT,
    "sourceAttendanceVersion" INTEGER,
    "calculationVersion" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'NOT_CALCULATED',
    "employeeSnapshot" JSONB NOT NULL,
    "attendanceSnapshot" JSONB,
    "calculationSnapshot" JSONB,
    "blockingIssues" JSONB NOT NULL,
    "warnings" JSONB NOT NULL,
    "monthlyFixedSalary" DECIMAL(12,2),
    "salaryDivisor" INTEGER,
    "paidDays" DECIMAL(8,4),
    "earnedFixedSalary" DECIMAL(16,8),
    "approvedIncentiveAmount" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "approvedOvertimeAmount" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "otherAuthorizedEarnings" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "lateDeduction" DECIMAL(16,8) NOT NULL DEFAULT 0,
    "earlyDepartureDeduction" DECIMAL(16,8) NOT NULL DEFAULT 0,
    "otherAuthorizedDeductions" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "totalAdditionalEarnings" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "totalAdditionalDeductions" DECIMAL(16,8) NOT NULL DEFAULT 0,
    "calculatedNetSalary" DECIMAL(16,2),
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "calculatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollAdjustment" (
    "id" TEXT NOT NULL,
    "preparationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "direction" "PayrollAdjustmentDirection" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollAudit" (
    "id" TEXT NOT NULL,
    "preparationId" TEXT NOT NULL,
    "itemId" TEXT,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "previous" JSONB,
    "next" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayrollPreparation_status_month_idx" ON "PayrollPreparation"("status", "month");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPreparation_month_key" ON "PayrollPreparation"("month");

-- CreateIndex
CREATE INDEX "PayrollItem_employeeId_preparationId_idx" ON "PayrollItem"("employeeId", "preparationId");

-- CreateIndex
CREATE INDEX "PayrollItem_sourceAttendanceSummaryId_sourceAttendanceVersi_idx" ON "PayrollItem"("sourceAttendanceSummaryId", "sourceAttendanceVersion");

-- CreateIndex
CREATE INDEX "PayrollItem_preparationId_status_idx" ON "PayrollItem"("preparationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollItem_preparationId_employeeId_key" ON "PayrollItem"("preparationId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollAdjustment_idempotencyKey_key" ON "PayrollAdjustment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "PayrollAdjustment_preparationId_employeeId_createdAt_idx" ON "PayrollAdjustment"("preparationId", "employeeId", "createdAt");

-- CreateIndex
CREATE INDEX "PayrollAudit_preparationId_createdAt_idx" ON "PayrollAudit"("preparationId", "createdAt");

-- CreateIndex
CREATE INDEX "PayrollAudit_actorId_createdAt_idx" ON "PayrollAudit"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "PayrollPreparation" ADD CONSTRAINT "PayrollPreparation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPreparation" ADD CONSTRAINT "PayrollPreparation_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPreparation" ADD CONSTRAINT "PayrollPreparation_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_preparationId_fkey" FOREIGN KEY ("preparationId") REFERENCES "PayrollPreparation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_sourceAttendanceSummaryId_fkey" FOREIGN KEY ("sourceAttendanceSummaryId") REFERENCES "MonthlyAttendanceSummary"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_preparationId_fkey" FOREIGN KEY ("preparationId") REFERENCES "PayrollPreparation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAudit" ADD CONSTRAINT "PayrollAudit_preparationId_fkey" FOREIGN KEY ("preparationId") REFERENCES "PayrollPreparation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAudit" ADD CONSTRAINT "PayrollAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

