DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'employers'
      AND t.typname = 'EmployerOnboardingStep'
      AND e.enumlabel = 'TEAM'
  ) THEN
    ALTER TYPE "employers"."EmployerOnboardingStep" ADD VALUE 'TEAM' BEFORE 'COMPLETE';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'employers'
      AND t.typname = 'EmployerOnboardingStep'
      AND e.enumlabel = 'EXPLORE'
  ) THEN
    ALTER TYPE "employers"."EmployerOnboardingStep" ADD VALUE 'EXPLORE' BEFORE 'COMPLETE';
  END IF;
END $$;

