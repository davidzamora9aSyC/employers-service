ALTER TABLE "employers"."Employer"
  ADD COLUMN IF NOT EXISTS "ciiuCode" TEXT,
  ADD COLUMN IF NOT EXISTS "website" TEXT;
