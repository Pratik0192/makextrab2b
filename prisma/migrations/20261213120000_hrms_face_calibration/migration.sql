-- CreateEnum
CREATE TYPE "FaceCalibrationSessionStatus" AS ENUM ('COLLECTING', 'ANALYZED', 'APPROVED_PENDING_CONFIGURATION', 'ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "FaceCalibrationSampleKind" AS ENUM ('APPROVED_REFERENCE', 'CALIBRATION_CAPTURE');

-- CreateEnum
CREATE TYPE "FaceCalibrationSampleStatus" AS ENUM ('VALID', 'FAILED', 'DELETED');

-- CreateEnum
CREATE TYPE "FaceCalibrationComparisonStatus" AS ENUM ('VALID', 'FAILED');

-- CreateEnum
CREATE TYPE "FaceCalibrationAuditAction" AS ENUM ('SESSION_CREATED', 'CONSENT_GRANTED', 'SAMPLE_ACCEPTED', 'SAMPLE_REJECTED', 'CONSENT_WITHDRAWN', 'ANALYSIS_COMPLETED', 'THRESHOLD_APPROVED', 'CONFIGURATION_VERIFIED', 'SESSION_CLOSED');

-- CreateTable
CREATE TABLE "FaceCalibrationSession" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "FaceCalibrationSessionStatus" NOT NULL DEFAULT 'COLLECTING',
    "methodologyVersion" TEXT NOT NULL DEFAULT 'yunet-sface-calibration-v1',
    "datasetVersion" INTEGER NOT NULL DEFAULT 1,
    "qualityStatus" TEXT,
    "report" JSONB,
    "recommendedThreshold" DOUBLE PRECISION,
    "approvedThreshold" DOUBLE PRECISION,
    "previousThreshold" DOUBLE PRECISION,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "configurationVerifiedById" UUID,
    "configurationVerifiedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "analyzedAt" TIMESTAMP(3),
    "datasetClosedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FaceCalibrationSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaceCalibrationParticipant" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "participantNumber" INTEGER NOT NULL,
    "consentedAt" TIMESTAMP(3),
    "consentPurposeVersion" TEXT,
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FaceCalibrationParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaceCalibrationSample" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "kind" "FaceCalibrationSampleKind" NOT NULL,
    "status" "FaceCalibrationSampleStatus" NOT NULL DEFAULT 'VALID',
    "providerFileId" TEXT,
    "sourceDocumentId" TEXT,
    "fingerprint" TEXT NOT NULL,
    "deviceCategory" TEXT,
    "lightingCategory" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failureCode" TEXT,

    CONSTRAINT "FaceCalibrationSample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaceCalibrationComparison" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "sampleAId" TEXT NOT NULL,
    "sampleBId" TEXT NOT NULL,
    "sameIdentity" BOOLEAN NOT NULL,
    "status" "FaceCalibrationComparisonStatus" NOT NULL,
    "score" DOUBLE PRECISION,
    "failureCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FaceCalibrationComparison_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaceCalibrationAudit" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "participantId" TEXT,
    "actorId" UUID,
    "action" "FaceCalibrationAuditAction" NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FaceCalibrationAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FaceCalibrationSession_status_createdAt_idx" ON "FaceCalibrationSession"("status", "createdAt");

-- CreateIndex
CREATE INDEX "FaceCalibrationSession_createdById_createdAt_idx" ON "FaceCalibrationSession"("createdById", "createdAt");

-- CreateIndex
CREATE INDEX "FaceCalibrationParticipant_employeeId_withdrawnAt_idx" ON "FaceCalibrationParticipant"("employeeId", "withdrawnAt");

-- CreateIndex
CREATE UNIQUE INDEX "FaceCalibrationParticipant_sessionId_employeeId_key" ON "FaceCalibrationParticipant"("sessionId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "FaceCalibrationParticipant_sessionId_participantNumber_key" ON "FaceCalibrationParticipant"("sessionId", "participantNumber");

-- CreateIndex
CREATE UNIQUE INDEX "FaceCalibrationSample_providerFileId_key" ON "FaceCalibrationSample"("providerFileId");

-- CreateIndex
CREATE INDEX "FaceCalibrationSample_sessionId_status_kind_idx" ON "FaceCalibrationSample"("sessionId", "status", "kind");

-- CreateIndex
CREATE INDEX "FaceCalibrationSample_participantId_status_idx" ON "FaceCalibrationSample"("participantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FaceCalibrationSample_sessionId_fingerprint_key" ON "FaceCalibrationSample"("sessionId", "fingerprint");

-- CreateIndex
CREATE INDEX "FaceCalibrationComparison_sessionId_sameIdentity_status_idx" ON "FaceCalibrationComparison"("sessionId", "sameIdentity", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FaceCalibrationComparison_sessionId_sampleAId_sampleBId_key" ON "FaceCalibrationComparison"("sessionId", "sampleAId", "sampleBId");

-- CreateIndex
CREATE INDEX "FaceCalibrationAudit_sessionId_createdAt_idx" ON "FaceCalibrationAudit"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "FaceCalibrationAudit_actorId_createdAt_idx" ON "FaceCalibrationAudit"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "FaceCalibrationAudit_participantId_createdAt_idx" ON "FaceCalibrationAudit"("participantId", "createdAt");

-- AddForeignKey
ALTER TABLE "FaceCalibrationSession" ADD CONSTRAINT "FaceCalibrationSession_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationSession" ADD CONSTRAINT "FaceCalibrationSession_configurationVerifiedById_fkey" FOREIGN KEY ("configurationVerifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationSession" ADD CONSTRAINT "FaceCalibrationSession_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationParticipant" ADD CONSTRAINT "FaceCalibrationParticipant_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "FaceCalibrationSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationParticipant" ADD CONSTRAINT "FaceCalibrationParticipant_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationSample" ADD CONSTRAINT "FaceCalibrationSample_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "FaceCalibrationSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationSample" ADD CONSTRAINT "FaceCalibrationSample_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "FaceCalibrationParticipant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationSample" ADD CONSTRAINT "FaceCalibrationSample_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "EmployeeDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationComparison" ADD CONSTRAINT "FaceCalibrationComparison_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "FaceCalibrationSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationComparison" ADD CONSTRAINT "FaceCalibrationComparison_sampleAId_fkey" FOREIGN KEY ("sampleAId") REFERENCES "FaceCalibrationSample"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationComparison" ADD CONSTRAINT "FaceCalibrationComparison_sampleBId_fkey" FOREIGN KEY ("sampleBId") REFERENCES "FaceCalibrationSample"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationAudit" ADD CONSTRAINT "FaceCalibrationAudit_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "FaceCalibrationSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationAudit" ADD CONSTRAINT "FaceCalibrationAudit_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "FaceCalibrationParticipant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceCalibrationAudit" ADD CONSTRAINT "FaceCalibrationAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

