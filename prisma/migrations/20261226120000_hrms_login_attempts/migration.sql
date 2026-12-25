CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "userId" UUID,
    "emailHash" VARCHAR(64) NOT NULL,
    "outcome" VARCHAR(20) NOT NULL,
    "failureCategory" VARCHAR(40),
    "requestId" VARCHAR(64) NOT NULL,
    "userAgent" VARCHAR(256),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LoginAttempt_createdAt_idx" ON "LoginAttempt"("createdAt");
CREATE INDEX "LoginAttempt_emailHash_createdAt_idx" ON "LoginAttempt"("emailHash", "createdAt");
CREATE INDEX "LoginAttempt_outcome_createdAt_idx" ON "LoginAttempt"("outcome", "createdAt");
CREATE INDEX "LoginAttempt_userId_createdAt_idx" ON "LoginAttempt"("userId", "createdAt");

ALTER TABLE "LoginAttempt"
ADD CONSTRAINT "LoginAttempt_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
