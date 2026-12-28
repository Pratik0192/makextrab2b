CREATE TYPE "AttendancePolicyVersion" AS ENUM ('LEGACY_DURATION_V1', 'CHECK_IN_LATE_DEDUCTION_V1');
CREATE TYPE "AttendanceCheckoutSource" AS ENUM ('MANUAL', 'SYSTEM_AUTO_CHECKOUT', 'ADMIN_CORRECTION');
ALTER TYPE "AttendanceEventType" ADD VALUE 'SYSTEM_AUTO_CHECKOUT';

ALTER TABLE "DailyAttendance"
  ADD COLUMN "policyVersion" "AttendancePolicyVersion",
  ADD COLUMN "checkoutSource" "AttendanceCheckoutSource",
  ADD COLUMN "automaticCheckoutProcessedAt" TIMESTAMP(3);

CREATE INDEX "DailyAttendance_policyVersion_checkOutAt_attendanceDate_idx"
  ON "DailyAttendance"("policyVersion", "checkOutAt", "attendanceDate");

ALTER TABLE "MonthlyAttendanceSummaryAudit"
  ALTER COLUMN "actorId" DROP NOT NULL;
