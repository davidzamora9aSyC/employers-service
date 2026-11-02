ALTER TABLE "employers"."EmployerInvite"
ADD COLUMN "sentViaEmailAt" TIMESTAMP(3),
ADD COLUMN "sentViaWhatsappAt" TIMESTAMP(3);

ALTER TABLE "employers"."EmployerEmployeeAffiliateInvite"
ADD COLUMN "sentViaEmailAt" TIMESTAMP(3),
ADD COLUMN "sentViaWhatsappAt" TIMESTAMP(3);
