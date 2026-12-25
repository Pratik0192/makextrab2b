-- CreateEnum
CREATE TYPE "LeaveApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'CANCELLATION_REQUESTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LeaveLedgerType" AS ENUM ('OPENING_BALANCE', 'ALLOCATION', 'ACCRUAL', 'CARRY_FORWARD', 'LEAVE_CONSUMED', 'LEAVE_RESTORED', 'EXPIRY', 'MANUAL_ADJUSTMENT', 'REVERSAL');

-- CreateEnum
CREATE TYPE "LeaveAllocationPeriod" AS ENUM ('CALENDAR_YEAR', 'FINANCIAL_YEAR', 'CALENDAR_MONTH');

-- CreateEnum
CREATE TYPE "LeaveLedgerDirection" AS ENUM ('CREDIT', 'DEBIT');

-- CreateEnum
CREATE TYPE "LeaveAttendanceResolutionKind" AS ENUM ('ATTENDANCE_PREVAILS', 'LEAVE_PREVAILS');

-- AlterEnum
ALTER TYPE "EmployeeDocumentType" ADD VALUE 'LEAVE_SUPPORTING';

-- AlterEnum
ALTER TYPE "AttendanceExceptionType" ADD VALUE 'LEAVE_ATTENDANCE_CONFLICT';

-- AlterTable
ALTER TABLE "AttendanceException" ADD COLUMN     "leaveApplicationId" TEXT;

-- CreateTable
CREATE TABLE "LeaveType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "isPaid" BOOLEAN NOT NULL,
    "requiresBalance" BOOLEAN NOT NULL DEFAULT true,
    "allowsHalfDay" BOOLEAN NOT NULL DEFAULT false,
    "requiresDocument" BOOLEAN NOT NULL DEFAULT false,
    "minimumNoticeDays" INTEGER,
    "maximumConsecutiveDays" INTEGER,
    "defaultAllocation" DECIMAL(8,2),
    "carryForwardLimit" DECIMAL(8,2),
    "expiryMonths" INTEGER,
    "applicableEmploymentTypes" "EmploymentType"[] DEFAULT ARRAY[]::"EmploymentType"[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeavePolicy" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "allocationPeriod" "LeaveAllocationPeriod",
    "allowBackdated" BOOLEAN,
    "allowAdvanceLeave" BOOLEAN,
    "allowNegativeBalance" BOOLEAN,
    "pendingReservesBalance" BOOLEAN,
    "includeWeeklyOffs" BOOLEAN,
    "includePublicHolidays" BOOLEAN,
    "allowComplementaryHalfDay" BOOLEAN,
    "probationEligible" BOOLEAN,
    "minimumServiceDays" INTEGER,
    "minimumNoticeDays" INTEGER,
    "maximumConsecutiveDays" INTEGER,
    "updatedById" UUID NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeavePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveConfigurationAudit" (
    "id" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previousSnapshot" JSONB,
    "nextSnapshot" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveConfigurationAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveApplication" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "status" "LeaveApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "submissionKey" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "halfDayDate" DATE,
    "halfDaySession" TEXT,
    "requestedDays" DECIMAL(8,2) NOT NULL,
    "requestedContributions" JSONB NOT NULL,
    "approvedDays" DECIMAL(8,2),
    "reason" TEXT NOT NULL,
    "supportingDocumentId" TEXT,
    "policySnapshot" JSONB,
    "approvedContributions" JSONB,
    "approvedIsPaid" BOOLEAN,
    "submittedById" UUID NOT NULL,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "cancellationReason" TEXT,
    "cancellationRequestedAt" TIMESTAMP(3),
    "cancellationReviewedById" UUID,
    "cancellationReviewedAt" TIMESTAMP(3),
    "cancellationDecision" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveApplicationHistory" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "actorId" UUID,
    "fromStatus" "LeaveApplicationStatus",
    "toStatus" "LeaveApplicationStatus" NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveApplicationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveLedgerEntry" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "allocationPeriod" DATE NOT NULL,
    "type" "LeaveLedgerType" NOT NULL,
    "direction" "LeaveLedgerDirection" NOT NULL,
    "amount" DECIMAL(8,2) NOT NULL,
    "balanceBefore" DECIMAL(8,2) NOT NULL,
    "balanceAfter" DECIMAL(8,2) NOT NULL,
    "applicationId" TEXT,
    "reversalOfId" TEXT,
    "effectiveDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "performedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveAttendanceResolution" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "attendanceId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "resolution" "LeaveAttendanceResolutionKind" NOT NULL,
    "reason" TEXT NOT NULL,
    "reviewedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveAttendanceResolution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_code_key" ON "LeaveType"("code");

-- CreateIndex
CREATE INDEX "LeaveType_isActive_name_idx" ON "LeaveType"("isActive", "name");

-- CreateIndex
CREATE INDEX "LeaveConfigurationAudit_entityType_entityId_createdAt_idx" ON "LeaveConfigurationAudit"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "LeaveConfigurationAudit_actorId_createdAt_idx" ON "LeaveConfigurationAudit"("actorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveApplication_submissionKey_key" ON "LeaveApplication"("submissionKey");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveApplication_supportingDocumentId_key" ON "LeaveApplication"("supportingDocumentId");

-- CreateIndex
CREATE INDEX "LeaveApplication_employeeId_startDate_endDate_idx" ON "LeaveApplication"("employeeId", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "LeaveApplication_status_startDate_endDate_idx" ON "LeaveApplication"("status", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "LeaveApplication_leaveTypeId_status_idx" ON "LeaveApplication"("leaveTypeId", "status");

-- CreateIndex
CREATE INDEX "LeaveApplication_submittedById_createdAt_idx" ON "LeaveApplication"("submittedById", "createdAt");

-- CreateIndex
CREATE INDEX "LeaveApplicationHistory_applicationId_createdAt_idx" ON "LeaveApplicationHistory"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "LeaveApplicationHistory_actorId_createdAt_idx" ON "LeaveApplicationHistory"("actorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveLedgerEntry_reversalOfId_key" ON "LeaveLedgerEntry"("reversalOfId");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveLedgerEntry_idempotencyKey_key" ON "LeaveLedgerEntry"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LeaveLedgerEntry_employeeId_leaveTypeId_allocationPeriod_cr_idx" ON "LeaveLedgerEntry"("employeeId", "leaveTypeId", "allocationPeriod", "createdAt");

-- CreateIndex
CREATE INDEX "LeaveLedgerEntry_applicationId_type_idx" ON "LeaveLedgerEntry"("applicationId", "type");

-- CreateIndex
CREATE INDEX "LeaveLedgerEntry_effectiveDate_type_idx" ON "LeaveLedgerEntry"("effectiveDate", "type");

-- CreateIndex
CREATE INDEX "LeaveAttendanceResolution_attendanceId_date_idx" ON "LeaveAttendanceResolution"("attendanceId", "date");

-- CreateIndex
CREATE INDEX "LeaveAttendanceResolution_reviewedById_createdAt_idx" ON "LeaveAttendanceResolution"("reviewedById", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveAttendanceResolution_applicationId_date_key" ON "LeaveAttendanceResolution"("applicationId", "date");

-- AddForeignKey
ALTER TABLE "AttendanceException" ADD CONSTRAINT "AttendanceException_leaveApplicationId_fkey" FOREIGN KEY ("leaveApplicationId") REFERENCES "LeaveApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveType" ADD CONSTRAINT "LeaveType_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveType" ADD CONSTRAINT "LeaveType_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeavePolicy" ADD CONSTRAINT "LeavePolicy_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveConfigurationAudit" ADD CONSTRAINT "LeaveConfigurationAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveApplication" ADD CONSTRAINT "LeaveApplication_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveApplication" ADD CONSTRAINT "LeaveApplication_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "LeaveType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveApplication" ADD CONSTRAINT "LeaveApplication_supportingDocumentId_fkey" FOREIGN KEY ("supportingDocumentId") REFERENCES "EmployeeDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveApplication" ADD CONSTRAINT "LeaveApplication_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveApplication" ADD CONSTRAINT "LeaveApplication_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveApplicationHistory" ADD CONSTRAINT "LeaveApplicationHistory_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "LeaveApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveApplicationHistory" ADD CONSTRAINT "LeaveApplicationHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveLedgerEntry" ADD CONSTRAINT "LeaveLedgerEntry_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveLedgerEntry" ADD CONSTRAINT "LeaveLedgerEntry_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "LeaveType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveLedgerEntry" ADD CONSTRAINT "LeaveLedgerEntry_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "LeaveApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveLedgerEntry" ADD CONSTRAINT "LeaveLedgerEntry_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "LeaveLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveLedgerEntry" ADD CONSTRAINT "LeaveLedgerEntry_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveAttendanceResolution" ADD CONSTRAINT "LeaveAttendanceResolution_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "LeaveApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveAttendanceResolution" ADD CONSTRAINT "LeaveAttendanceResolution_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "DailyAttendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveAttendanceResolution" ADD CONSTRAINT "LeaveAttendanceResolution_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

