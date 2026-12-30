ALTER TABLE "PasswordManagerEntry" ADD COLUMN "email" TEXT;

CREATE INDEX "PasswordManagerEntry_email_idx" ON "PasswordManagerEntry"("email");

CREATE TABLE "PasswordManagerPinAttempt" (
    "id" TEXT NOT NULL,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PasswordManagerPinAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PasswordManagerAuditEvent" (
    "id" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "credentialEntryId" TEXT,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordManagerAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PasswordManagerAuditEvent_actorId_createdAt_idx" ON "PasswordManagerAuditEvent"("actorId", "createdAt");
CREATE INDEX "PasswordManagerAuditEvent_credentialEntryId_createdAt_idx" ON "PasswordManagerAuditEvent"("credentialEntryId", "createdAt");

ALTER TABLE "PasswordManagerAuditEvent"
ADD CONSTRAINT "PasswordManagerAuditEvent_actorId_fkey"
FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
