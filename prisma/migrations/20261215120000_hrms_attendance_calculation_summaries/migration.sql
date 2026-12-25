-- CreateEnum
CREATE TYPE "AttendanceSummaryStatus" AS ENUM ('DRAFT', 'CALCULATED', 'REVIEWED', 'APPROVED', 'LOCKED');

-- CreateEnum
CREATE TYPE "AttendanceCalculationStatus" AS ENUM ('READY', 'BLOCKED');

-- CreateTable
CREATE TABLE "MonthlyAttendanceSummary" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "status" "AttendanceSummaryStatus" NOT NULL DEFAULT 'DRAFT',
    "calculationStatus" "AttendanceCalculationStatus" NOT NULL DEFAULT 'BLOCKED',
    "blockingIssues" JSONB NOT NULL,
    "configurationSnapshot" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "monthlyFixedSalary" DECIMAL(12,2),
    "salaryDivisor" INTEGER,
    "payableWorkingMinutes" INTEGER,
    "paidDays" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "lateDeduction" DECIMAL(20,8) NOT NULL DEFAULT 0,
    "earlyDepartureDeduction" DECIMAL(20,8) NOT NULL DEFAULT 0,
    "totalAttendanceImpact" DECIMAL(20,8) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "lockedById" UUID,
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonthlyAttendanceSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonthlyAttendanceSummaryAudit" (
    "id" TEXT NOT NULL,
    "summaryId" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" "AttendanceSummaryStatus",
    "toStatus" "AttendanceSummaryStatus",
    "version" INTEGER NOT NULL,
    "reason" TEXT,
    "snapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonthlyAttendanceSummaryAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MonthlyAttendanceSummary_month_status_idx" ON "MonthlyAttendanceSummary"("month", "status");

-- CreateIndex
CREATE INDEX "MonthlyAttendanceSummary_employeeId_month_idx" ON "MonthlyAttendanceSummary"("employeeId", "month");

-- CreateIndex
CREATE INDEX "MonthlyAttendanceSummary_calculationStatus_month_idx" ON "MonthlyAttendanceSummary"("calculationStatus", "month");

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyAttendanceSummary_employeeId_month_key" ON "MonthlyAttendanceSummary"("employeeId", "month");

-- CreateIndex
CREATE INDEX "MonthlyAttendanceSummaryAudit_summaryId_createdAt_idx" ON "MonthlyAttendanceSummaryAudit"("summaryId", "createdAt");

-- CreateIndex
CREATE INDEX "MonthlyAttendanceSummaryAudit_actorId_createdAt_idx" ON "MonthlyAttendanceSummaryAudit"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "MonthlyAttendanceSummary" ADD CONSTRAINT "MonthlyAttendanceSummary_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyAttendanceSummary" ADD CONSTRAINT "MonthlyAttendanceSummary_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyAttendanceSummary" ADD CONSTRAINT "MonthlyAttendanceSummary_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyAttendanceSummary" ADD CONSTRAINT "MonthlyAttendanceSummary_lockedById_fkey" FOREIGN KEY ("lockedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyAttendanceSummaryAudit" ADD CONSTRAINT "MonthlyAttendanceSummaryAudit_summaryId_fkey" FOREIGN KEY ("summaryId") REFERENCES "MonthlyAttendanceSummary"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyAttendanceSummaryAudit" ADD CONSTRAINT "MonthlyAttendanceSummaryAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

