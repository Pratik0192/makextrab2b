CREATE TYPE "PayslipGenerationStatus" AS ENUM ('GENERATING', 'GENERATED', 'FAILED');
CREATE TYPE "PayslipPublicationStatus" AS ENUM ('ADMIN_ONLY', 'PUBLISHED');

CREATE TABLE "PayslipDocument" (
    "id" TEXT NOT NULL,
    "preparationId" TEXT NOT NULL,
    "payrollItemId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "generationStatus" "PayslipGenerationStatus" NOT NULL DEFAULT 'GENERATING',
    "publicationStatus" "PayslipPublicationStatus" NOT NULL DEFAULT 'ADMIN_ONLY',
    "providerFileId" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL DEFAULT 'application/pdf',
    "sizeBytes" INTEGER,
    "checksumSha256" TEXT,
    "sourceSnapshot" JSONB NOT NULL,
    "settlementSnapshot" JSONB NOT NULL,
    "companySnapshot" JSONB NOT NULL,
    "contentFingerprint" TEXT NOT NULL,
    "templateVersion" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "generationErrorCode" TEXT,
    "reason" TEXT,
    "generatedById" UUID NOT NULL,
    "generatedAt" TIMESTAMP(3),
    "publishedById" UUID,
    "publishedAt" TIMESTAMP(3),
    "previousVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayslipDocument_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PayslipDocument_providerFileId_key" ON "PayslipDocument"("providerFileId");
CREATE UNIQUE INDEX "PayslipDocument_idempotencyKey_key" ON "PayslipDocument"("idempotencyKey");
CREATE UNIQUE INDEX "PayslipDocument_payrollItemId_version_key" ON "PayslipDocument"("payrollItemId", "version");
CREATE INDEX "PayslipDocument_preparationId_generationStatus_generatedAt_idx" ON "PayslipDocument"("preparationId", "generationStatus", "generatedAt");
CREATE INDEX "PayslipDocument_employeeId_publicationStatus_generatedAt_idx" ON "PayslipDocument"("employeeId", "publicationStatus", "generatedAt");
CREATE INDEX "PayslipDocument_previousVersionId_idx" ON "PayslipDocument"("previousVersionId");

ALTER TABLE "PayslipDocument" ADD CONSTRAINT "PayslipDocument_preparationId_fkey" FOREIGN KEY ("preparationId") REFERENCES "PayrollPreparation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayslipDocument" ADD CONSTRAINT "PayslipDocument_payrollItemId_fkey" FOREIGN KEY ("payrollItemId") REFERENCES "PayrollItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayslipDocument" ADD CONSTRAINT "PayslipDocument_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayslipDocument" ADD CONSTRAINT "PayslipDocument_generatedById_fkey" FOREIGN KEY ("generatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayslipDocument" ADD CONSTRAINT "PayslipDocument_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayslipDocument" ADD CONSTRAINT "PayslipDocument_previousVersionId_fkey" FOREIGN KEY ("previousVersionId") REFERENCES "PayslipDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
