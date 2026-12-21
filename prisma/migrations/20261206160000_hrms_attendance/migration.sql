ALTER TABLE "EmployeeFaceEnrollment"
ADD COLUMN "approvedProfilePhotoDocumentId" TEXT;

CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'LATE');
CREATE TYPE "AttendanceVerificationStatus" AS ENUM ('NOT_PERFORMED', 'PASSED', 'FAILED', 'UNAVAILABLE');
CREATE TYPE "AttendanceEventType" AS ENUM ('CHECK_IN_SUCCESS', 'CHECK_OUT_SUCCESS', 'FACE_VERIFICATION_FAILED', 'CAMERA_CAPTURE_FAILED', 'DUPLICATE_ATTEMPT', 'ATTENDANCE_EXCEPTION', 'ATTENDANCE_CORRECTION_REQUESTED', 'ATTENDANCE_CORRECTION_APPROVED', 'ATTENDANCE_CORRECTION_REJECTED', 'EVIDENCE_VIEWED');
CREATE TYPE "AttendanceEvidenceType" AS ENUM ('CHECK_IN_FACE', 'CHECK_IN_BACKGROUND', 'CHECK_OUT_FACE', 'CHECK_OUT_BACKGROUND');
CREATE TYPE "AttendanceExceptionType" AS ENUM ('FACE_VERIFICATION_FAILURE', 'MISSING_PROFILE_PHOTO', 'INVALID_PROFILE_PHOTO', 'CAMERA_CAPTURE_FAILURE', 'INVALID_ATTENDANCE_SEQUENCE', 'DUPLICATE_ATTEMPT', 'MISSING_CHECK_OUT', 'STORAGE_FAILURE', 'MODEL_UNAVAILABLE', 'INVALID_MATCH_CONFIGURATION');
CREATE TYPE "AttendanceCorrectionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "DailyAttendance" (
  "id" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "attendanceDate" DATE NOT NULL,
  "checkInAt" TIMESTAMP(3),
  "checkOutAt" TIMESTAMP(3),
  "checkInVerificationStatus" "AttendanceVerificationStatus" NOT NULL DEFAULT 'NOT_PERFORMED',
  "checkOutVerificationStatus" "AttendanceVerificationStatus" NOT NULL DEFAULT 'NOT_PERFORMED',
  "lateMinutes" INTEGER NOT NULL DEFAULT 0,
  "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DailyAttendance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AttendanceEvent" (
  "id" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "attendanceId" TEXT,
  "eventType" "AttendanceEventType" NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "idempotencyKey" TEXT,
  "actorId" UUID,
  "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AttendanceVerificationAttempt" (
  "id" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "attendanceId" TEXT,
  "eventId" TEXT NOT NULL,
  "status" "AttendanceVerificationStatus" NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'opencv-yunet-sface',
  "score" DOUBLE PRECISION,
  "threshold" DOUBLE PRECISION,
  "reasonCode" TEXT,
  "durationMs" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceVerificationAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AttendanceEvidence" (
  "id" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "attendanceId" TEXT,
  "eventId" TEXT NOT NULL,
  "type" "AttendanceEvidenceType" NOT NULL,
  "providerFileId" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL DEFAULT 'application/octet-stream',
  "bytes" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceEvidence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AttendanceException" (
  "id" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "attendanceId" TEXT,
  "eventId" TEXT,
  "type" "AttendanceExceptionType" NOT NULL,
  "message" TEXT NOT NULL,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceException_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AttendanceCorrectionRequest" (
  "id" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "attendanceId" TEXT,
  "attendanceDate" DATE NOT NULL,
  "requestedCheckInAt" TIMESTAMP(3),
  "requestedCheckOutAt" TIMESTAMP(3),
  "previousCheckInAt" TIMESTAMP(3),
  "previousCheckOutAt" TIMESTAMP(3),
  "approvedCheckInAt" TIMESTAMP(3),
  "approvedCheckOutAt" TIMESTAMP(3),
  "reason" TEXT NOT NULL,
  "status" "AttendanceCorrectionStatus" NOT NULL DEFAULT 'PENDING',
  "reviewerId" UUID,
  "reviewedAt" TIMESTAMP(3),
  "reviewRemarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AttendanceCorrectionRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DailyAttendance_employeeId_attendanceDate_key" ON "DailyAttendance"("employeeId", "attendanceDate");
CREATE INDEX "DailyAttendance_attendanceDate_status_idx" ON "DailyAttendance"("attendanceDate", "status");
CREATE INDEX "DailyAttendance_employeeId_attendanceDate_idx" ON "DailyAttendance"("employeeId", "attendanceDate");
CREATE INDEX "DailyAttendance_checkOutAt_attendanceDate_idx" ON "DailyAttendance"("checkOutAt", "attendanceDate");
CREATE UNIQUE INDEX "AttendanceEvent_employeeId_idempotencyKey_key" ON "AttendanceEvent"("employeeId", "idempotencyKey");
CREATE INDEX "AttendanceEvent_employeeId_occurredAt_idx" ON "AttendanceEvent"("employeeId", "occurredAt");
CREATE INDEX "AttendanceEvent_attendanceId_occurredAt_idx" ON "AttendanceEvent"("attendanceId", "occurredAt");
CREATE INDEX "AttendanceEvent_eventType_occurredAt_idx" ON "AttendanceEvent"("eventType", "occurredAt");
CREATE UNIQUE INDEX "AttendanceVerificationAttempt_eventId_key" ON "AttendanceVerificationAttempt"("eventId");
CREATE INDEX "AttendanceVerificationAttempt_employeeId_createdAt_idx" ON "AttendanceVerificationAttempt"("employeeId", "createdAt");
CREATE INDEX "AttendanceVerificationAttempt_status_createdAt_idx" ON "AttendanceVerificationAttempt"("status", "createdAt");
CREATE UNIQUE INDEX "AttendanceEvidence_providerFileId_key" ON "AttendanceEvidence"("providerFileId");
CREATE INDEX "AttendanceEvidence_employeeId_createdAt_idx" ON "AttendanceEvidence"("employeeId", "createdAt");
CREATE INDEX "AttendanceEvidence_attendanceId_type_idx" ON "AttendanceEvidence"("attendanceId", "type");
CREATE INDEX "AttendanceException_employeeId_createdAt_idx" ON "AttendanceException"("employeeId", "createdAt");
CREATE INDEX "AttendanceException_type_resolvedAt_createdAt_idx" ON "AttendanceException"("type", "resolvedAt", "createdAt");
CREATE UNIQUE INDEX "AttendanceException_attendanceId_type_key" ON "AttendanceException"("attendanceId", "type");
CREATE INDEX "AttendanceCorrectionRequest_employeeId_attendanceDate_idx" ON "AttendanceCorrectionRequest"("employeeId", "attendanceDate");
CREATE INDEX "AttendanceCorrectionRequest_status_createdAt_idx" ON "AttendanceCorrectionRequest"("status", "createdAt");

ALTER TABLE "DailyAttendance" ADD CONSTRAINT "DailyAttendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceEvent" ADD CONSTRAINT "AttendanceEvent_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceEvent" ADD CONSTRAINT "AttendanceEvent_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "DailyAttendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceEvent" ADD CONSTRAINT "AttendanceEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceVerificationAttempt" ADD CONSTRAINT "AttendanceVerificationAttempt_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceVerificationAttempt" ADD CONSTRAINT "AttendanceVerificationAttempt_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "DailyAttendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceVerificationAttempt" ADD CONSTRAINT "AttendanceVerificationAttempt_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AttendanceEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceEvidence" ADD CONSTRAINT "AttendanceEvidence_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceEvidence" ADD CONSTRAINT "AttendanceEvidence_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "DailyAttendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceEvidence" ADD CONSTRAINT "AttendanceEvidence_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AttendanceEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceException" ADD CONSTRAINT "AttendanceException_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceException" ADD CONSTRAINT "AttendanceException_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "DailyAttendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceException" ADD CONSTRAINT "AttendanceException_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AttendanceEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceCorrectionRequest" ADD CONSTRAINT "AttendanceCorrectionRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceCorrectionRequest" ADD CONSTRAINT "AttendanceCorrectionRequest_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "DailyAttendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceCorrectionRequest" ADD CONSTRAINT "AttendanceCorrectionRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
