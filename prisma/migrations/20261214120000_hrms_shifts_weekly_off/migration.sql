-- CreateEnum
CREATE TYPE "WeekDay" AS ENUM ('MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY');

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "shiftId" TEXT,
ADD COLUMN     "weeklyOffDay" "WeekDay";

-- AlterTable
ALTER TABLE "DailyAttendance" ADD COLUMN     "shiftCodeSnapshot" TEXT,
ADD COLUMN     "shiftEndTimeSnapshot" TEXT,
ADD COLUMN     "shiftGracePeriodMinutesSnapshot" INTEGER,
ADD COLUMN     "shiftId" TEXT,
ADD COLUMN     "shiftNameSnapshot" TEXT,
ADD COLUMN     "shiftStartTimeSnapshot" TEXT,
ADD COLUMN     "weeklyOffSnapshot" "WeekDay";

-- AlterTable
ALTER TABLE "EmployeeAssignmentHistory" ADD COLUMN     "newShiftEndTime" TEXT,
ADD COLUMN     "newShiftGraceMinutes" INTEGER,
ADD COLUMN     "newShiftId" TEXT,
ADD COLUMN     "newShiftStartTime" TEXT,
ADD COLUMN     "newWeeklyOffDay" "WeekDay",
ADD COLUMN     "previousShiftEndTime" TEXT,
ADD COLUMN     "previousShiftGraceMinutes" INTEGER,
ADD COLUMN     "previousShiftId" TEXT,
ADD COLUMN     "previousShiftStartTime" TEXT,
ADD COLUMN     "previousWeeklyOffDay" "WeekDay";

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "startTime" VARCHAR(5) NOT NULL,
    "endTime" VARCHAR(5) NOT NULL,
    "gracePeriodMinutes" INTEGER NOT NULL DEFAULT 30,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Shift_code_key" ON "Shift"("code");

-- CreateIndex
CREATE INDEX "Shift_isActive_name_idx" ON "Shift"("isActive", "name");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyAttendance" ADD CONSTRAINT "DailyAttendance_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;

