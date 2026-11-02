ALTER TABLE "employers"."EmployerInvite"
ADD COLUMN "tokenPlain" TEXT;

ALTER TABLE "employers"."EmployerEmployeeAffiliateInvite"
ADD COLUMN "tokenPlain" TEXT;
