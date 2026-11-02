-- Founder flow: nullable authUserId + unique NIT
ALTER TABLE "employers"."Employer" ALTER COLUMN "authUserId" DROP NOT NULL;

CREATE UNIQUE INDEX "Employer_taxId_key" ON "employers"."Employer"("taxId");

-- Employer invites (moved from auth schema)
CREATE TYPE "employers"."InviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');

CREATE TABLE "employers"."EmployerInvite" (
    "id" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "productRole" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" "employers"."InviteStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "inviterAccountId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployerInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmployerInvite_tokenHash_key" ON "employers"."EmployerInvite"("tokenHash");

CREATE INDEX "EmployerInvite_employerId_status_idx" ON "employers"."EmployerInvite"("employerId", "status");

CREATE INDEX "EmployerInvite_email_idx" ON "employers"."EmployerInvite"("email");

ALTER TABLE "employers"."EmployerInvite" ADD CONSTRAINT "EmployerInvite_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "employers"."Employer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
