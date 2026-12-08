CREATE TYPE "FaceEnrollmentStatus" AS ENUM ('IN_PROGRESS', 'PENDING_VERIFICATION', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RE_ENROLLMENT_REQUIRED', 'REVOKED');
CREATE TYPE "FaceCheckStatus" AS ENUM ('NOT_RUN', 'PENDING', 'PASSED', 'FAILED', 'UNAVAILABLE');
CREATE TYPE "FaceCaptureStep" AS ENUM ('STRAIGHT', 'RIGHT', 'LEFT', 'UP', 'DOWN');
CREATE TYPE "FaceEnrollmentAuditAction" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'REENROLLMENT_REQUESTED', 'REENROLLMENT_REQUIRED', 'REVOKED', 'EVIDENCE_VIEWED', 'RAW_DATA_DELETED', 'VERIFICATION_FAILED');

CREATE TABLE "EmployeeFaceEnrollment" (
  "id" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "status" "FaceEnrollmentStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "activeEmployeeEnrollmentId" TEXT,
  "verificationStatus" "FaceCheckStatus" NOT NULL DEFAULT 'PENDING',
  "verificationProvider" TEXT,
  "verificationScore" DOUBLE PRECISION,
  "livenessStatus" "FaceCheckStatus" NOT NULL DEFAULT 'PENDING',
  "livenessProvider" TEXT,
  "livenessScore" DOUBLE PRECISION,
  "consentedAt" TIMESTAMP(3) NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "retentionUntil" TIMESTAMP(3),
  "reenrollmentRequestedAt" TIMESTAMP(3),
  "reviewedById" UUID,
  "reviewedAt" TIMESTAMP(3),
  "rejectionReason" TEXT,
  "revokedById" UUID,
  "revokedAt" TIMESTAMP(3),
  "revocationReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmployeeFaceEnrollment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmployeeFaceCapture" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "step" "FaceCaptureStep" NOT NULL,
  "providerFileId" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "bytes" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmployeeFaceCapture_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FaceEnrollmentAudit" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "actorId" UUID,
  "action" "FaceEnrollmentAuditAction" NOT NULL,
  "reason" TEXT,
  "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FaceEnrollmentAudit_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmployeeFaceEnrollment_activeEmployeeEnrollmentId_key" ON "EmployeeFaceEnrollment"("activeEmployeeEnrollmentId");
CREATE INDEX "EmployeeFaceEnrollment_employeeId_status_createdAt_idx" ON "EmployeeFaceEnrollment"("employeeId", "status", "createdAt");
CREATE INDEX "EmployeeFaceEnrollment_status_submittedAt_idx" ON "EmployeeFaceEnrollment"("status", "submittedAt");
CREATE INDEX "EmployeeFaceEnrollment_retentionUntil_idx" ON "EmployeeFaceEnrollment"("retentionUntil");
CREATE UNIQUE INDEX "EmployeeFaceCapture_providerFileId_key" ON "EmployeeFaceCapture"("providerFileId");
CREATE UNIQUE INDEX "EmployeeFaceCapture_enrollmentId_step_key" ON "EmployeeFaceCapture"("enrollmentId", "step");
CREATE INDEX "EmployeeFaceCapture_enrollmentId_idx" ON "EmployeeFaceCapture"("enrollmentId");
CREATE INDEX "FaceEnrollmentAudit_enrollmentId_createdAt_idx" ON "FaceEnrollmentAudit"("enrollmentId", "createdAt");
CREATE INDEX "FaceEnrollmentAudit_actorId_createdAt_idx" ON "FaceEnrollmentAudit"("actorId", "createdAt");

ALTER TABLE "EmployeeFaceEnrollment" ADD CONSTRAINT "EmployeeFaceEnrollment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EmployeeFaceEnrollment" ADD CONSTRAINT "EmployeeFaceEnrollment_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EmployeeFaceEnrollment" ADD CONSTRAINT "EmployeeFaceEnrollment_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EmployeeFaceCapture" ADD CONSTRAINT "EmployeeFaceCapture_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "EmployeeFaceEnrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FaceEnrollmentAudit" ADD CONSTRAINT "FaceEnrollmentAudit_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "EmployeeFaceEnrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FaceEnrollmentAudit" ADD CONSTRAINT "FaceEnrollmentAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
