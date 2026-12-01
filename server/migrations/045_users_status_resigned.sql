-- Idempotent: drop then recreate status check including 'resigned'.
-- Later 046/071 widen this further to include 'terminated'.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_status_check'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_status_check
      CHECK (
        LOWER(TRIM(COALESCE(status::text, ''))) IN (
          'active', 'inactive', 'pending', 'resigned', ''
        )
      );
  END IF;
END $$;
