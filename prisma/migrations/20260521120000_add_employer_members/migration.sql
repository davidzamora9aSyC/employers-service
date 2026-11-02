-- CreateEnum
CREATE TYPE "employers"."EmployerMemberStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateTable
CREATE TABLE "employers"."EmployerMember" (
    "id" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "authUserId" TEXT NOT NULL,
    "productRole" TEXT NOT NULL,
    "status" "employers"."EmployerMemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployerMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployerMember_authUserId_key" ON "employers"."EmployerMember"("authUserId");

-- CreateIndex
CREATE INDEX "EmployerMember_employerId_idx" ON "employers"."EmployerMember"("employerId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployerMember_employerId_authUserId_key" ON "employers"."EmployerMember"("employerId", "authUserId");

-- AddForeignKey
ALTER TABLE "employers"."EmployerMember" ADD CONSTRAINT "EmployerMember_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "employers"."Employer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
