CREATE SCHEMA IF NOT EXISTS "employers";

CREATE TYPE "employers"."EmployerOnboardingStep" AS ENUM ('PROFILE', 'COMPLETE');

CREATE TABLE "employers"."Employer" (
    "id" TEXT NOT NULL,
    "authUserId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "taxId" TEXT,
    "phoneNumber" TEXT,
    "email" TEXT,
    "onboardingStep" "employers"."EmployerOnboardingStep" NOT NULL DEFAULT 'PROFILE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Employer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Employer_authUserId_key" ON "employers"."Employer"("authUserId");
CREATE INDEX "Employer_authUserId_idx" ON "employers"."Employer"("authUserId");
