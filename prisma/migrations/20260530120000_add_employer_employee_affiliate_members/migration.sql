-- CreateEnum
CREATE TYPE "employers"."EmployerEmployeeAffiliateMemberStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateTable
CREATE TABLE "employers"."EmployerEmployeeAffiliateMember" (
    "id" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "authUserId" TEXT NOT NULL,
    "patientId" TEXT,
    "firstName" TEXT,
    "lastName" TEXT,
    "documentId" TEXT,
    "email" TEXT,
    "phoneE164" TEXT,
    "status" "employers"."EmployerEmployeeAffiliateMemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployerEmployeeAffiliateMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployerEmployeeAffiliateMember_authUserId_key" ON "employers"."EmployerEmployeeAffiliateMember"("authUserId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployerEmployeeAffiliateMember_employerId_authUserId_key" ON "employers"."EmployerEmployeeAffiliateMember"("employerId", "authUserId");

-- CreateIndex
CREATE INDEX "EmployerEmployeeAffiliateMember_employerId_status_idx" ON "employers"."EmployerEmployeeAffiliateMember"("employerId", "status");

-- CreateIndex
CREATE INDEX "EmployerEmployeeAffiliateMember_email_idx" ON "employers"."EmployerEmployeeAffiliateMember"("email");

-- AddForeignKey
ALTER TABLE "employers"."EmployerEmployeeAffiliateMember" ADD CONSTRAINT "EmployerEmployeeAffiliateMember_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "employers"."Employer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
