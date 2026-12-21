-- CreateTable
CREATE TABLE "PasswordManagerEntry" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PasswordManagerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PasswordManagerEntry_name_key" ON "PasswordManagerEntry"("name");

-- CreateIndex
CREATE INDEX "PasswordManagerEntry_name_idx" ON "PasswordManagerEntry"("name");
