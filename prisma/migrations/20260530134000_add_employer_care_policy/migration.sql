-- CreateTable
CREATE TABLE "employers"."EmployerCarePolicy" (
    "employerId" TEXT NOT NULL,
    "requireTicketForCorporateCoverage" BOOLEAN NOT NULL DEFAULT true,
    "allowImplicitCareRequestOnBooking" BOOLEAN NOT NULL DEFAULT false,
    "noShowNotifyEmployer" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployerCarePolicy_pkey" PRIMARY KEY ("employerId")
);

-- AddForeignKey
ALTER TABLE "employers"."EmployerCarePolicy" ADD CONSTRAINT "EmployerCarePolicy_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "employers"."Employer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

