ALTER TABLE "employers"."EmployerInvite"
ADD COLUMN "inviterDisplayName" TEXT;

ALTER TABLE "employers"."EmployerEmployeeAffiliateInvite"
ADD COLUMN "inviterDisplayName" TEXT;
