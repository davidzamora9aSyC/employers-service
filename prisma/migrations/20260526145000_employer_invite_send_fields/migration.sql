-- AlterTable
ALTER TABLE "employers"."EmployerInvite"
ADD COLUMN     "phoneE164" TEXT,
ADD COLUMN     "lastSentAt" TIMESTAMP(3),
ADD COLUMN     "lastSentChannel" TEXT,
ADD COLUMN     "sentCount" INTEGER NOT NULL DEFAULT 0;

