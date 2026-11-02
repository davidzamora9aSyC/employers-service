-- CreateTable
CREATE TABLE "employers"."EmployerEmployeeAffiliateInvite" (
    "id" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "documentId" TEXT,
    "email" TEXT,
    "phoneE164" TEXT,
    "tokenHash" TEXT NOT NULL,
    "status" "employers"."InviteStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "inviterAccountId" TEXT NOT NULL,
    "lastSentAt" TIMESTAMP(3),
    "lastSentChannel" TEXT,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployerEmployeeAffiliateInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployerEmployeeAffiliateInvite_tokenHash_key" ON "employers"."EmployerEmployeeAffiliateInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "EmployerEmployeeAffiliateInvite_employerId_status_idx" ON "employers"."EmployerEmployeeAffiliateInvite"("employerId", "status");

-- CreateIndex
CREATE INDEX "EmployerEmployeeAffiliateInvite_email_idx" ON "employers"."EmployerEmployeeAffiliateInvite"("email");

-- AddForeignKey
ALTER TABLE "employers"."EmployerEmployeeAffiliateInvite" ADD CONSTRAINT "EmployerEmployeeAffiliateInvite_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "employers"."Employer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
